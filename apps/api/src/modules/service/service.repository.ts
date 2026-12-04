import type { Prisma, PrismaClient } from '@resto/db';
import type {
  AssistanceRequest,
  AssistanceRequestStatus,
  AssistanceRequestType,
} from '@resto/shared';

export interface NewAssistanceRequest {
  tableId: string;
  tableSessionId: string;
  type: AssistanceRequestType;
  note: string | null;
}

export interface AssistanceFilter {
  statuses: readonly AssistanceRequestStatus[];
  tableSessionId?: string;
  /** Leave out requests whose table session has closed (they are stale for waiters). */
  openSessionsOnly?: boolean;
}

export interface AssistanceTransition {
  from: readonly AssistanceRequestStatus[];
  to: AssistanceRequestStatus;
  handledById: string;
  at: Date;
}

export interface ServiceRepository {
  create(data: NewAssistanceRequest): Promise<AssistanceRequest>;
  findById(id: string): Promise<AssistanceRequest | null>;
  /** The active request of this type for the session, if any (prevents duplicates). */
  findActive(
    tableSessionId: string,
    type: AssistanceRequestType,
  ): Promise<AssistanceRequest | null>;
  list(filter: AssistanceFilter): Promise<AssistanceRequest[]>;
  /** Compare-and-set on the current status; null when the request was not in `from`. */
  transition(id: string, change: AssistanceTransition): Promise<AssistanceRequest | null>;
}

const include = {
  table: { select: { id: true, label: true, assignedWaiterId: true } },
  handledBy: { select: { id: true, name: true } },
} as const satisfies Prisma.AssistanceRequestInclude;

type Row = Prisma.AssistanceRequestGetPayload<{ include: typeof include }>;

function toRequest(row: Row): AssistanceRequest {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    note: row.note,
    table: { id: row.table.id, label: row.table.label },
    tableSessionId: row.tableSessionId,
    assignedWaiterId: row.table.assignedWaiterId,
    handledBy: row.handledBy,
    createdAt: row.createdAt.toISOString(),
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}

export function createServiceRepository(prisma: PrismaClient): ServiceRepository {
  return {
    async create(data) {
      return toRequest(await prisma.assistanceRequest.create({ data, include }));
    },

    async findById(id) {
      const row = await prisma.assistanceRequest.findUnique({ where: { id }, include });
      return row ? toRequest(row) : null;
    },

    async findActive(tableSessionId, type) {
      const row = await prisma.assistanceRequest.findFirst({
        where: { tableSessionId, type, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
        orderBy: { createdAt: 'asc' },
        include,
      });
      return row ? toRequest(row) : null;
    },

    async list({ statuses, tableSessionId, openSessionsOnly }) {
      const rows = await prisma.assistanceRequest.findMany({
        where: {
          status: { in: [...statuses] },
          ...(tableSessionId ? { tableSessionId } : {}),
          ...(openSessionsOnly ? { tableSession: { status: 'OPEN' } } : {}),
        },
        orderBy: { createdAt: 'asc' },
        take: 200,
        include,
      });
      return rows.map(toRequest);
    },

    async transition(id, { from, to, handledById, at }) {
      const timestamps = to === 'ACKNOWLEDGED' ? { acknowledgedAt: at } : { resolvedAt: at };
      return prisma.$transaction(async (tx) => {
        const { count } = await tx.assistanceRequest.updateMany({
          where: { id, status: { in: [...from] } },
          data: { status: to, handledById, ...timestamps },
        });
        if (count === 0) return null;
        return toRequest(await tx.assistanceRequest.findUniqueOrThrow({ where: { id }, include }));
      });
    },
  };
}
