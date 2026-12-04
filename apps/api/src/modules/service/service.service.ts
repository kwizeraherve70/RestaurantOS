import {
  ACTIVE_ASSISTANCE_STATUSES,
  API_ERROR_CODES,
  REALTIME_EVENTS,
  REALTIME_ROOMS,
} from '@resto/shared';
import type {
  AssistanceRequest,
  AssistanceRequestStatus,
  AssistanceRequestType,
  CreateAssistanceRequestInput,
  GuestSessionResponse,
  RealtimeEvent,
  StaffUser,
} from '@resto/shared';

import { AppError } from '@/lib/app-error';
import type { RealtimePublisher } from '@/realtime/publisher';

import type { ServiceRepository } from './service.repository';

export interface ServiceServiceOptions {
  repository: ServiceRepository;
  publisher: RealtimePublisher;
  now?: () => Date;
}

export interface CreatedAssistanceRequest {
  request: AssistanceRequest;
  /** False when the table already had an active request of this type. */
  created: boolean;
}

/** Assistance requests: call waiter, ask for the bill, ask for help. */
export interface ServiceService {
  createForGuest(
    guest: GuestSessionResponse,
    input: CreateAssistanceRequestInput,
  ): Promise<CreatedAssistanceRequest>;
  /** Raised by the AI assistant when a guest needs a person; deduplicated like guest requests. */
  raiseAiHandoff(guest: GuestSessionResponse, note: string): Promise<CreatedAssistanceRequest>;
  listForSession(tableSessionId: string): Promise<AssistanceRequest[]>;
  /** Active requests (open or acknowledged) of tables that are still seated. */
  listActive(): Promise<AssistanceRequest[]>;
  acknowledge(id: string, user: StaffUser): Promise<AssistanceRequest>;
  resolve(id: string, user: StaffUser): Promise<AssistanceRequest>;
}

function rooms(request: AssistanceRequest): string[] {
  return [
    request.assignedWaiterId
      ? REALTIME_ROOMS.waiter(request.assignedWaiterId)
      : REALTIME_ROOMS.waiters,
    REALTIME_ROOMS.admin,
    ...(request.tableSessionId ? [REALTIME_ROOMS.table(request.tableSessionId)] : []),
  ];
}

export function createServiceService(options: ServiceServiceOptions): ServiceService {
  const { repository, publisher } = options;
  const now = options.now ?? (() => new Date());

  const publish = (event: RealtimeEvent, request: AssistanceRequest) =>
    publisher.publish(event, request, rooms(request));

  async function move(
    id: string,
    user: StaffUser,
    from: readonly AssistanceRequestStatus[],
    to: AssistanceRequestStatus,
    event: RealtimeEvent,
  ): Promise<AssistanceRequest> {
    const existing = await repository.findById(id);
    if (!existing) throw AppError.notFound('Request not found');
    const updated = await repository.transition(id, { from, to, handledById: user.id, at: now() });
    if (!updated) {
      throw new AppError(
        API_ERROR_CODES.conflict,
        409,
        existing.status === 'RESOLVED'
          ? 'This request is already resolved'
          : 'This request changed meanwhile. Refresh and try again.',
        { status: existing.status },
      );
    }
    publish(event, updated);
    return updated;
  }

  async function raise(
    guest: GuestSessionResponse,
    type: AssistanceRequestType,
    note: string | null,
  ): Promise<CreatedAssistanceRequest> {
    const existing = await repository.findActive(guest.session.id, type);
    if (existing) return { request: existing, created: false };
    const request = await repository.create({
      tableId: guest.table.id,
      tableSessionId: guest.session.id,
      type,
      note,
    });
    publish(REALTIME_EVENTS.assistanceRequested, request);
    return { request, created: true };
  }

  return {
    createForGuest: (guest, { type, note }) => raise(guest, type, note ?? null),

    raiseAiHandoff: (guest, note) => raise(guest, 'AI_HANDOFF', note.slice(0, 300)),

    listForSession: (tableSessionId) =>
      repository.list({ statuses: ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'], tableSessionId }),

    listActive: () =>
      repository.list({ statuses: ACTIVE_ASSISTANCE_STATUSES, openSessionsOnly: true }),

    acknowledge: (id, user) =>
      move(id, user, ['OPEN'], 'ACKNOWLEDGED', REALTIME_EVENTS.assistanceAcknowledged),

    resolve: (id, user) =>
      move(id, user, ['OPEN', 'ACKNOWLEDGED'], 'RESOLVED', REALTIME_EVENTS.assistanceResolved),
  };
}
