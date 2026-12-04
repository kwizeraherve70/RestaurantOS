import { describe, expect, it } from 'vitest';

import { ORDER_STATUSES } from '@resto/shared';
import type { OrderStatus } from '@resto/shared';

import { checkTransition, ORDER_TRANSITIONS } from './order-state-machine';
import type { OrderActorKind } from './order-state-machine';

const ACTORS: OrderActorKind[] = ['guest', 'system', 'owner', 'manager', 'kitchen', 'waiter'];

/** The full expected matrix, written out by hand so a change to the table must change this too. */
const EXPECTED: Record<string, OrderActorKind[]> = {
  'PENDING_PAYMENT→PLACED': ['system'],
  'PENDING_PAYMENT→CANCELLED': ['guest', 'system', 'owner', 'manager'],
  'PLACED→ACCEPTED': ['owner', 'manager', 'kitchen'],
  'PLACED→CANCELLED': ['guest', 'owner', 'manager', 'kitchen'],
  'ACCEPTED→PREPARING': ['owner', 'manager', 'kitchen'],
  'ACCEPTED→CANCELLED': ['owner', 'manager', 'kitchen'],
  'PREPARING→READY': ['owner', 'manager', 'kitchen'],
  'PREPARING→CANCELLED': ['owner', 'manager'],
  'READY→SERVED': ['owner', 'manager', 'waiter'],
  'READY→CANCELLED': ['owner', 'manager'],
  'SERVED→COMPLETED': ['owner', 'manager', 'waiter'],
  'SERVED→CANCELLED': ['owner', 'manager'],
};

describe('order state machine', () => {
  for (const from of ORDER_STATUSES) {
    for (const to of ORDER_STATUSES) {
      const key = `${from}→${to}`;
      const allowed = EXPECTED[key];
      it(`${key}: ${allowed ? allowed.join(', ') : 'never'}`, () => {
        for (const actor of ACTORS) {
          const expected = !allowed ? 'invalid' : allowed.includes(actor) ? 'allowed' : 'forbidden';
          expect(checkTransition(from, to, actor)).toBe(expected);
        }
      });
    }
  }

  it('has no transitions out of final states and none into PENDING_PAYMENT', () => {
    expect(ORDER_TRANSITIONS.COMPLETED).toEqual({});
    expect(ORDER_TRANSITIONS.CANCELLED).toEqual({});
    for (const from of ORDER_STATUSES) {
      expect(ORDER_TRANSITIONS[from].PENDING_PAYMENT).toBeUndefined();
    }
  });

  it('never skips a step on the happy path', () => {
    const path: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'COMPLETED'];
    for (const [index, from] of path.entries()) {
      for (const to of path.slice(index + 2)) {
        expect(checkTransition(from, to, 'owner')).toBe('invalid');
      }
    }
  });
});
