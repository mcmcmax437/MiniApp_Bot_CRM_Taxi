import { ExpenseCategory, PaymentMethod, PaymentType } from "@taxi/shared";
import { describe, expect, it } from "vitest";
import type { Car, Expense, Payment } from "../../types";
import { monthCarDeals, monthNetByChannel, monthSheetEntries, sumMonthSheet } from "./monthSheet";

function payment(partial: Partial<Payment> & Pick<Payment, "amount" | "method">): Payment {
  return {
    id: "p",
    driverId: "driver-1",
    carId: null,
    discountAmount: 0,
    date: "2026-09-15",
    type: PaymentType.RENT,
    note: null,
    receivedByPartner: false,
    partnerSettled: false,
    ...partial,
  };
}

function expense(partial: Partial<Expense> & Pick<Expense, "amount">): Expense {
  return {
    id: "e",
    carId: null,
    category: ExpenseCategory.OTHER,
    date: "2026-09-15",
    note: null,
    tag: null,
    paidByPartner: false,
    partnerSettled: false,
    paidByFather: false,
    ...partial,
  };
}

describe("sumMonthSheet", () => {
  it("matches the September settlement sheet", () => {
    const sheet = sumMonthSheet(
      [
        payment({ amount: 3035, method: PaymentMethod.CASH }),
        payment({ amount: 6950, method: PaymentMethod.CASH, receivedByPartner: true }),
        payment({ amount: 13664.05, method: PaymentMethod.BANK }),
      ],
      [expense({ amount: 7478.64, paidByPartner: true }), expense({ amount: 6775.16 })],
      "2026-09",
    );
    expect(sheet.incomeSum).toBe(23649.05);
    expect(sheet.expenseSum).toBe(14253.8);
    expect(sheet.partnerNet).toBe(-528.64);
    expect(sheet.net).toBe(9395.25);
  });

  it("shows taxes apart from my expenses and still subtracts them", () => {
    const sheet = sumMonthSheet(
      [payment({ amount: 100, method: PaymentMethod.CASH, date: "2026-09-01" })],
      [
        expense({ amount: 40 }),
        expense({ amount: 50, category: ExpenseCategory.TAX }),
        expense({ amount: 10, category: ExpenseCategory.TAX, paidByPartner: true }),
      ],
      "2026-09",
    );
    expect(sheet.expenseMine).toBe(40);
    expect(sheet.expensePartner).toBe(0);
    expect(sheet.tax).toBe(60);
    expect(sheet.expenseSum).toBe(100);
    expect(sheet.net).toBe(0);
  });

  it("leaves car purchases out until included", () => {
    const rows = [expense({ amount: 20000, category: ExpenseCategory.CAR_PURCHASE, note: "Purchase of OP8645U" })];
    const hidden = sumMonthSheet([], rows, "2026-09");
    const shown = sumMonthSheet([], rows, "2026-09", true);
    expect(hidden.expenseMine).toBe(0);
    expect(hidden.carPurchases).toBe(20000);
    expect(hidden.expenseSum).toBe(0);
    // Its own line: never in "mine", only in the sum once included.
    expect(shown.expenseMine).toBe(0);
    expect(shown.expenseSum).toBe(20000);
    expect(shown.net).toBe(-20000);
  });
});

describe("other income", () => {
  it("puts OTHER payments and payments with no driver in their own row", () => {
    const sheet = sumMonthSheet(
      [
        payment({ amount: 700, method: PaymentMethod.CASH }),
        payment({ amount: 300, method: PaymentMethod.BANK, type: PaymentType.OTHER }),
        payment({ amount: 150, method: PaymentMethod.CASH, driverId: null, receivedByPartner: true }),
        payment({ amount: 50, method: PaymentMethod.BANK, type: PaymentType.FINE }),
      ],
      [],
      "2026-09",
    );
    expect(sheet.cashMine).toBe(700);
    expect(sheet.bankIncome).toBe(50);
    expect(sheet.cashPartner).toBe(0);
    expect(sheet.otherIncome).toBe(450);
    expect(sheet.incomeSum).toBe(1200);
    // The partner still holds the 150 in cash.
    expect(sheet.partnerNet).toBe(150);
  });

  it("lists exactly the records behind each cell", () => {
    const payments = [
      payment({ id: "rent", amount: 700, method: PaymentMethod.CASH, date: "2026-09-02" }),
      payment({ id: "other", amount: 300, method: PaymentMethod.BANK, type: PaymentType.OTHER, date: "2026-09-03" }),
      payment({ id: "nodriver", amount: 150, method: PaymentMethod.CASH, driverId: null, date: "2026-09-01" }),
      payment({ id: "deposit", amount: 500, method: PaymentMethod.CASH, type: PaymentType.DEPOSIT }),
      payment({ id: "oct", amount: 90, method: PaymentMethod.BANK, type: PaymentType.OTHER, date: "2026-10-01" }),
    ];
    const expenses = [
      expense({ id: "mine", amount: 40 }),
      expense({ id: "tax", amount: 50, category: ExpenseCategory.TAX }),
      expense({ id: "partner", amount: 10, paidByPartner: true }),
    ];
    const ids = (bucket: Parameters<typeof monthSheetEntries>[3]) => {
      const r = monthSheetEntries(payments, expenses, "2026-09", bucket);
      return [...r.payments, ...r.expenses].map((x) => x.id);
    };
    expect(ids("other")).toEqual(["nodriver", "other"]);
    expect(ids("cashMine")).toEqual(["rent"]);
    expect(ids("bank")).toEqual([]);
    expect(ids("expenseMine")).toEqual(["mine"]);
    expect(ids("tax")).toEqual(["tax"]);
    expect(ids("expensePartner")).toEqual(["partner"]);
  });
});

describe("car sales and purchases", () => {
  const car = (id: string, plate: string, extra: Partial<Car> = {}) =>
    ({
      id,
      plate,
      make: "Toyota",
      model: "Prius",
      year: null,
      status: "ACTIVE",
      insuranceExpiry: null,
      inspectionExpiry: null,
      notes: null,
      ...extra,
    }) as Car;
  const cars = [
    car("sold", "PY5542H", { purchasePrice: 12000, salePrice: 15000 }),
    car("new", "SK234VM", { purchasePrice: 9000 }),
  ];
  const payments = [
    payment({
      id: "s1",
      amount: 1000,
      method: PaymentMethod.BANK,
      type: PaymentType.SALE,
      carId: "sold",
      date: "2026-10-30",
    }),
    payment({
      id: "s2",
      amount: 6000,
      method: PaymentMethod.CASH,
      type: PaymentType.SALE,
      carId: "sold",
      date: "2026-11-05",
    }),
    payment({
      id: "s3",
      amount: 2000,
      method: PaymentMethod.CASH,
      type: PaymentType.SALE,
      carId: "sold",
      receivedByPartner: true,
      date: "2026-11-06",
    }),
    payment({ id: "r", amount: 500, method: PaymentMethod.CASH, date: "2026-11-07" }),
  ];
  const expenses = [
    expense({
      id: "b1",
      amount: 5000,
      category: ExpenseCategory.CAR_PURCHASE,
      carId: "new",
      method: PaymentMethod.BANK,
      date: "2026-11-28",
    }),
    expense({
      id: "b2",
      amount: 3000,
      category: ExpenseCategory.CAR_PURCHASE,
      carId: "new",
      method: PaymentMethod.CASH,
      date: "2026-11-28",
    }),
    expense({
      id: "b3",
      amount: 1000,
      category: ExpenseCategory.CAR_PURCHASE,
      carId: "new",
      paidByPartner: true,
      date: "2026-11-28",
    }),
    expense({ id: "x", amount: 200, date: "2026-11-10" }),
  ];

  it("lists each car with the money that moved and what is still owed", () => {
    const deals = monthCarDeals(payments, expenses, cars, "2026-11");
    expect(deals.sold).toBe(8000);
    expect(deals.bought).toBe(9000);
    const sold = deals.rows.find((r) => r.carId === "sold")!;
    expect(sold.sold).toEqual({ total: 8000, cashMine: 6000, cashPartner: 2000, bank: 0 });
    // October deposit counts toward what was received for the sale.
    expect(sold.saleReceived).toBe(9000);
    expect(sold.saleRemaining).toBe(6000);
    expect(sold.margin).toBe(3000);
    const bought = deals.rows.find((r) => r.carId === "new")!;
    expect(bought.bought).toEqual({ total: 9000, cash: 3000, bank: 5000, partner: 1000, unknown: 0 });
    expect(bought.margin).toBeNull();
  });

  it("keeps sale and purchase money out of the cash, bank and expense rows", () => {
    const sheet = sumMonthSheet(payments, expenses, "2026-11", true);
    // Only the 500 rent is cash; the 6000 + 2000 sale is its own line.
    expect(sheet.cashMine).toBe(500);
    expect(sheet.cashPartner).toBe(0);
    expect(sheet.bankIncome).toBe(0);
    expect(sheet.carSales).toBe(8000);
    expect(sheet.incomeSum).toBe(8500);
    // Only the 200 expense is "mine"; the purchase is its own line.
    expect(sheet.expenseMine).toBe(200);
    expect(sheet.expensePartner).toBe(0);
    expect(sheet.carPurchases).toBe(9000);
    expect(sheet.expenseSum).toBe(9200);
    // Partner took 2000 of the sale in cash and paid 1000 of the purchase.
    expect(sheet.partnerNet).toBe(1000);
  });

  it("counts sales and purchases in the sums together, or neither", () => {
    const off = sumMonthSheet(payments, expenses, "2026-11");
    expect(off.carSales).toBe(8000);
    expect(off.carPurchases).toBe(9000);
    expect(off.incomeSum).toBe(500);
    expect(off.expenseSum).toBe(200);
    expect(off.net).toBe(300);
    expect(off.netWithCars).toBe(-700);
    // Partner sale cash and partner-paid purchase are left out too.
    expect(off.partnerNet).toBe(0);
    const on = sumMonthSheet(payments, expenses, "2026-11", true);
    expect(on.net).toBe(-700);
    expect(on.netWithoutCars).toBe(300);
  });
});

describe("monthNetByChannel", () => {
  it("splits the net into card, my cash, partner cash and unknown, adding up to the net", () => {
    const payments = [
      payment({ amount: 1000, method: PaymentMethod.BANK }),
      payment({ amount: 600, method: PaymentMethod.CASH }),
      payment({ amount: 400, method: PaymentMethod.CASH, receivedByPartner: true }),
      payment({ amount: 5000, method: PaymentMethod.CASH, type: PaymentType.SALE }),
    ];
    const expenses = [
      expense({ amount: 300, method: PaymentMethod.BANK }),
      expense({ amount: 100, method: PaymentMethod.CASH }),
      expense({ amount: 50, paidByPartner: true }),
      // Taxes with no method are paid by bank transfer; other method-less expenses stay unknown.
      expense({ amount: 70, category: ExpenseCategory.TAX }),
      expense({ amount: 30 }),
      expense({
        amount: 2000,
        category: ExpenseCategory.CAR_PURCHASE,
        method: PaymentMethod.BANK,
        note: "Purchase of X",
      }),
    ];
    for (const include of [false, true]) {
      const split = monthNetByChannel(payments, expenses, "2026-09", include);
      const sheet = sumMonthSheet(payments, expenses, "2026-09", include);
      expect(split.bank + split.cashMine + split.cashPartner + split.unknown).toBeCloseTo(sheet.net, 2);
      expect(split.cashPartner).toBe(sheet.partnerNet);
    }
    expect(monthNetByChannel(payments, expenses, "2026-09")).toEqual({
      bank: 630,
      cashMine: 500,
      cashPartner: 350,
      unknown: -30,
    });
    expect(monthNetByChannel(payments, expenses, "2026-09", true)).toEqual({
      bank: -1370,
      cashMine: 5500,
      cashPartner: 350,
      unknown: -30,
    });
  });
});
