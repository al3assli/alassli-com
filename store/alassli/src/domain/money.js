export function assertMinorAmount(value, field = 'amount_minor') {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative safe integer`);
  }
  return value;
}

export function calculateCommission(amountMinor, { rateBps = 0, fixedMinor = 0 } = {}) {
  assertMinorAmount(amountMinor);
  assertMinorAmount(rateBps, 'rate_bps');
  assertMinorAmount(fixedMinor, 'fixed_minor');
  if (rateBps > 10000) throw new Error('rate_bps cannot exceed 10000');
  return Math.floor((amountMinor * rateBps) / 10000) + fixedMinor;
}

export function calculateTax(amountMinor, taxBps = 0) {
  assertMinorAmount(amountMinor);
  assertMinorAmount(taxBps, 'tax_bps');
  if (taxBps > 10000) throw new Error('tax_bps cannot exceed 10000');
  return Math.floor((amountMinor * taxBps) / 10000);
}

export function calculateLineSnapshot({ unitAmountMinor, quantity = 1, taxBps = 0, commission }) {
  assertMinorAmount(unitAmountMinor, 'unit_amount_minor');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
    throw new Error('quantity must be an integer between 1 and 1000');
  }
  const subtotalMinor = unitAmountMinor * quantity;
  assertMinorAmount(subtotalMinor, 'subtotal_minor');
  const taxMinor = calculateTax(subtotalMinor, taxBps);
  const commissionMinor = calculateCommission(subtotalMinor, commission);
  return {
    subtotalMinor,
    taxMinor,
    commissionMinor,
    totalMinor: subtotalMinor + taxMinor,
    vendorNetMinor: subtotalMinor + taxMinor - commissionMinor
  };
}

export function sumLedgerLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) throw new Error('ledger lines are required');
  const debit = lines.filter((line) => line.direction === 'debit').reduce((sum, line) => sum + assertMinorAmount(line.amountMinor), 0);
  const credit = lines.filter((line) => line.direction === 'credit').reduce((sum, line) => sum + assertMinorAmount(line.amountMinor), 0);
  if (debit !== credit) throw new Error(`ledger transaction is not balanced: debit=${debit}, credit=${credit}`);
  return { debit, credit };
}
