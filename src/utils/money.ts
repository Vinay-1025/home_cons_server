export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computePaymentStatus(
  totalAmount: number,
  amountPaid: number
): 'unpaid' | 'partially_paid' | 'paid' {
  const total = roundMoney(totalAmount);
  const paid = roundMoney(amountPaid);
  if (paid <= 0) return 'unpaid';
  if (paid >= total) return 'paid';
  return 'partially_paid';
}

export function computePendingAmount(totalAmount: number, amountPaid: number): number {
  return Math.max(0, roundMoney(roundMoney(totalAmount) - roundMoney(amountPaid)));
}
