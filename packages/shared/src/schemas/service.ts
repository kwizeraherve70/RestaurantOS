import { z } from 'zod';

/** Values match the Prisma `AssistanceRequestType` enum. */
export const ASSISTANCE_REQUEST_TYPES = ['CALL_WAITER', 'BILL', 'HELP', 'AI_HANDOFF'] as const;
export type AssistanceRequestType = (typeof ASSISTANCE_REQUEST_TYPES)[number];

/** Types a guest can raise from the table; `AI_HANDOFF` is raised by the AI assistant (Phase 2). */
export const GUEST_ASSISTANCE_TYPES = ['CALL_WAITER', 'BILL', 'HELP'] as const;
export type GuestAssistanceType = (typeof GUEST_ASSISTANCE_TYPES)[number];

export const ASSISTANCE_REQUEST_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type AssistanceRequestStatus = (typeof ASSISTANCE_REQUEST_STATUSES)[number];

/** Requests a waiter still has to deal with. */
export const ACTIVE_ASSISTANCE_STATUSES = ['OPEN', 'ACKNOWLEDGED'] as const;

// ─── Responses ────────────────────────────────────────────────────────────

export const assistanceRequestSchema = z.object({
  id: z.string(),
  type: z.enum(ASSISTANCE_REQUEST_TYPES),
  status: z.enum(ASSISTANCE_REQUEST_STATUSES),
  note: z.string().nullable(),
  table: z.object({ id: z.string(), label: z.string() }),
  tableSessionId: z.string().nullable(),
  /** The waiter the table is assigned to, so the waiter app can highlight "mine". */
  assignedWaiterId: z.string().nullable(),
  handledBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  acknowledgedAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
});

export type AssistanceRequest = z.infer<typeof assistanceRequestSchema>;

export const assistanceRequestListResponseSchema = z.object({
  requests: z.array(assistanceRequestSchema),
});

export type AssistanceRequestListResponse = z.infer<typeof assistanceRequestListResponseSchema>;

// ─── Inputs ───────────────────────────────────────────────────────────────

export const createAssistanceRequestInputSchema = z.object({
  type: z.enum(GUEST_ASSISTANCE_TYPES),
  note: z
    .string()
    .trim()
    .max(300)
    .transform((value) => (value.length > 0 ? value : undefined))
    .optional(),
});

export type CreateAssistanceRequestInput = z.infer<typeof createAssistanceRequestInputSchema>;
