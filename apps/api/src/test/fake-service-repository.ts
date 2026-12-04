import type { AssistanceRequest } from '@resto/shared';

import type { ServiceRepository } from '@/modules/service/service.repository';

export interface FakeServiceState {
  requests: Map<string, AssistanceRequest>;
}

interface FakeServiceLinks {
  tableInfo(tableId: string): { label: string; assignedWaiterId: string | null };
  sessionOpen(tableSessionId: string): boolean;
  staffName(id: string): string;
}

/** In-memory `ServiceRepository`; table and session data come from the fake tables state. */
export function createFakeServiceRepository(links: FakeServiceLinks) {
  const state: FakeServiceState = { requests: new Map() };
  let counter = 0;
  const copy = (request: AssistanceRequest) => structuredClone(request);
  const isActive = (request: AssistanceRequest) =>
    request.status === 'OPEN' || request.status === 'ACKNOWLEDGED';

  const repository: ServiceRepository = {
    async create(data) {
      counter += 1;
      const table = links.tableInfo(data.tableId);
      const request: AssistanceRequest = {
        id: `req_${counter}`,
        type: data.type,
        status: 'OPEN',
        note: data.note,
        table: { id: data.tableId, label: table.label },
        tableSessionId: data.tableSessionId,
        assignedWaiterId: table.assignedWaiterId,
        handledBy: null,
        createdAt: new Date(Date.UTC(2026, 11, 3, 12, 0, counter)).toISOString(),
        acknowledgedAt: null,
        resolvedAt: null,
      };
      state.requests.set(request.id, request);
      return copy(request);
    },

    async findById(id) {
      const request = state.requests.get(id);
      return request ? copy(request) : null;
    },

    async findActive(tableSessionId, type) {
      const request = [...state.requests.values()].find(
        (candidate) =>
          candidate.tableSessionId === tableSessionId &&
          candidate.type === type &&
          isActive(candidate),
      );
      return request ? copy(request) : null;
    },

    async list({ statuses, tableSessionId, openSessionsOnly }) {
      return [...state.requests.values()]
        .filter(
          (request) =>
            statuses.includes(request.status) &&
            (tableSessionId === undefined || request.tableSessionId === tableSessionId) &&
            (!openSessionsOnly ||
              (request.tableSessionId !== null && links.sessionOpen(request.tableSessionId))),
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(copy);
    },

    async transition(id, { from, to, handledById, at }) {
      const request = state.requests.get(id);
      if (!request || !from.includes(request.status)) return null;
      request.status = to;
      request.handledBy = { id: handledById, name: links.staffName(handledById) };
      if (to === 'ACKNOWLEDGED') request.acknowledgedAt = at.toISOString();
      else request.resolvedAt = at.toISOString();
      return copy(request);
    },
  };

  return { repository, state };
}
