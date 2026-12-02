import { describe, expect, it } from "vitest";
import { checkChat, extractAmounts, ownReactionEmojis, parseTelegramExport, type ChatRecord } from "./chatCheck";

const OWNER = "user1";
const PARTNER = "user2";

let nextId = 1;
function msg(date: string, text: string, reactedByOwner?: string, from = PARTNER) {
  return {
    id: nextId++,
    type: "message",
    date: `${date}T12:00:00`,
    from: from === OWNER ? "Owner" : "Partner",
    from_id: from,
    text,
    text_entities: [{ type: "plain", text }],
    ...(reactedByOwner
      ? { reactions: [{ type: "emoji", count: 1, emoji: reactedByOwner, recent: [{ from_id: from === OWNER ? PARTNER : OWNER }] }] }
      : {}),
  };
}

const exportJson = JSON.stringify({
  name: "Partner",
  type: "personal_chat",
  id: 2,
  messages: [
    msg("2026-11-01", "Буду о 18:01 на станції", "👌", OWNER),
    msg("2026-11-02", "Corolla OP 10 зл трекер", "👌"),
    msg("2026-11-03", "2150 стар", "❤"),
    msg("2026-11-07", "Бадання таксі 65зл", "👌"),
    msg("2026-11-08", "список работ:\n\nwt86484 рихтовка 200зл\npy5132 двірники 100 зл\npy7183 колодки 190 зл", "👌"),
    msg("2026-11-20", "17.11.2026 королла PY0187T\nзамена масла +фильтров-200+100\nпроверка свечей - 80", "👌"),
    msg("2026-11-22", "У мене 500 зл з кауціі, я знімаю за оренду 185 зл", "👌"),
    msg("2026-11-23", "5135 здали вчора ввечері", "👌"),
    msg("2026-11-28", "Отчёт с 23.11 по 27.11\nЗамена свечей- 270+120\nЗамена прокладки - 120+250\nВсего 760 (оплочено)\nОстаток 120 злотых", "👌"),
    msg("2026-11-30", "відправка посилки 16зл", "👌"),
    msg("2026-11-30", "просто фото", "👌"),
    msg("2026-11-30", "Перша заправка 31л за 182 зл"),
  ],
});

const plates = ["PY0187T", "WT86484", "PY5132", "PY7183", "PO5135X"];

describe("parseTelegramExport", () => {
  it("finds the owner and the reactions they put on the partner's messages", () => {
    const chat = parseTelegramExport(exportJson);
    expect(chat.ownerId).toBe(OWNER);
    expect(ownReactionEmojis(chat)).toEqual(["👌", "❤"]);
    // The owner's own message reacted by the partner is not the owner's reaction.
    expect(chat.messages[0]!.ownReactions).toEqual([]);
  });

  it("rejects files that are not a chat export", () => {
    expect(() => parseTelegramExport('{"foo":1}')).toThrow();
    expect(() => parseTelegramExport("not json")).toThrow();
  });
});

describe("extractAmounts", () => {
  it("skips dates, plates, deposits, leftovers and litres; sums + chains; reads the total line", () => {
    const total = (text: string) => extractAmounts(text, plates).total;
    expect(total("Corolla OP 10 зл трекер")).toBe(10);
    expect(total("17.11.2026 королла PY0187T\nзамена масла +фильтров-200+100\nпроверка свечей - 80")).toBe(380);
    expect(total("У мене 500 зл з кауціі, я знімаю за оренду 185 зл")).toBe(185);
    expect(total("5135 здали вчора ввечері")).toBeNull();
    expect(total("Замена свечей- 270+120\nВсего 760 (оплочено)\nОстаток 120 злотых")).toBe(760);
    expect(total("Перша заправка 31л за 182 зл")).toBe(182);
    expect(extractAmounts("список:\nwt86484 рихтовка 200зл\npy5132 двірники 100 зл", plates).items.map((i) => i.amount)).toEqual([200, 100]);
  });
});

describe("checkChat", () => {
  it("matches marked messages to records by text, total, items or chain parts", () => {
    const chat = parseTelegramExport(exportJson);
    const marked = chat.messages.filter((m) => m.fromId !== chat.ownerId && m.ownReactions.includes("👌"));
    const rec = (id: string, date: string, amount: number, note = "", kind: ChatRecord["kind"] = "expense"): ChatRecord => ({
      id,
      kind,
      date,
      amount,
      label: note,
      note,
      plates: [],
    });
    const records: ChatRecord[] = [
      rec("tracker", "2026-11-02", 10),
      // Two separate expenses for the 3-line list; the third (190) is missing.
      rec("rychtovka", "2026-11-09", 200),
      rec("wipers", "2026-11-10", 100),
      // Oil change recorded part by part: 200 and 100, plus 80.
      rec("oil", "2026-11-21", 200),
      rec("filter", "2026-11-21", 100),
      rec("plugs", "2026-11-21", 80),
      rec("rent", "2026-11-22", 185, "", "payment"),
      // Whole report pasted as the note, with a different total.
      rec("report", "2026-11-28", 1180, "Отчёт с 23.11 по 27.11 Замена свечей- 270+120"),
      // Too late (more than 3 weeks after the message).
      rec("late", "2026-12-25", 16),
    ];
    const rows = checkChat(marked, records, plates);
    const summary = rows.map((r) => [r.message.text.split("\n")[0]!.slice(0, 20), r.status, r.records.map((x) => x.id).join("+"), r.missing.map((i) => i.amount).join("+")]);
    expect(summary).toEqual([
      ["Corolla OP 10 зл тре", "recorded", "tracker", ""],
      ["Бадання таксі 65зл", "missing", "", "65"],
      ["список работ:", "partial", "rychtovka+wipers", "190"],
      ["17.11.2026 королла P", "recorded", "oil+filter+plugs", ""],
      ["У мене 500 зл з кауц", "recorded", "rent", ""],
      ["5135 здали вчора вве", "noAmount", "", ""],
      ["Отчёт с 23.11 по 27.", "recorded", "report", ""],
      ["відправка посилки 16", "missing", "", "16"],
      ["просто фото", "noAmount", "", ""],
    ]);
  });
});
