/** Socket.IO event names. Never redefine these strings elsewhere. */
export const REALTIME_EVENTS = {
  orderCreated: 'order.created',
  orderStatusChanged: 'order.status_changed',
  orderReady: 'order.ready',
  assistanceRequested: 'assistance.requested',
  assistanceAcknowledged: 'assistance.acknowledged',
  assistanceResolved: 'assistance.resolved',
  menuAvailabilityChanged: 'menu.availability_changed',
  paymentUpdated: 'payment.updated',
} as const;

export type RealtimeEvent = (typeof REALTIME_EVENTS)[keyof typeof REALTIME_EVENTS];

/** Socket.IO room names. */
export const REALTIME_ROOMS = {
  kitchen: 'kitchen',
  waiters: 'waiters',
  admin: 'admin',
  waiter: (userId: string) => `waiter:${userId}`,
  table: (sessionId: string) => `table:${sessionId}`,
} as const;
