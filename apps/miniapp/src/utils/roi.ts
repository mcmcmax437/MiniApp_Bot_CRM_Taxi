/**
 * Formats a raw ROI ratio (income/expenses × 100) into a user-facing return
 * percentage. The raw value uses 100% as the break-even line:
 *
 *   - 100%   → the business broke even (income == expenses)
 *   - > 100% → profit; anything above 100% is a positive return
 *   - < 100% → loss; anything below 100% is a negative return
 *
 * Because the raw ratio is unintuitive at a glance ("50% return? that
 * sounds great!"), we display the **delta from break-even** with a sign,
 * so the user immediately sees profit vs. loss without doing the math.
 *   -  50  → "-50.0%"  (income covered 50% of expenses — half a loss)
 *   - 100  →  "0.0%"   (broke even)
 *   - 150  → "+50.0%"  (50% above break-even — a real profit)
 *   - 200  → "+100.0%" (doubled the expenses as income)
 *
 * Returns "—" when the input is null/undefined (no expenses yet).
 */
export function formatRoi(percent: number | null | undefined): string {
  if (percent == null) return "—";
  // Round the delta first so the displayed number doesn't wobble across the
  // 100% boundary (e.g. 99.96 → "-0.0%" looks wrong).
  const delta = round2(percent - 100);
  const rounded = Math.round((delta + Number.EPSILON) * 10) / 10;
  // Use the rounded value for the sign too — if it's exactly 0 we drop the
  // sign entirely ("break even" reads better than "+0.0%").
  let body: string;
  if (rounded > 0) body = `+${rounded.toFixed(1)}%`;
  else if (rounded < 0) body = `${rounded.toFixed(1)}%`;
  else body = `0.0%`;
  return body;
}

/**
 * ROI = (Income / Expenses) × 100%
 *
 * Definition: how many zł of real income was earned for every 1 zł spent
 * on operating expenses (over the selected period). When ROI > 100%, the
 * fleet brought in more than it cost to run; below 100% it ran at a loss.
 *
 * "Income" here means money the fleet actually received — rent, fines, and
 * car sales. Deposits and refunds that drivers leave when they take a car
 * are NOT income (they're money held on the owner's behalf and returned),
 * and DISCOUNT entries reduce what we owe back to drivers, not money we received.
 *
 * "Expenses" includes all money spent to run the fleet — operating costs
 * and taxes (taxes are recorded separately in Finance but still reduce profit).
 *
 * Returns null when expenses are zero so we can render "—" instead of a
 * misleading "Infinity%".
 */
export function calcRoi(income: number, expenses: number): number | null {
  if (!(expenses > 0)) return null;
  return round2((income / expenses) * 100);
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
