import { describe, expect, it } from "vitest";
import { ExpenseCategory, PaymentBank, PaymentMethod, PaymentType } from "@taxi/shared";
import type { Expense, Payment } from "../../types";
import {
  checkStatement,
  parseCsvRows,
  parsePkoStatement,
  statementBalances,
  trackerRecordsForPko,
} from "./pkoStatement";

const HEADER =
  '"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","","","","",""';

/** Build a statement; lines are listed newest first like iPKO, balances chained from `opening`. */
function statement(opening: number, lines: Array<{ date: string; type: string; amount: number; details: string[]; pending?: boolean }>): string {
  let balance = opening;
  const rows = lines.map((l) => {
    if (!l.pending) balance = Math.round((balance + l.amount) * 100) / 100;
    const amount = `${l.amount > 0 ? "+" : ""}${l.amount.toFixed(2)}`;
    const saldo = l.pending ? "W rozliczeniu" : `+${balance.toFixed(2)}`;
    const cells = [l.pending ? "" : l.date, l.date, l.type, amount, "PLN", saldo, ...l.details];
    return cells.map((c) => `"${c.replace(/"/g, '""')}"`).join(",");
  });
  return [HEADER, ...rows.reverse()].join("\n");
}

function payment(p: Partial<Payment> & Pick<Payment, "id" | "amount" | "date">): Payment {
  return {
    driverId: null,
    carId: null,
    discountAmount: 0,
    method: PaymentMethod.BANK,
    bank: PaymentBank.PKO,
    type: PaymentType.RENT,
    note: null,
    receivedByPartner: false,
    partnerSettled: false,
    ...p,
  };
}

function expense(e: Partial<Expense> & Pick<Expense, "id" | "amount" | "date">): Expense {
  return {
    carId: null,
    category: ExpenseCategory.OTHER,
    note: null,
    tag: null,
    paidByPartner: false,
    partnerSettled: false,
    paidByFather: false,
    method: PaymentMethod.BANK,
    bank: PaymentBank.PKO,
    ...e,
  };
}

const csv = statement(10000, [
  { date: "2026-11-02", type: "Przelew na konto", amount: 550, details: ["Nazwa nadawcy: FLAGMAN-Z SP. Z O.O.", "Tytuł: Rozliczenie Serhii Hertsak"] },
  { date: "2026-11-03", type: "Płatność kartą", amount: -300, details: ["Lokalizacja: Adres: CARREFOUR Miasto: POZNAN Kraj: POLSKA"] },
  { date: "2026-11-03", type: "WYMIANA W KANTORZE - UZNANIE", amount: 300, details: ["Nazwa nadawcy: OWNER", "Tytuł: FX1 USD/PLN"] },
  { date: "2026-11-05", type: "Przelew na telefon przychodz. wew.", amount: -1215, details: ["Nazwa odbiorcy: INSURER AGENT", "Tytuł: DX90680"] },
  { date: "2026-11-17", type: "Przelew podatkowy", amount: -1000, details: ["Nazwa odbiorcy: URZĄD SKARBOWY", "Symbol formularza: PIT-28"] },
  { date: "2026-11-22", type: "Przelew z rachunku", amount: -2500, details: ["Nazwa odbiorcy: SELLER", "Tytuł: ZADATEK ZA SAMOCHOD SK234VM"] },
  { date: "2026-11-22", type: "Przelew z rachunku", amount: -2500, details: ["Nazwa odbiorcy: SELLER", "Tytuł: ZADATEK ZA SAMOCHOD SK234VM"] },
  { date: "2026-11-24", type: "Przelew na konto", amount: 1223.85, details: ["Nazwa nadawcy: WARTA SA", "Tytuł: ODSZKODOWANIE NR REJ. WT86484"] },
  { date: "2026-11-30", type: "Opłata", amount: -17.9, details: ["OPŁATA ZA PROWADZENIE RACHUNKU"] },
  { date: "2026-11-30", type: "Blokada", amount: -89, details: ["Lokalizacja: Adres: SHOP Miasto: X"], pending: true },
]);

describe("parseCsvRows", () => {
  it("keeps commas and doubled quotes inside quoted fields", () => {
    expect(parseCsvRows('"a,b","say ""hi""",c\r\n"x"')).toEqual([["a,b", 'say "hi"', "c"], ["x"]]);
  });
});

describe("parsePkoStatement", () => {
  it("reads amounts, parties, titles and pending holds", () => {
    const lines = parsePkoStatement(csv);
    expect(lines).toHaveLength(10);
    const rent = lines.find((l) => l.amount === 550)!;
    expect(rent.party).toBe("FLAGMAN-Z SP. Z O.O.");
    expect(rent.title).toBe("Rozliczenie Serhii Hertsak");
    expect(lines.find((l) => l.amount === -300)!.party).toBe("CARREFOUR");
    expect(lines.filter((l) => l.pending)).toHaveLength(1);
  });

  it("rejects a file that is not a PKO statement", () => {
    expect(() => parsePkoStatement("a,b,c\n1,2,3")).toThrow();
  });

  it("finds opening and closing balance from the balance chain", () => {
    expect(statementBalances(parsePkoStatement(csv))).toEqual({ opening: 10000, closing: 4540.95 });
  });
});

describe("checkStatement", () => {
  const cars = ["SK234VM", "WT86484", "DX90680"];

  it("matches tracker records and flags what is missing on either side", () => {
    const records = trackerRecordsForPko(
      [
        payment({ id: "p-rent", amount: 550, date: "2026-11-01T12:00:00.000Z", driver: { id: "d1", fullName: "Serhii Hertsak" } }),
        payment({ id: "p-ghost", amount: 700, date: "2026-11-10T12:00:00.000Z" }),
        payment({ id: "p-cash", amount: 400, date: "2026-11-10T12:00:00.000Z", method: PaymentMethod.CASH, bank: PaymentBank.NONE }),
      ],
      [
        expense({ id: "e-ins", amount: 1215, date: "2026-11-05T12:00:00.000Z", cars: [{ id: "c1", plate: "DX90680" }] }),
        expense({ id: "e-pit", amount: 600, date: "2026-11-17T12:00:00.000Z", category: ExpenseCategory.TAX, method: null, bank: PaymentBank.NONE }),
        expense({ id: "e-car", amount: 5000, date: "2026-11-22T12:00:00.000Z", category: ExpenseCategory.CAR_PURCHASE }),
      ],
    );
    const check = checkStatement(parsePkoStatement(csv), records, cars)!;

    expect(check.matches.map((m) => [m.kind, m.records.map((r) => r.id).join("+")])).toEqual([
      ["exact", "p-rent"],
      ["exact", "e-ins"],
      ["partial", "e-pit"],
      ["combined", "e-car"],
    ]);
    expect(check.matches.find((m) => m.kind === "partial")!.remainder).toBe(-400);
    // The insurance payout came in but is not in the tracker.
    expect(check.flagged.map((f) => [f.line.amount, f.hint])).toEqual([[1223.85, "incoming"]]);
    // Recorded as PKO but never hit the bank; cash payments are ignored.
    expect(check.missingInBank.map((r) => r.id)).toEqual(["p-ghost"]);
    // Shop bill and bank fee stay personal; the pending hold is kept apart.
    expect(check.otherDebits.total).toBe(-317.9);
    expect(check.pending.total).toBe(-89);
    expect(check.topUps.total).toBe(300);

    // Fleet: 10000 + 550 + 700 (ghost) − 1215 − 600 − 5000 = 4435
    expect(check.expectedFleet).toBe(4435);
    expect(check.closing).toBe(4540.95);
    // 300 top-up − 317.90 personal − 400 PIT share + 1223.85 untracked payout − 700 ghost
    expect(check.difference).toBe(105.95);
  });

  it("pairs fleet lines recorded up to 10 days later, including cash withdrawn for a cash expense", () => {
    const late = statement(10000, [
      { date: "2026-11-22", type: "Przelew z rachunku", amount: -2500, details: ["Nazwa odbiorcy: SELLER", "Tytuł: ZADATEK ZA SAMOCHOD SK234VM"] },
      { date: "2026-11-22", type: "Przelew z rachunku", amount: -2500, details: ["Nazwa odbiorcy: SELLER", "Tytuł: ZADATEK ZA SAMOCHOD SK234VM"] },
      { date: "2026-11-22", type: "Wypłata z bankomatu", amount: -3000, details: ["Lokalizacja: Adres: BANKOMAT UL. DWORCOWA 2"] },
      { date: "2026-11-23", type: "Płatność kartą", amount: -3000, details: ["Lokalizacja: Adres: SHOP"] },
    ]);
    const records = trackerRecordsForPko(
      [],
      [
        expense({ id: "e-dep", amount: 5000, date: "2026-11-28T12:00:00.000Z", category: ExpenseCategory.CAR_PURCHASE, cars: [{ id: "c1", plate: "SK234VM" }] }),
        expense({ id: "e-atm", amount: 3000, date: "2026-11-28T12:00:00.000Z", category: ExpenseCategory.CAR_PURCHASE, method: PaymentMethod.CASH, bank: PaymentBank.NONE }),
      ],
    );
    const check = checkStatement(parsePkoStatement(late), records, cars)!;
    expect(check.matches.map((m) => [m.kind, m.records.map((r) => r.id).join("+"), m.lines.length])).toEqual([
      ["exact", "e-atm", 1],
      ["combined", "e-dep", 2],
    ]);
    // The shop bill of the same amount stays personal.
    expect(check.otherDebits.total).toBe(-3000);
    expect(check.flagged).toEqual([]);
  });

  it("falls back to the amount alone within 10 days for unsigned bank lines", () => {
    const unsigned = statement(10000, [
      { date: "2026-11-02", type: "Przelew na konto", amount: 1000, details: ["Nazwa nadawcy: JAN KOWALSKI"] },
      { date: "2026-11-25", type: "Płatność kartą", amount: -57.8, details: ["Lokalizacja: Adres: SHOP"] },
    ]);
    const records = trackerRecordsForPko(
      [payment({ id: "p-sale", amount: 1000, date: "2026-11-08T12:00:00.000Z", type: PaymentType.SALE })],
      [expense({ id: "e-far", amount: 57.8, date: "2026-11-10T12:00:00.000Z" })],
    );
    const check = checkStatement(parsePkoStatement(unsigned), records, cars)!;
    expect(check.matches.map((m) => [m.kind, m.records[0]!.id])).toEqual([["amount", "p-sale"]]);
    // 15 days apart is too far even for the same amount.
    expect(check.missingInBank.map((r) => r.id)).toEqual(["e-far"]);
    expect(check.flagged).toEqual([]);
  });
});
