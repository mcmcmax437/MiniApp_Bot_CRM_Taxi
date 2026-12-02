import { describe, expect, it } from "vitest";
import { ExpenseCategory } from "@taxi/shared";
import { expenseDisplaySubtitle } from "./financeLabels";

const t = (key: string) => key.replace("finance.", "");
const base = { category: ExpenseCategory.FUEL, cars: [{ plate: "SK234VM" }] };

describe("expenseDisplaySubtitle", () => {
  it("shows how the expense was paid, with the bank for transfers", () => {
    expect(expenseDisplaySubtitle({ ...base, method: "BANK", bank: "PKO" }, "28/11/26", t, "—")).toBe(
      "28/11/26 · SK234VM · BANK · bank_PKO",
    );
    expect(expenseDisplaySubtitle({ ...base, method: "CASH", bank: "NONE" }, "28/11/26", t, "—")).toBe(
      "28/11/26 · SK234VM · CASH",
    );
  });

  it("leaves the method out when unknown or paid by someone else", () => {
    expect(expenseDisplaySubtitle({ ...base, method: null }, "28/11/26", t, "—")).toBe("28/11/26 · SK234VM");
    expect(
      expenseDisplaySubtitle({ ...base, method: "BANK", bank: "PKO", paidByPartner: true }, "28/11/26", t, "—"),
    ).toBe("28/11/26 · SK234VM · paidByPartner");
  });
});
