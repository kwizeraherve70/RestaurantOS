/**
 * Money is an integer in the smallest currency unit (RWF has none → whole francs).
 * Never use floats for money.
 */
export interface Money {
  amount: number;
  currency: string;
}

export function assertMoneyAmount(amount: number): void {
  if (!Number.isSafeInteger(amount)) {
    throw new Error(`Money amount must be a safe integer, got ${amount}`);
  }
}
