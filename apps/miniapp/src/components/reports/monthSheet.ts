import { ExpenseCategory, PaymentMethod, PaymentType, isCarPurchaseExpense } from "@taxi/shared";
import type { Car, Expense, Payment } from "../../types";
import { isIncomePayment, monthKeyFromIso } from "./partnerSettlementFormat";

export type MonthSheet = {
  monthKey: string;
  cashMine: number;
  cashPartner: number;
  bankIncome: number;
  /** Income not from a driver's rental: OTHER payments and payments with no driver. */
  otherIncome: number;
  incomeSum: number;
  expensePartner: number;
  expenseMine: number;
  /** Income tax and other TAX expenses, shown apart from operating costs. */
  tax: number;
  expenseSum: number;
  /** Partner cash income minus expenses the partner paid. */
  partnerNet: number;
  /** All income minus all expenses. */
  net: number;
  /** Car sale money: its own income line, never in cash / bank above.
   *  Counted in incomeSum only when car deals are included. */
  carSales: number;
  /** Car purchase money: its own expense line, never in partner / mine above.
   *  Counted in expenseSum only when purchases are included. */
  carPurchases: number;
  /** Net with car sales and purchases taken out: what the fleet itself earned. */
  netWithoutCars: number;
  /** Net with car sales and purchases both counted. */
  netWithCars: number;
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function emptyMonthSheet(monthKey: string): MonthSheet {
  return {
    monthKey,
    cashMine: 0,
    cashPartner: 0,
    bankIncome: 0,
    otherIncome: 0,
    incomeSum: 0,
    expensePartner: 0,
    expenseMine: 0,
    tax: 0,
    expenseSum: 0,
    partnerNet: 0,
    net: 0,
    carSales: 0,
    carPurchases: 0,
    netWithoutCars: 0,
    netWithCars: 0,
  };
}

export function monthSheetKeys(payments: Payment[], expenses: Expense[], from: string, to: string): string[] {
  const keys = new Set<string>();
  const fromKey = from.slice(0, 7);
  const toKey = to.slice(0, 7);
  for (const p of payments) {
    const key = monthKeyFromIso(p.date);
    if (key < fromKey || key > toKey) continue;
    if (!isIncomePayment(p.type as PaymentType)) continue;
    keys.add(key);
  }
  for (const e of expenses) {
    const key = monthKeyFromIso(e.date);
    if (key < fromKey || key > toKey) continue;
    // Purchase months always show: the car deals block lists them.
    keys.add(key);
  }
  return [...keys].sort();
}

/** Income that did not come from a driver renting a car. */
export function isOtherIncomePayment(p: Pick<Payment, "type" | "driverId">): boolean {
  return p.type === PaymentType.OTHER || !p.driverId;
}

/** The table cell a record is counted in. */
export type SheetBucket =
  | "cashMine"
  | "cashPartner"
  | "bank"
  | "other"
  | "sale"
  | "expensePartner"
  | "expenseMine"
  | "tax"
  | "purchase";

/** Which income cell a payment goes to; null for deposits, refunds and discounts. */
export function paymentBucket(p: Payment): SheetBucket | null {
  if (!isIncomePayment(p.type as PaymentType)) return null;
  if (p.type === PaymentType.SALE) return "sale";
  if (isOtherIncomePayment(p)) return "other";
  if (p.method === PaymentMethod.BANK) return "bank";
  return p.receivedByPartner ? "cashPartner" : "cashMine";
}

/** Which expense cell an expense goes to. */
export function expenseBucket(e: Expense): SheetBucket {
  if (isCarPurchaseExpense(e)) return "purchase";
  if (e.category === ExpenseCategory.TAX) return "tax";
  return e.paidByPartner ? "expensePartner" : "expenseMine";
}

/** Every payment and expense counted in one cell of one month, oldest first. */
export function monthSheetEntries(
  payments: Payment[],
  expenses: Expense[],
  monthKey: string,
  bucket: SheetBucket,
): { payments: Payment[]; expenses: Expense[] } {
  const byDate = <T extends { date: string }>(a: T, b: T) => a.date.localeCompare(b.date);
  return {
    payments: payments.filter((p) => monthKeyFromIso(p.date) === monthKey && paymentBucket(p) === bucket).sort(byDate),
    expenses: expenses.filter((e) => monthKeyFromIso(e.date) === monthKey && expenseBucket(e) === bucket).sort(byDate),
  };
}

/**
 * One month: cash you received, cash the partner received, bank, other income
 * and who paid expenses. Car sales and purchases are their own lines and count
 * in the sums together, only when `includeCarDeals` is on.
 */
export function sumMonthSheet(
  payments: Payment[],
  expenses: Expense[],
  monthKey: string,
  includeCarDeals = false,
): MonthSheet {
  const out = emptyMonthSheet(monthKey);
  let partnerSaleCash = 0;
  let partnerPurchases = 0;
  let partnerOtherCash = 0;

  for (const p of payments) {
    if (monthKeyFromIso(p.date) !== monthKey) continue;
    const bucket = paymentBucket(p);
    // The partner still holds cash they took for a sale or other income.
    const partnerCash = p.method !== PaymentMethod.BANK && p.receivedByPartner;
    if (bucket === "sale") {
      out.carSales += p.amount;
      if (partnerCash) partnerSaleCash += p.amount;
    } else if (bucket === "other") {
      out.otherIncome += p.amount;
      if (partnerCash) partnerOtherCash += p.amount;
    } else if (bucket === "bank") out.bankIncome += p.amount;
    else if (bucket === "cashPartner") out.cashPartner += p.amount;
    else if (bucket === "cashMine") out.cashMine += p.amount;
  }

  for (const e of expenses) {
    if (monthKeyFromIso(e.date) !== monthKey) continue;
    const bucket = expenseBucket(e);
    if (bucket === "purchase") {
      out.carPurchases += e.amount;
      if (e.paidByPartner) partnerPurchases += e.amount;
    } else if (bucket === "tax") out.tax += e.amount;
    else if (bucket === "expensePartner") out.expensePartner += e.amount;
    else out.expenseMine += e.amount;
  }

  out.cashMine = round2(out.cashMine);
  out.cashPartner = round2(out.cashPartner);
  out.bankIncome = round2(out.bankIncome);
  out.otherIncome = round2(out.otherIncome);
  out.carSales = round2(out.carSales);
  out.carPurchases = round2(out.carPurchases);
  out.expensePartner = round2(out.expensePartner);
  out.expenseMine = round2(out.expenseMine);
  out.tax = round2(out.tax);
  const fleetIncome = out.cashMine + out.cashPartner + out.bankIncome + out.otherIncome;
  const fleetExpense = out.expensePartner + out.expenseMine + out.tax;
  const salesCounted = includeCarDeals ? out.carSales : 0;
  const purchasesCounted = includeCarDeals ? out.carPurchases : 0;
  out.incomeSum = round2(fleetIncome + salesCounted);
  out.expenseSum = round2(fleetExpense + purchasesCounted);
  out.partnerNet = round2(
    out.cashPartner +
      partnerOtherCash -
      out.expensePartner +
      (includeCarDeals ? partnerSaleCash - partnerPurchases : 0),
  );
  out.net = round2(out.incomeSum - out.expenseSum);
  out.netWithoutCars = round2(fleetIncome - fleetExpense);
  out.netWithCars = round2(out.netWithoutCars + out.carSales - out.carPurchases);
  return out;
}

/** Where a month's net ended up: on the card, in my cash, with the partner, or unknown. */
export type NetByChannel = {
  /** Bank income minus expenses paid from the bank. */
  bank: number;
  /** Cash I received minus expenses I paid in cash. */
  cashMine: number;
  /** Cash the partner received minus expenses the partner paid. */
  cashPartner: number;
  /** Expenses with no payment method recorded (older entries); always ≤ 0. */
  unknown: number;
};

/**
 * Splits the month's net by where the money actually is. The four parts add up
 * to `sumMonthSheet(...).net` with the same `includeCarDeals`.
 */
export function monthNetByChannel(
  payments: Payment[],
  expenses: Expense[],
  monthKey: string,
  includeCarDeals = false,
): NetByChannel {
  const out: NetByChannel = { bank: 0, cashMine: 0, cashPartner: 0, unknown: 0 };
  for (const p of payments) {
    if (monthKeyFromIso(p.date) !== monthKey) continue;
    const bucket = paymentBucket(p);
    if (!bucket || (bucket === "sale" && !includeCarDeals)) continue;
    if (p.method === PaymentMethod.BANK) out.bank += p.amount;
    else if (p.receivedByPartner) out.cashPartner += p.amount;
    else out.cashMine += p.amount;
  }
  for (const e of expenses) {
    if (monthKeyFromIso(e.date) !== monthKey) continue;
    if (expenseBucket(e) === "purchase" && !includeCarDeals) continue;
    if (e.paidByPartner) out.cashPartner -= e.amount;
    // Taxes are always paid by bank transfer, even when no method was recorded.
    else if (e.method === PaymentMethod.BANK || (!e.method && e.category === ExpenseCategory.TAX)) out.bank -= e.amount;
    else if (e.method === PaymentMethod.CASH) out.cashMine -= e.amount;
    else out.unknown -= e.amount;
  }
  return {
    bank: round2(out.bank),
    cashMine: round2(out.cashMine),
    cashPartner: round2(out.cashPartner),
    unknown: round2(out.unknown),
  };
}

export type CarDealRow = {
  carId: string | null;
  plate: string;
  title: string;
  /** Purchase money paid this month, and how. */
  bought: { total: number; cash: number; bank: number; partner: number; unknown: number };
  /** Sale money received this month, and by whom. */
  sold: { total: number; cashMine: number; cashPartner: number; bank: number };
  purchasePrice: number | null;
  salePrice: number | null;
  /** Sale money received for this car up to the end of this month. */
  saleReceived: number;
  /** salePrice − saleReceived when the car is sold and not fully paid. */
  saleRemaining: number;
  /** salePrice − purchasePrice when both are known. */
  margin: number | null;
};

export type CarDeals = { rows: CarDealRow[]; bought: number; sold: number };

function expenseCarId(e: Expense): string | null {
  return e.carId ?? e.cars?.[0]?.id ?? e.car?.id ?? null;
}

/** Cars bought or sold in a month, with the money that moved and what is still owed. */
export function monthCarDeals(payments: Payment[], expenses: Expense[], cars: Car[], monthKey: string): CarDeals {
  const carById = new Map(cars.map((c) => [c.id, c]));
  const rows = new Map<string, CarDealRow>();
  const row = (carId: string | null, plateHint?: string): CarDealRow => {
    const key = carId ?? "none";
    let r = rows.get(key);
    if (!r) {
      const car = carId ? carById.get(carId) : undefined;
      r = {
        carId,
        plate: car?.plate ?? plateHint ?? "",
        title: [car?.make, car?.model].filter(Boolean).join(" "),
        bought: { total: 0, cash: 0, bank: 0, partner: 0, unknown: 0 },
        sold: { total: 0, cashMine: 0, cashPartner: 0, bank: 0 },
        purchasePrice: car?.purchasePrice ?? null,
        salePrice: car?.salePrice ?? null,
        saleReceived: 0,
        saleRemaining: 0,
        margin: null,
      };
      rows.set(key, r);
    }
    return r;
  };

  for (const e of expenses) {
    if (monthKeyFromIso(e.date) !== monthKey || !isCarPurchaseExpense(e)) continue;
    const r = row(expenseCarId(e), e.car?.plate ?? e.cars?.[0]?.plate);
    r.bought.total += e.amount;
    if (e.paidByPartner) r.bought.partner += e.amount;
    else if (e.method === PaymentMethod.CASH) r.bought.cash += e.amount;
    else if (e.method === PaymentMethod.BANK) r.bought.bank += e.amount;
    else r.bought.unknown += e.amount;
  }
  for (const p of payments) {
    if (p.type !== PaymentType.SALE || monthKeyFromIso(p.date) !== monthKey) continue;
    const r = row(p.carId ?? p.car?.id ?? null, p.car?.plate);
    r.sold.total += p.amount;
    if (p.method === PaymentMethod.BANK) r.sold.bank += p.amount;
    else if (p.receivedByPartner) r.sold.cashPartner += p.amount;
    else r.sold.cashMine += p.amount;
  }

  const list = [...rows.values()];
  for (const r of list) {
    if (r.carId) {
      r.saleReceived = round2(
        payments
          .filter(
            (p) =>
              p.type === PaymentType.SALE && (p.carId ?? p.car?.id) === r.carId && monthKeyFromIso(p.date) <= monthKey,
          )
          .reduce((s, p) => s + p.amount, 0),
      );
    } else {
      r.saleReceived = round2(r.sold.total);
    }
    r.saleRemaining = r.salePrice != null ? Math.max(0, round2(r.salePrice - r.saleReceived)) : 0;
    r.margin = r.salePrice != null && r.purchasePrice != null ? round2(r.salePrice - r.purchasePrice) : null;
    for (const k of Object.keys(r.bought) as (keyof CarDealRow["bought"])[]) r.bought[k] = round2(r.bought[k]);
    for (const k of Object.keys(r.sold) as (keyof CarDealRow["sold"])[]) r.sold[k] = round2(r.sold[k]);
  }
  list.sort((a, b) => b.sold.total + b.bought.total - (a.sold.total + a.bought.total));
  return {
    rows: list,
    bought: round2(list.reduce((s, r) => s + r.bought.total, 0)),
    sold: round2(list.reduce((s, r) => s + r.sold.total, 0)),
  };
}
