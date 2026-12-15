import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCars, useExpenses, usePayments } from "../../hooks";
import { formatDate } from "../../dates";
import { Icon } from "../crm";
import { formatMoney } from "../ui";
import {
  chatRecords,
  checkChat,
  ownReactionEmojis,
  parseTelegramExport,
  type ChatCheckRow,
  type ChatRecord,
  type ParsedChat,
} from "./chatCheck";
import { Group, total } from "./PkoStatementCard";
import { CollapsibleReportBlock, ReportBlockHead } from "./ReportSections";

const HIDDEN_KEY = "reports-chat-check-hidden";

function loadHidden(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function saveHidden(ids: Set<string>) {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify([...ids]));
  } catch {
    // Per-device convenience only.
  }
}

function RecordLine(props: { record: ChatRecord }) {
  const { t } = useTranslation();
  const { record } = props;
  return (
    <div className="crm-chat-check__record">
      <span className="crm-chat-check__record-kind">
        {record.kind === "payment" ? t("reports.pkoRecordPayment") : t("reports.pkoRecordExpense")}
      </span>
      <span className="crm-chat-check__record-label">
        {formatDate(record.date)}
        {record.label ? ` · ${record.label}` : ""}
      </span>
      <span className="crm-chat-check__record-amount">{formatMoney(record.amount)}</span>
    </div>
  );
}

function MessageRow(props: { row: ChatCheckRow; onHide?: () => void; onUnhide?: () => void }) {
  const { t } = useTranslation();
  const { row } = props;
  return (
    <li className="crm-pko-check__row">
      <div className="crm-pko-check__row-main">
        <span className="crm-pko-check__row-party">
          {formatDate(row.message.day)} · {row.message.from}
        </span>
        {row.amounts.total != null ? (
          <span className="crm-pko-check__amount">{formatMoney(row.amounts.total)}</span>
        ) : null}
      </div>
      <div className="crm-chat-check__text">{row.message.text || t("reports.chatNoText")}</div>
      {row.missing.length > 0 ? (
        <div className="crm-pko-check__row-extra">
          {t("reports.chatNotFound", {
            items: row.missing.map((i) => formatMoney(i.amount)).join(", "),
          })}
        </div>
      ) : null}
      {row.records.map((r) => (
        <RecordLine key={r.id} record={r} />
      ))}
      {props.onHide || props.onUnhide ? (
        <button
          type="button"
          className="crm-chat-check__hide"
          onClick={props.onHide ?? props.onUnhide}
        >
          {props.onHide ? t("reports.chatHide") : t("reports.chatUnhide")}
        </button>
      ) : null}
    </li>
  );
}

/**
 * Upload a Telegram chat export (result.json) and check that every message
 * the owner marked with a reaction has a matching expense or payment. The file
 * is read in the browser only.
 */
export function ChatCheckCard() {
  const { t } = useTranslation();
  const payments = usePayments();
  const expenses = useExpenses();
  const cars = useCars();
  const inputRef = useRef<HTMLInputElement>(null);
  const [chat, setChat] = useState<ParsedChat | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [emoji, setEmoji] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(loadHidden);

  const loading = payments.isLoading || expenses.isLoading || cars.isLoading;
  const emojis = useMemo(() => (chat ? ownReactionEmojis(chat) : []), [chat]);
  const activeEmoji = emoji && emojis.includes(emoji) ? emoji : (emojis.includes("👌") ? "👌" : emojis[0]) ?? null;

  const rows = useMemo(() => {
    if (!chat || !activeEmoji) return null;
    const marked = chat.messages.filter((m) => m.fromId !== chat.ownerId && m.ownReactions.includes(activeEmoji));
    const records = chatRecords(payments.data ?? [], expenses.data ?? []);
    const plates = (cars.data ?? []).map((c) => c.plate);
    return checkChat(marked, records, plates);
  }, [chat, activeEmoji, payments.data, expenses.data, cars.data]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const parsed = parseTelegramExport(await file.text());
      if (parsed.messages.length === 0) throw new Error("empty");
      setChat(parsed);
      setFileName(file.name);
      setEmoji(null);
    } catch {
      setChat(null);
      setError(t("reports.chatBadFile"));
    }
  }

  // Message ids repeat across chats; the date makes the key unique enough.
  const keyOf = (row: ChatCheckRow) => `${row.message.date}#${row.message.id}`;
  function toggleHidden(row: ChatCheckRow) {
    const next = new Set(hidden);
    if (next.has(keyOf(row))) next.delete(keyOf(row));
    else next.add(keyOf(row));
    setHidden(next);
    saveHidden(next);
  }

  const visible = rows?.filter((r) => !hidden.has(keyOf(r))) ?? [];
  const problems = visible.filter((r) => r.status === "missing" || r.status === "partial");
  const recorded = visible.filter((r) => r.status === "recorded");
  const noAmount = visible.filter((r) => r.status === "noAmount");
  const hiddenRows = rows?.filter((r) => hidden.has(keyOf(r))) ?? [];
  const days = chat?.messages.map((m) => m.day).sort() ?? [];

  return (
    <CollapsibleReportBlock
      storageKey="reports-chat-check"
      className="crm-pko-check"
      head={
        <ReportBlockHead
          avatarClassName="crm-report-section__avatar--chat"
          icon={<Icon name="clipboard" size={28} color="currentColor" />}
          title={t("reports.chatTitle")}
          subtitle={t("reports.chatSubtitle")}
        />
      }
    >
      <div className="crm-pko-check__body">
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className={chat ? "crm-btn-outline" : "crm-btn-primary"}
          onClick={() => inputRef.current?.click()}
          disabled={loading}
        >
          {chat ? t("reports.chatReplaceFile") : t("reports.chatUpload")}
        </button>
        <p className="crm-form-hint">{fileName ? fileName : t("reports.chatUploadHint")}</p>
        {error ? <p className="crm-pko-check__error">{error}</p> : null}
        {chat && emojis.length === 0 ? <p className="crm-pko-check__error">{t("reports.chatNoReactions")}</p> : null}

        {rows && activeEmoji ? (
          <>
            <div className="crm-pko-check__period">
              {formatDate(days[0]!)} – {formatDate(days[days.length - 1]!)}
            </div>
            {emojis.length > 1 ? (
              <div className="crm-chat-check__emojis">
                <span className="crm-form-hint">{t("reports.chatReaction")}</span>
                {emojis.map((e) => (
                  <button
                    key={e}
                    type="button"
                    className={`crm-tag-chip${e === activeEmoji ? " crm-tag-chip--active" : ""}`}
                    onClick={() => setEmoji(e)}
                  >
                    {e}
                  </button>
                ))}
              </div>
            ) : null}

            <div className={`crm-pko-check__verdict crm-pko-check__verdict--${problems.length > 0 ? "short" : "ok"}`}>
              <div className="crm-pko-check__verdict-title">
                {problems.length > 0
                  ? t("reports.chatProblems", { count: problems.length })
                  : t("reports.chatAllRecorded", { count: recorded.length })}
              </div>
              <div className="crm-pko-check__verdict-sub">
                {t("reports.chatMarked", { count: visible.length, emoji: activeEmoji })}
              </div>
            </div>

            <Group
              title={t("reports.chatMissingTitle")}
              hint={t("reports.chatMissingHint")}
              tone="warn"
              status="bad"
              count={problems.length}
              sumText={formatMoney(total(problems.flatMap((r) => r.missing.map((i) => i.amount))))}
              defaultOpen
            >
              {problems.map((r) => (
                <MessageRow key={keyOf(r)} row={r} onHide={() => toggleHidden(r)} />
              ))}
            </Group>

            <Group
              title={t("reports.chatRecordedTitle")}
              status="ok"
              count={recorded.length}
              sumText={formatMoney(total(recorded.flatMap((r) => r.records.map((x) => x.amount))))}
              defaultOpen={problems.length === 0}
            >
              {recorded.map((r) => (
                <MessageRow key={keyOf(r)} row={r} />
              ))}
            </Group>

            <Group title={t("reports.chatNoAmountTitle")} hint={t("reports.chatNoAmountHint")} count={noAmount.length}>
              {noAmount.map((r) => (
                <MessageRow key={keyOf(r)} row={r} onHide={() => toggleHidden(r)} />
              ))}
            </Group>

            <Group title={t("reports.chatHiddenTitle")} count={hiddenRows.length}>
              {hiddenRows.map((r) => (
                <MessageRow key={keyOf(r)} row={r} onUnhide={() => toggleHidden(r)} />
              ))}
            </Group>
          </>
        ) : null}
      </div>
    </CollapsibleReportBlock>
  );
}
