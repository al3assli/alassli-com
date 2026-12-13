import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCommission, calculateLineSnapshot, sumLedgerLines } from '../src/domain/money.js';
import { assertTransition, canTransition, getTransitions } from '../src/domain/state-machines.js';

test('calculates commission in basis points without floating point', () => {
  assert.equal(calculateCommission(10000, { rateBps: 1250 }), 1250);
  assert.equal(calculateCommission(999, { rateBps: 1000, fixedMinor: 50 }), 149);
});

test('creates immutable line snapshot totals', () => {
  assert.deepEqual(calculateLineSnapshot({ unitAmountMinor: 10000, quantity: 2, taxBps: 1500, commission: { rateBps: 1000 } }), {
    subtotalMinor: 20000,
    taxMinor: 3000,
    commissionMinor: 2000,
    totalMinor: 23000,
    vendorNetMinor: 21000
  });
});

test('requires balanced double-entry ledger lines', () => {
  assert.deepEqual(sumLedgerLines([
    { direction: 'debit', amountMinor: 23000 },
    { direction: 'credit', amountMinor: 21000 },
    { direction: 'credit', amountMinor: 2000 }
  ]), { debit: 23000, credit: 23000 });
  assert.throws(() => sumLedgerLines([{ direction: 'debit', amountMinor: 10 }, { direction: 'credit', amountMinor: 9 }]), /not balanced/);
});

test('allows only explicit order transitions', () => {
  assert.equal(canTransition('order', 'pending_payment', 'paid'), true);
  assert.equal(canTransition('order', 'pending_payment', 'completed'), false);
  assert.deepEqual(getTransitions('order', 'paid'), ['in_progress', 'refund_requested', 'disputed', 'cancelled']);
  assert.equal(assertTransition('order', 'paid', 'in_progress'), 'in_progress');
  assert.throws(() => assertTransition('order', 'paid', 'refunded'), /invalid order transition/);
});

test('listing and vendor review flows are explicit', () => {
  assert.equal(canTransition('listing', 'under_review', 'published'), true);
  assert.equal(canTransition('vendor', 'pending', 'approved'), false);
});
