import { selectionProblem } from '@resto/shared';
import type { CartProposal, MenuIndex } from '@resto/shared';

import type { CartLine, CartStore } from '@/features/cart/cart-store';

/** Whether a suggestion can still be applied to the cart as it is now. */
export type ProposalState = 'ready' | 'unavailable' | 'lineGone';

export function proposalState(
  proposal: CartProposal,
  index: MenuIndex,
  lines: readonly CartLine[],
): ProposalState {
  if (proposal.action === 'remove') {
    return lines.some((line) => line.key === proposal.lineKey) ? 'ready' : 'lineGone';
  }
  // The menu may have changed since the assistant suggested it (sold out, options edited).
  const item = index.items.get(proposal.line.menuItemId);
  if (!item?.available) return 'unavailable';
  return selectionProblem(item, proposal.line.modifierIds, index) ? 'unavailable' : 'ready';
}

/** Applies a confirmed suggestion exactly like the guest's own add/remove would. */
export function applyProposal(
  cart: Pick<CartStore, 'add' | 'setQuantity'>,
  proposal: CartProposal,
  lines: readonly CartLine[],
): void {
  if (proposal.action === 'add') {
    cart.add(proposal.line);
    return;
  }
  const line = lines.find((candidate) => candidate.key === proposal.lineKey);
  if (line) cart.setQuantity(line.key, line.quantity - proposal.quantity);
}
