/**
 * PKO BP account statement check.
 *
 * The owner's PKO account mixes fleet money with personal spending that they
 * cover right away from their own USD account ("WYMIANA W KANTORZE"). This
 * module reads the CSV statement exported from iPKO, matches every bank line
 * against the payments and expenses recorded in the tracker, and works out:
 *
 * - how much fleet money should be on the account (opening balance + fleet
 *   income − fleet expenses),
 * - how much actually is (closing balance from the statement),
 * - and which lines do not line up, so the owner can find a mistake.
 *
 * Nothing here writes to the tracker; it only reports.
 */
import { ExpenseCategory, PaymentBank, PaymentMethod, PaymentType } from "@taxi/shared";
import type { Expense, Payment } from "../../types";

// ---------------------------------------------------------------------------
// CSV reading
// ---------------------------------------------------------------------------

export type BankLine = {
  id: string;
  /** Booking date ("Data operacji"); null while the card hold is pending. */
  bookedDate: string | null;
  /** Day the money actually moved: card execution date, else value/booking date. */
  date: string;
  type: string;
  /** Signed amount: + money in, − money out. */
  amount: number;
  balanceAfter: number | null;
  pending: boolean;
  /** Counterparty or merchant name. */
  party: string;
  title: string;
  /** Every descriptive field joined, for keyword search. */
  text: string;
};

/** Split one CSV document into rows of fields (RFC 4180 quoting). */
export function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const text = input.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

/** iPKO exports in Windows-1250; fall back to it when the bytes are not UTF-8. */
export function decodeStatementBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1250").decode(bytes);
  }
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function fieldValue(fields: string[], keys: RegExp): string {
  for (const f of fields) {
    const m = f.match(keys);
    if (m) return f.slice(m[0].length).trim();
  }
  return "";
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export class StatementFormatError extends Error {}

/** Parse the PKO "Zestawienie operacji" CSV into bank lines. */
export function parsePkoStatement(csv: string): BankLine[] {
  const rows = parseCsvRows(csv);
  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  if (!header[0]?.startsWith("data operacji") || !header.some((h) => h === "kwota")) {
    throw new StatementFormatError("not_pko_statement");
  }
  const lines: BankLine[] = [];
  rows.slice(1).forEach((r, index) => {
    const amount = parseAmount(r[3] ?? "");
    if (amount == null) return;
    const bookedDate = YMD.test((r[0] ?? "").trim()) ? r[0]!.trim() : null;
    const valueDate = (r[1] ?? "").trim();
    const details = r.slice(6).map((f) => f.trim()).filter(Boolean);
    const executed = fieldValue(details, /^Data wykonania operacji:/i);
    const date = YMD.test(executed) ? executed : YMD.test(valueDate) ? valueDate : (bookedDate ?? "");
    if (!YMD.test(date)) return;
    const merchant = fieldValue(details, /^Lokalizacja:\s*Adres:/i).replace(/\s+Miasto:.*$/i, "");
    const party = fieldValue(details, /^Nazwa (nadawcy|odbiorcy):/i) || merchant;
    const title = fieldValue(details, /^Tytu\S*:/i);
    const balance = parseAmount(r[5] ?? "");
    lines.push({
      id: `l${index}`,
      bookedDate,
      date,
      type: (r[2] ?? "").trim(),
      amount,
      balanceAfter: bookedDate ? balance : null,
      pending: !bookedDate,
      party: party.trim(),
      title: title.trim(),
      text: [r[2] ?? "", ...details].join(" "),
    });
  });
  return lines;
}

const cents = (n: number) => Math.round(n * 100);

/**
 * Opening and closing balance of the booked lines. Lines are not in booking
 * order in the export, so walk the "balance after" chain: the opening is the
 * one "balance before" no line ends on, the closing the one no line starts from.
 */
export function statementBalances(lines: BankLine[]): { opening: number; closing: number } | null {
  const booked = lines.filter((l) => !l.pending && l.balanceAfter != null);
  if (booked.length === 0) return null;
  const count = (list: number[]) => {
    const map = new Map<number, number>();
    for (const v of list) map.set(v, (map.get(v) ?? 0) + 1);
    return map;
  };
  const before = count(booked.map((l) => cents(l.balanceAfter!) - cents(l.amount)));
  const after = count(booked.map((l) => cents(l.balanceAfter!)));
  const diff = (a: Map<number, number>, b: Map<number, number>) => {
    const out: number[] = [];
    for (const [v, n] of a) for (let i = 0; i < n - (b.get(v) ?? 0); i++) out.push(v);
    return out;
  };
  const openings = diff(before, after);
  const closings = diff(after, before);
  const total = booked.reduce((s, l) => s + cents(l.amount), 0);
  if (openings.length === 1) {
    return { opening: openings[0]! / 100, closing: (openings[0]! + total) / 100 };
  }
  if (closings.length === 1) {
    return { opening: (closings[0]! - total) / 100, closing: closings[0]! / 100 };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export type TrackerRecord = {
  id: string;
  kind: "payment" | "expense";
  date: string;
  /** Signed: + money in, − money out. */
  amount: number;
  /** Recorded explicitly as a PKO bank operation. */
  explicitPko: boolean;
  label: string;
  plates: string[];
  names: string[];
  category?: ExpenseCategory;
  /** Expense recorded as cash: can only be paid by an ATM withdrawal from the account. */
  cash: boolean;
};

/** Payments and expenses that could have gone through the PKO account. */
export function trackerRecordsForPko(payments: Payment[], expenses: Expense[]): TrackerRecord[] {
  const out: TrackerRecord[] = [];
  for (const p of payments) {
    if (p.receivedByPartner || p.type === PaymentType.DISCOUNT) continue;
    if (p.method !== PaymentMethod.BANK) continue;
    const bank = p.bank ?? PaymentBank.NONE;
    if (bank !== PaymentBank.PKO && bank !== PaymentBank.NONE) continue;
    const plate = p.car?.plate ?? "";
    out.push({
      id: p.id,
      kind: "payment",
      date: p.date.slice(0, 10),
      amount: p.type === PaymentType.REFUND ? -p.amount : p.amount,
      explicitPko: bank === PaymentBank.PKO,
      label: [p.driver?.fullName, plate, p.note].filter(Boolean).join(" · "),
      plates: plate ? [plate] : [],
      names: p.driver?.fullName ? [p.driver.fullName] : [],
      cash: false,
    });
  }
  for (const e of expenses) {
    if (e.paidByPartner || e.paidByFather) continue;
    const bank = e.bank ?? PaymentBank.NONE;
    if (e.method === PaymentMethod.BANK && bank !== PaymentBank.PKO && bank !== PaymentBank.NONE) continue;
    const plates = (e.cars?.length ? e.cars : e.car ? [e.car] : []).map((c) => c.plate);
    out.push({
      id: e.id,
      kind: "expense",
      date: e.date.slice(0, 10),
      amount: -e.amount,
      explicitPko: e.method === PaymentMethod.BANK && bank === PaymentBank.PKO,
      label: [plates.join(", "), e.note, e.tag].filter(Boolean).join(" · "),
      plates,
      names: [],
      category: e.category,
      cash: e.method === PaymentMethod.CASH,
    });
  }
  return out;
}

function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
}

const daysApart = (a: string, b: string) => Math.abs(dayNumber(a) - dayNumber(b));

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/gi, "l")
    .toUpperCase();
}

const compact = (text: string) => normalize(text).replace(/[^A-Z0-9]/g, "");

/** Driver name or car plate from the record appears in the bank line. */
function textScore(line: BankLine, record: TrackerRecord): number {
  const hay = normalize(line.text);
  const hayCompact = compact(line.text);
  let score = 0;
  for (const plate of record.plates) if (plate && hayCompact.includes(compact(plate))) score += 2;
  for (const name of record.names) {
    const parts = normalize(name).split(/\s+/).filter((p) => p.length >= 3);
    if (parts.length && parts.every((p) => hay.includes(p))) score += 2;
    else if (parts.some((p) => hay.includes(p))) score += 1;
  }
  return score;
}

/** Statement line is the owner topping the account up from their own USD account. */
export function isPersonalTopUp(line: BankLine): boolean {
  return line.amount > 0 && /^WYMIANA W KANTORZE/i.test(normalize(line.type));
}

const MATCH_WINDOW_DAYS = 3;
/** Wider window for lines that clearly belong to the fleet (plate, ATM, tax…),
 *  e.g. cash withdrawn a week before the car purchase was recorded. */
const WIDE_WINDOW_DAYS = 10;

/** amount: same sum and close date, but nothing in the bank text confirms it. */
export type MatchKind = "exact" | "combined" | "partial" | "amount";

export type StatementMatch = {
  kind: MatchKind;
  lines: BankLine[];
  records: TrackerRecord[];
  /** Bank total − tracker total; non-zero only for partial matches (personal part). */
  remainder: number;
};

export type LineHint = "incoming" | "plate" | "tax" | "insurance" | "car" | "cash" | "transfer";

export type FlaggedLine = { line: BankLine; hint: LineHint; plate?: string };

export type StatementCheck = {
  from: string;
  to: string;
  opening: number;
  closing: number;
  /** Fleet money that should be on the account at the end. */
  expectedFleet: number;
  /** closing − expectedFleet. ≥ 0: covered (the surplus becomes fleet money). */
  difference: number;
  fleetIncome: number;
  fleetExpenses: number;
  topUps: { lines: BankLine[]; total: number };
  matches: StatementMatch[];
  /** Bank lines with no tracker record that look like fleet money. */
  flagged: FlaggedLine[];
  /** Other unmatched debits — most likely personal spending. */
  otherDebits: { lines: BankLine[]; total: number };
  /** Recorded in the tracker as PKO, but no statement line. */
  missingInBank: TrackerRecord[];
  /** Card holds not booked yet; not in the closing balance. */
  pending: { lines: BankLine[]; total: number };
};

const sum = (values: number[]) => Math.round(values.reduce((s, v) => s + v, 0) * 100) / 100;

function subsetsUpTo<T>(items: T[], maxSize: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, acc: T[]) => {
    if (acc.length >= 2) out.push(acc);
    if (acc.length === maxSize) return;
    for (let i = start; i < items.length; i++) walk(i + 1, [...acc, items[i]!]);
  };
  walk(0, []);
  return out;
}

function hintFor(line: BankLine, plates: string[]): FlaggedLine | null {
  const hay = normalize(line.text);
  const hayCompact = compact(line.text);
  const plate = plates.find((p) => p && hayCompact.includes(compact(p)));
  if (line.amount > 0) return { line, hint: "incoming" };
  if (plate) return { line, hint: "plate", plate };
  if (/\bZUS\b|URZAD SKARBOWY|PRZELEW PODATKOWY|KSIEGOW/.test(hay)) return { line, hint: "tax" };
  if (/UBEZPIECZ|POLISA|ODSZKOD|OC\/AC/.test(hay)) return { line, hint: "insurance" };
  if (/SAMOCHOD|SPRZEDAZ|ZADATEK|ORLEN|WARSZTAT|SERWIS|OPON/.test(hay)) return { line, hint: "car" };
  if (/BANKOMAT|WYPLATA W BANKOMACIE/.test(hay)) return { line, hint: "cash" };
  if (/^PRZELEW/.test(normalize(line.type)) && Math.abs(line.amount) >= 100) return { line, hint: "transfer" };
  return null;
}

/**
 * Bank fee is covered personally, so it never needs a tracker record; keep it
 * with the other personal debits rather than flagging it.
 */
function isPersonalByRule(line: BankLine): boolean {
  return /OPLATA ZA PROWADZENIE RACHUNKU/.test(normalize(line.text));
}

export function checkStatement(
  lines: BankLine[],
  records: TrackerRecord[],
  carPlates: string[],
): StatementCheck | null {
  const balances = statementBalances(lines);
  if (!balances) return null;
  const dates = lines.filter((l) => !l.pending).map((l) => l.date).sort();
  const from = dates[0]!;
  const to = dates[dates.length - 1]!;

  const inWindow = (r: TrackerRecord) =>
    dayNumber(r.date) >= dayNumber(from) - WIDE_WINDOW_DAYS &&
    dayNumber(r.date) <= dayNumber(to) + WIDE_WINDOW_DAYS;
  const candidates = records.filter(inWindow);

  const topUpLines = lines.filter((l) => !l.pending && isPersonalTopUp(l));
  const openLines = new Set(lines.filter((l) => !isPersonalTopUp(l)).map((l) => l.id));
  const openRecords = new Set(candidates.map((r) => r.id));
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const recordById = new Map(candidates.map((r) => [r.id, r]));
  const matches: StatementMatch[] = [];

  const sameSign = (a: number, b: number) => Math.sign(a) === Math.sign(b);
  const isCashLine = (l: BankLine) => hintFor(l, [])?.hint === "cash";
  /** A cash expense can only pair with an ATM withdrawal. */
  const compatible = (l: BankLine, r: TrackerRecord) => !r.cash || isCashLine(l);
  type Rule = { days: number; ok: (l: BankLine, r: TrackerRecord) => boolean };
  const tight: Rule = { days: MATCH_WINDOW_DAYS, ok: compatible };
  const wide: Rule = {
    days: WIDE_WINDOW_DAYS,
    ok: (l, r) => {
      if (!compatible(l, r)) return false;
      if (textScore(l, r) >= 2) return true;
      const hint = hintFor(l, carPlates)?.hint;
      return hint === "plate" || hint === "car" || hint === "cash" || hint === "tax" || hint === "insurance";
    },
  };
  const fits = (rule: Rule, l: BankLine, r: TrackerRecord) =>
    daysApart(l.date, r.date) <= rule.days && rule.ok(l, r);

  // 1. One line ↔ one record with the same amount; closest date and best name match first.
  const exactPass = (rule: Rule, kind: MatchKind = "exact") => {
    const pairs: { l: BankLine; r: TrackerRecord; score: number }[] = [];
    for (const id of openLines) {
      const l = lineById.get(id)!;
      for (const rid of openRecords) {
        const r = recordById.get(rid)!;
        if (cents(l.amount) !== cents(r.amount) || !fits(rule, l, r)) continue;
        const score = textScore(l, r) * 10 - daysApart(l.date, r.date) + (r.explicitPko ? 1 : 0);
        pairs.push({ l, r, score });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    for (const { l, r } of pairs) {
      if (!openLines.has(l.id) || !openRecords.has(r.id)) continue;
      openLines.delete(l.id);
      openRecords.delete(r.id);
      matches.push({ kind, lines: [l], records: [r], remainder: 0 });
    }
  };

  // 2. Several records paid in one transfer, or one record paid in several (2–3).
  const combine = (manyRecords: boolean, rule: Rule) => {
    const singles = manyRecords
      ? [...openLines].map((id) => lineById.get(id)!).filter((l) => !l.pending)
      : [...openRecords].map((id) => recordById.get(id)!);
    for (const single of singles) {
      if (manyRecords ? !openLines.has(single.id) : !openRecords.has(single.id)) continue;
      const pool = manyRecords
        ? [...openRecords]
            .map((id) => recordById.get(id)!)
            .filter((r) => sameSign(r.amount, single.amount) && fits(rule, single as BankLine, r))
        : [...openLines]
            .map((id) => lineById.get(id)!)
            .filter(
              (l) => !l.pending && sameSign(l.amount, single.amount) && fits(rule, l, single as TrackerRecord),
            );
      if (pool.length < 2 || pool.length > 14) continue;
      const hit = subsetsUpTo<{ id: string; amount: number }>(pool, 3).find(
        (set) => cents(sum(set.map((x) => x.amount))) === cents(single.amount),
      );
      if (!hit) continue;
      if (manyRecords) {
        openLines.delete(single.id);
        hit.forEach((r) => openRecords.delete(r.id));
        matches.push({ kind: "combined", lines: [single as BankLine], records: hit as TrackerRecord[], remainder: 0 });
      } else {
        openRecords.delete(single.id);
        hit.forEach((l) => openLines.delete(l.id));
        matches.push({ kind: "combined", lines: hit as BankLine[], records: [single as TrackerRecord], remainder: 0 });
      }
    }
  };
  exactPass(tight);
  combine(true, tight);
  combine(false, tight);

  // 3. A bank line larger than the record it pays (e.g. PIT 1000 of which 600 is
  //    the fleet's share, the rest covered personally). Only for taxes or when
  //    the line names the record's car, so random shop bills never pair up.
  for (const rid of [...openRecords]) {
    const r = recordById.get(rid)!;
    const options = [...openLines]
      .map((id) => lineById.get(id)!)
      .filter(
        (l) =>
          !l.pending &&
          sameSign(l.amount, r.amount) &&
          Math.abs(l.amount) > Math.abs(r.amount) &&
          !r.cash &&
          daysApart(l.date, r.date) <= MATCH_WINDOW_DAYS &&
          (r.category === ExpenseCategory.TAX
            ? hintFor(l, [])?.hint === "tax"
            : textScore(l, r) >= 2),
      )
      .sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
    const l = options[0];
    if (!l) continue;
    openLines.delete(l.id);
    openRecords.delete(r.id);
    matches.push({ kind: "partial", lines: [l], records: [r], remainder: sum([l.amount, -r.amount]) });
  }

  // 4. Same as 1–2 with a wider date window, only for lines that clearly
  //    belong to the fleet.
  exactPass(wide);
  combine(true, wide);
  combine(false, wide);

  // 5. Last resort: the same amount within the wide window, even when the bank
  //    line has no title or plate (e.g. an unsigned transfer). Shown separately
  //    so the owner can confirm it.
  exactPass({ days: WIDE_WINDOW_DAYS, ok: compatible }, "amount");

  // Fleet totals: matched records on booked lines plus explicit-PKO records the
  // bank never saw (they were supposed to be there).
  const bookedMatches = matches.filter((m) => m.lines.every((l) => !l.pending));
  const inRange = (r: TrackerRecord) => r.date >= from && r.date <= to;
  const missingInBank = [...openRecords]
    .map((id) => recordById.get(id)!)
    .filter((r) => r.explicitPko && inRange(r))
    .sort((a, b) => a.date.localeCompare(b.date));
  const fleetRecords = [...bookedMatches.flatMap((m) => m.records), ...missingInBank];
  const fleetIncome = sum(fleetRecords.filter((r) => r.amount > 0).map((r) => r.amount));
  const fleetExpenses = sum(fleetRecords.filter((r) => r.amount < 0).map((r) => -r.amount));
  const expectedFleet = sum([balances.opening, fleetIncome, -fleetExpenses]);

  const unmatchedBooked = [...openLines].map((id) => lineById.get(id)!).filter((l) => !l.pending);
  const flagged: FlaggedLine[] = [];
  const otherDebits: BankLine[] = [];
  for (const l of unmatchedBooked) {
    const hint = isPersonalByRule(l) ? null : hintFor(l, carPlates);
    if (hint) flagged.push(hint);
    else otherDebits.push(l);
  }
  const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
  flagged.sort((a, b) => byDate(a.line, b.line));
  otherDebits.sort(byDate);
  matches.sort((a, b) => byDate(a.lines[0]!, b.lines[0]!));
  const pendingLines = lines.filter((l) => l.pending).sort(byDate);

  return {
    from,
    to,
    opening: balances.opening,
    closing: balances.closing,
    expectedFleet,
    difference: sum([balances.closing, -expectedFleet]),
    fleetIncome,
    fleetExpenses,
    topUps: { lines: topUpLines.sort(byDate), total: sum(topUpLines.map((l) => l.amount)) },
    matches,
    flagged,
    otherDebits: { lines: otherDebits, total: sum(otherDebits.map((l) => l.amount)) },
    missingInBank,
    pending: { lines: pendingLines, total: sum(pendingLines.map((l) => l.amount)) },
  };
}
