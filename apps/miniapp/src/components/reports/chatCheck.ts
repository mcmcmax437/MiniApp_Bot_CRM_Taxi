/**
 * Check a Telegram chat export (result.json from Telegram Desktop) against the
 * tracker: every message the owner marked with a reaction (e.g. 👌 = "recorded")
 * should have a matching expense or payment. Runs in the browser only.
 */
import type { Expense, Payment } from "../../types";

export type ChatMessage = {
  id: number;
  date: string;
  /** YYYY-MM-DD */
  day: string;
  fromId: string;
  from: string;
  text: string;
  /** Emojis the owner put on this message. */
  ownReactions: string[];
};

export type ParsedChat = {
  /** Telegram id of the person who exported the chat ("user123…"). */
  ownerId: string | null;
  messages: ChatMessage[];
};

export class ChatFormatError extends Error {}

type RawEntity = { text?: string };
type RawReaction = { type?: string; emoji?: string; recent?: Array<{ from_id?: string }> };
type RawMessage = {
  id?: number;
  type?: string;
  date?: string;
  from?: string;
  from_id?: string;
  text?: string | Array<string | RawEntity>;
  text_entities?: RawEntity[];
  reactions?: RawReaction[];
};

function messageText(m: RawMessage): string {
  if (Array.isArray(m.text_entities)) return m.text_entities.map((e) => e.text ?? "").join("");
  if (typeof m.text === "string") return m.text;
  if (Array.isArray(m.text)) return m.text.map((p) => (typeof p === "string" ? p : (p.text ?? ""))).join("");
  return "";
}

export function parseTelegramExport(json: string): ParsedChat {
  let data: { type?: string; id?: number; messages?: RawMessage[] };
  try {
    data = JSON.parse(json);
  } catch {
    throw new ChatFormatError("not json");
  }
  if (!data || !Array.isArray(data.messages)) throw new ChatFormatError("no messages");
  const raw = data.messages.filter((m) => m.type === "message" && m.date && m.from_id);

  // In a personal chat export the chat id is the other person; the owner is
  // the remaining author.
  const otherId = data.type === "personal_chat" && data.id != null ? `user${data.id}` : null;
  const ownerId = otherId ? (raw.find((m) => m.from_id !== otherId)?.from_id ?? null) : null;

  const messages = raw.map((m): ChatMessage => {
    const ownReactions: string[] = [];
    for (const r of m.reactions ?? []) {
      if (r.type !== "emoji" || !r.emoji) continue;
      const by = (r.recent ?? []).map((x) => x.from_id);
      // Without a known owner, any reaction from someone other than the author counts.
      const mine = ownerId ? by.includes(ownerId) : by.some((id) => id && id !== m.from_id);
      if (mine || (by.length === 0 && m.from_id !== ownerId)) ownReactions.push(r.emoji);
    }
    return {
      id: m.id ?? 0,
      date: m.date!,
      day: m.date!.slice(0, 10),
      fromId: m.from_id!,
      from: m.from ?? "",
      text: messageText(m).trim(),
      ownReactions,
    };
  });
  return { ownerId, messages };
}

/** Reaction emojis the owner used on other people's messages, most used first. */
export function ownReactionEmojis(chat: ParsedChat): string[] {
  const count = new Map<string, number>();
  for (const m of chat.messages) {
    if (m.fromId === chat.ownerId) continue;
    for (const e of m.ownReactions) count.set(e, (count.get(e) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e);
}

const compact = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9А-ЯЁІЇЄҐ]/g, "");

export type ChatItem = {
  text: string;
  /** Sum of the numbers in a "270+120" chain. */
  amount: number;
  parts: number[];
};

export type ChatAmounts = {
  items: ChatItem[];
  /** Explicit "Всего 1180" line, or the sum of the items. */
  total: number | null;
  plates: string[];
};

// No \b: in JS it only knows Latin letters.
const TOTAL_LINE = /^\s*(всего|итого|всього|разом|сума|total)(?![a-zа-яіїєґ])/iu;
/** Deposit and leftover amounts are not expenses or income. */
const SKIP_CLAUSE = /кауц|залог|депозит|остат|залиш/i;
const NUMBER_CHAIN =
  /(?<![\d.,])\d+(?:[.,]\d{1,2})?(?:\s*\+\s*\d+(?:[.,]\d{1,2})?)*(?![\d.,])(?!\s*(?:л(?![а-яіїєґ])|літр|км|%|шт|год|рок|р\.))/giu;

/** Amounts mentioned in a message, ignoring dates, times, phone numbers and car plates. */
export function extractAmounts(text: string, carPlates: string[]): ChatAmounts {
  const plates = carPlates.filter((p) => p && compact(text).includes(compact(p)));
  const plateDigits = new Set(
    carPlates.map((p) => p.replace(/\D/g, "")).filter((d) => d.length >= 3),
  );
  const items: ChatItem[] = [];
  let total: number | null = null;

  for (const line of text.split(/\r?\n/)) {
    let clean = line
      .replace(/\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\b/g, " ") // dates
      .replace(/\b\d{1,2}:\d{2}\b/g, " ") // times
      .replace(/\+?\d[\d\s-]{8,}\d/g, " ") // phone numbers
      .replace(/\b[A-Za-z]{2,3}\d{3,5}[A-Za-z]{0,2}\b/g, " "); // plates like PY0187T, wt86484
    for (const p of carPlates) if (p) clean = clean.replace(new RegExp(p.replace(/\s+/g, "\\s?"), "gi"), " ");
    const isTotal = TOTAL_LINE.test(clean);
    for (const clause of clean.split(/[,;]/)) {
      if (SKIP_CLAUSE.test(clause)) continue;
      for (const match of clause.matchAll(NUMBER_CHAIN)) {
        const parts = match[0].split("+").map((s) => Number(s.trim().replace(",", ".")));
        if (parts.some((n) => !Number.isFinite(n) || n <= 0)) continue;
        // A bare number equal to a car plate's digits ("5135 здали") is the car.
        if (parts.length === 1 && plateDigits.has(match[0].trim())) continue;
        const amount = Math.round(parts.reduce((s, n) => s + n, 0) * 100) / 100;
        if (isTotal) total ??= amount;
        else items.push({ text: clause.trim(), amount, parts });
      }
    }
  }
  if (total == null && items.length > 0) {
    total = Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100;
  }
  return { items, total, plates };
}

export type ChatRecord = {
  id: string;
  kind: "payment" | "expense";
  date: string;
  amount: number;
  label: string;
  note: string;
  plates: string[];
};

export function chatRecords(payments: Payment[], expenses: Expense[]): ChatRecord[] {
  const out: ChatRecord[] = [];
  for (const p of payments) {
    const plate = p.car?.plate ?? "";
    out.push({
      id: `p:${p.id}`,
      kind: "payment",
      date: p.date.slice(0, 10),
      amount: p.amount,
      label: [p.driver?.fullName, plate, p.note].filter(Boolean).join(" · "),
      note: p.note ?? "",
      plates: plate ? [plate] : [],
    });
  }
  for (const e of expenses) {
    const plates = (e.cars?.length ? e.cars : e.car ? [e.car] : []).map((c) => c.plate);
    out.push({
      id: `e:${e.id}`,
      kind: "expense",
      date: e.date.slice(0, 10),
      amount: e.amount,
      label: [e.note || e.tag, plates.join(", ")].filter(Boolean).join(" · "),
      note: e.note ?? "",
      plates,
    });
  }
  return out;
}

export type ChatStatus = "recorded" | "partial" | "missing" | "noAmount";

export type ChatCheckRow = {
  message: ChatMessage;
  amounts: ChatAmounts;
  status: ChatStatus;
  records: ChatRecord[];
  /** Items with no matching record (for partial / missing). */
  missing: ChatItem[];
};

/** Records are usually entered on the day or a little later. */
const DAYS_BEFORE = 5;
const DAYS_AFTER = 21;

function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
}

const cents = (n: number) => Math.round(n * 100);

/** The record's note is (a large part of) the message text, pasted as is. */
function sameText(message: string, note: string): boolean {
  const a = compact(message);
  const b = compact(note);
  if (a.length < 12 || b.length < 12) return false;
  const n = Math.min(24, a.length, b.length);
  return b.includes(a.slice(0, n)) || a.includes(b.slice(0, n));
}

export function checkChat(
  messages: ChatMessage[],
  records: ChatRecord[],
  carPlates: string[],
): ChatCheckRow[] {
  const used = new Set<string>();
  const rows: ChatCheckRow[] = [];
  const sorted = [...messages].sort((a, b) => a.date.localeCompare(b.date));

  for (const message of sorted) {
    const amounts = extractAmounts(message.text, carPlates);
    const day = dayNumber(message.day);
    const near = records.filter((r) => {
      if (used.has(r.id)) return false;
      const d = dayNumber(r.date) - day;
      return d >= -DAYS_BEFORE && d <= DAYS_AFTER;
    });
    const rank = (r: ChatRecord) =>
      (r.plates.some((p) => amounts.plates.includes(p)) ? 100 : 0) - Math.abs(dayNumber(r.date) - day);
    const best = (pick: (r: ChatRecord) => boolean) =>
      near.filter((r) => !used.has(r.id) && pick(r)).sort((a, b) => rank(b) - rank(a))[0];
    const take = (r: ChatRecord) => {
      used.add(r.id);
      return r;
    };

    // 1. The message pasted as the record's note.
    const byText = best((r) => sameText(message.text, r.note));
    if (byText) {
      rows.push({ message, amounts, status: "recorded", records: [take(byText)], missing: [] });
      continue;
    }
    if (amounts.total == null) {
      rows.push({ message, amounts, status: "noAmount", records: [], missing: [] });
      continue;
    }
    // 2. One record for the whole message.
    const byTotal = best((r) => cents(r.amount) === cents(amounts.total!));
    if (byTotal) {
      rows.push({ message, amounts, status: "recorded", records: [take(byTotal)], missing: [] });
      continue;
    }
    // 3. One record per item; a "270+120" chain may also be recorded part by part.
    const found: ChatRecord[] = [];
    const missing: ChatItem[] = [];
    for (const item of amounts.items) {
      const whole = best((r) => cents(r.amount) === cents(item.amount));
      if (whole) {
        found.push(take(whole));
        continue;
      }
      if (item.parts.length > 1) {
        const parts = item.parts.map((n) => best((r) => cents(r.amount) === cents(n) && !found.includes(r)));
        if (parts.every(Boolean) && new Set(parts.map((r) => r!.id)).size === parts.length) {
          parts.forEach((r) => found.push(take(r!)));
          continue;
        }
      }
      missing.push(item);
    }
    rows.push({
      message,
      amounts,
      status: missing.length === 0 ? "recorded" : found.length > 0 ? "partial" : "missing",
      records: found,
      missing,
    });
  }
  return rows;
}
