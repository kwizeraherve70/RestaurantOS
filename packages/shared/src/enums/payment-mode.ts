/** Whether guests pay before the kitchen receives the order or after service. */
export const PAYMENT_MODES = ['PAY_FIRST', 'PAY_AFTER'] as const;

export type PaymentMode = (typeof PAYMENT_MODES)[number];
