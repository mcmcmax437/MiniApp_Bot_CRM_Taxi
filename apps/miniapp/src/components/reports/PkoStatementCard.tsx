import { useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useCars, useExpenses, usePayments } from "../../hooks";
import { formatDate } from "../../dates";
import { Icon } from "../crm";
import { formatMoney } from "../ui";
import {
  checkStatement,
  decodeStatementBytes,
  parsePkoStatement,
  trackerRecordsForPko,
  type BankLine,
  type FlaggedLine,
  type StatementMatch,
  type TrackerRecord,
} from "./pkoStatement";
import { CollapsibleReportBlock, ReportBlockHead } from "./ReportSections";

export function signed(amount: number): string {
  return `${amount > 0 ? "+" : amount < 0 ? "−" : ""}${formatMoney(Math.abs(amount))}`;
}

function BankRow(props: { line: BankLine; extra?: ReactNode }) {
  const { line } = props;
  return (
    <li className="crm-pko-check__row">
      <div className="crm-pko-check__row-main">
        <span className="crm-pko-check__row-party">{line.party || line.type}</span>
        <span className={`crm-pko-check__amount${line.amount > 0 ? " crm-pko-check__amount--in" : ""}`}>
          {signed(line.amount)}
        </span>
      </div>
      <div className="crm-pko-check__row-sub">
        {formatDate(line.date)}
        {line.title ? ` · ${line.title}` : ""}
      </div>
      {props.extra ? <div className="crm-pko-check__row-extra">{props.extra}</div> : null}
    </li>
  );
}

function RecordRow(props: { record: TrackerRecord }) {
  const { t } = useTranslation();
  const { record } = props;
  return (
    <li className="crm-pko-check__row">
      <div className="crm-pko-check__row-main">
        <span className="crm-pko-check__row-party">
          {record.kind === "payment" ? t("reports.pkoRecordPayment") : t("reports.pkoRecordExpense")}
        </span>
        <span className={`crm-pko-check__amount${record.amount > 0 ? " crm-pko-check__amount--in" : ""}`}>
          {signed(record.amount)}
        </span>
      </div>
      <div className="crm-pko-check__row-sub">
        {formatDate(record.date)}
        {record.label ? ` · ${record.label}` : ""}
      </div>
    </li>
  );
}

export const total = (amounts: number[]) => Math.round(amounts.reduce((s, v) => s + v, 0) * 100) / 100;

export function Group(props: {
  title: string;
  hint?: string;
  tone?: "warn" | "muted";
  /** ok: settled (green check); bad: needs attention (red cross). */
  status?: "ok" | "bad";
  count: number;
  /** Signed total; omit to hide. */
  sum?: number;
  /** Shown instead of the signed total (e.g. a mix of income and expenses). */
  sumText?: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  if (props.count === 0) return null;
  return (
    <details className={`crm-pko-check__group crm-pko-check__group--${props.tone ?? "muted"}`} open={props.defaultOpen}>
      <summary>
        {props.status ? (
          <span className={`crm-pko-check__status crm-pko-check__status--${props.status}`} aria-hidden>
            {props.status === "ok" ? "✓" : "✕"}
          </span>
        ) : null}
        <span className="crm-pko-check__group-title">{props.title}</span>
        {props.sumText != null ? (
          <span className="crm-pko-check__group-sum">{props.sumText}</span>
        ) : props.sum != null ? (
          <span className={`crm-pko-check__group-sum${props.sum > 0 ? " crm-pko-check__amount--in" : ""}`}>
            {signed(props.sum)}
          </span>
        ) : null}
        <span className="crm-pko-check__count">{props.count}</span>
      </summary>
      {props.hint ? <p className="crm-form-hint crm-pko-check__group-hint">{props.hint}</p> : null}
      <ul className="crm-pko-check__list">{props.children}</ul>
    </details>
  );
}

function hintLabel(t: (key: string, opts?: Record<string, unknown>) => string, flag: FlaggedLine): string {
  return t(`reports.pkoHint_${flag.hint}`, { plate: flag.plate ?? "" });
}

function matchLabel(t: (key: string, opts?: Record<string, unknown>) => string, match: StatementMatch): string {
  if (match.kind === "partial") return t("reports.pkoMatchPartial", { amount: formatMoney(Math.abs(match.remainder)) });
  if (match.kind === "combined") {
    return t("reports.pkoMatchCombined", { lines: match.lines.length, records: match.records.length });
  }
  return "";
}

/**
 * Month-end check of the PKO account: upload the iPKO CSV export and see
 * whether the fleet money on the account matches the tracker. The statement
 * is read in the browser only and never sent anywhere.
 */
export function PkoStatementCard() {
  const { t } = useTranslation();
  const payments = usePayments();
  const expenses = useExpenses();
  const cars = useCars();
  const inputRef = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<BankLine[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loading = payments.isLoading || expenses.isLoading || cars.isLoading;

  const check = useMemo(() => {
    if (!lines) return null;
    const records = trackerRecordsForPko(payments.data ?? [], expenses.data ?? []);
    const plates = (cars.data ?? []).map((c) => c.plate);
    return checkStatement(lines, records, plates);
  }, [lines, payments.data, expenses.data, cars.data]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const parsed = parsePkoStatement(decodeStatementBytes(await file.arrayBuffer()));
      if (parsed.length === 0) throw new Error("empty");
      setLines(parsed);
      setFileName(file.name);
    } catch {
      setLines(null);
      setError(t("reports.pkoBadFile"));
    }
  }

  const covered = check ? check.difference >= -0.005 : false;
  const problemCount = check ? check.flagged.length + check.missingInBank.length : 0;

  return (
    <CollapsibleReportBlock
      storageKey="reports-pko-check"
      className="crm-pko-check"
      head={
        <ReportBlockHead
          avatarClassName="crm-report-section__avatar--pko"
          icon={<Icon name="wallet-01" size={28} color="currentColor" />}
          title={t("reports.pkoTitle")}
          subtitle={t("reports.pkoSubtitle")}
        />
      }
    >
      <div className="crm-pko-check__body">
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className={lines ? "crm-btn-outline" : "crm-btn-primary"}
          onClick={() => inputRef.current?.click()}
          disabled={loading}
        >
          {lines ? t("reports.pkoReplaceFile") : t("reports.pkoUpload")}
        </button>
        <p className="crm-form-hint">{fileName ? fileName : t("reports.pkoUploadHint")}</p>
        {error ? <p className="crm-pko-check__error">{error}</p> : null}
        {lines && !check ? <p className="crm-pko-check__error">{t("reports.pkoNoBalance")}</p> : null}

        {check ? (
          <>
            <div className="crm-pko-check__period">
              {formatDate(check.from)} – {formatDate(check.to)}
            </div>

            <div
              className={`crm-pko-check__verdict crm-pko-check__verdict--${
                problemCount > 0 ? "check" : covered ? "ok" : "short"
              }`}
            >
              <div className="crm-pko-check__verdict-title">
                {problemCount > 0
                  ? // Until flagged lines are explained the difference may be
                    // unrecorded fleet money, not a personal surplus.
                    t("reports.pkoCheckFirst", { amount: signed(check.difference) })
                  : covered
                    ? check.difference > 0.005
                      ? t("reports.pkoSurplus", { amount: formatMoney(check.difference) })
                      : t("reports.pkoExact")
                    : t("reports.pkoShort", { amount: formatMoney(-check.difference) })}
              </div>
              <div className="crm-pko-check__verdict-sub">
                {problemCount > 0
                  ? t("reports.pkoProblems", { count: problemCount })
                  : t("reports.pkoNoProblems")}
              </div>
            </div>

            <dl className="crm-pko-check__sum">
              <div>
                <dt>{t("reports.pkoOpening")}</dt>
                <dd>{formatMoney(check.opening)}</dd>
              </div>
              <div>
                <dt>{t("reports.pkoFleetIncome")}</dt>
                <dd className="crm-pko-check__amount--in">{signed(check.fleetIncome)}</dd>
              </div>
              <div>
                <dt>{t("reports.pkoFleetExpenses")}</dt>
                <dd>{signed(-check.fleetExpenses)}</dd>
              </div>
              <div className="crm-pko-check__sum-total">
                <dt>{t("reports.pkoExpected")}</dt>
                <dd>{formatMoney(check.expectedFleet)}</dd>
              </div>
              <div className="crm-pko-check__sum-total">
                <dt>{t("reports.pkoActual")}</dt>
                <dd>{formatMoney(check.closing)}</dd>
              </div>
              <div className="crm-pko-check__sum-total">
                <dt>{t("reports.pkoDifference")}</dt>
                <dd className={covered ? "crm-pko-check__amount--in" : "crm-pko-check__amount--out"}>
                  {signed(check.difference)}
                </dd>
              </div>
            </dl>
            <p className="crm-form-hint">
              {t("reports.pkoPersonalExplain", {
                topUps: formatMoney(check.topUps.total),
                other: formatMoney(Math.abs(check.otherDebits.total)),
              })}
            </p>
            {check.pending.lines.length > 0 ? (
              <p className="crm-form-hint">
                {t("reports.pkoPendingNote", {
                  count: check.pending.lines.length,
                  amount: formatMoney(Math.abs(check.pending.total)),
                })}
              </p>
            ) : null}

            <Group
              title={t("reports.pkoFlaggedTitle")}
              hint={t("reports.pkoFlaggedHint")}
              tone="warn"
              status="bad"
              count={check.flagged.length}
              sum={total(check.flagged.map((f) => f.line.amount))}
              defaultOpen
            >
              {check.flagged.map((f) => (
                <BankRow key={f.line.id} line={f.line} extra={hintLabel(t, f)} />
              ))}
            </Group>

            <Group
              title={t("reports.pkoMissingTitle")}
              hint={t("reports.pkoMissingHint")}
              tone="warn"
              status="bad"
              count={check.missingInBank.length}
              sum={total(check.missingInBank.map((r) => r.amount))}
              defaultOpen
            >
              {check.missingInBank.map((r) => (
                <RecordRow key={r.id} record={r} />
              ))}
            </Group>

            <Group
              title={t("reports.pkoPartialTitle")}
              hint={t("reports.pkoPartialHint")}
              status="ok"
              count={check.matches.filter((m) => m.kind === "partial").length}
              sum={total(check.matches.filter((m) => m.kind === "partial").map((m) => m.lines[0]!.amount))}
              defaultOpen
            >
              {check.matches
                .filter((m) => m.kind === "partial")
                .map((m) => (
                  <BankRow key={m.lines[0]!.id} line={m.lines[0]!} extra={matchLabel(t, m)} />
                ))}
            </Group>

            <Group title={t("reports.pkoOtherTitle")} hint={t("reports.pkoOtherHint")} status="ok"
              count={check.otherDebits.lines.length}
              sum={check.otherDebits.total}
            >
              {check.otherDebits.lines.map((l) => (
                <BankRow key={l.id} line={l} />
              ))}
            </Group>

            <Group
              title={t("reports.pkoTopUpsTitle")}
              status="ok"
              count={check.topUps.lines.length}
              sum={check.topUps.total}
            >
              {check.topUps.lines.map((l) => (
                <BankRow key={l.id} line={l} />
              ))}
            </Group>

            <Group
              title={t("reports.pkoAmountTitle")}
              hint={t("reports.pkoAmountHint")}
              status="ok"
              count={check.matches.filter((m) => m.kind === "amount").length}
              sum={total(check.matches.filter((m) => m.kind === "amount").map((m) => m.lines[0]!.amount))}
              defaultOpen
            >
              {check.matches
                .filter((m) => m.kind === "amount")
                .map((m) => (
                  <BankRow
                    key={m.lines[0]!.id}
                    line={m.lines[0]!}
                    extra={t("reports.pkoMatchAmount", {
                      date: formatDate(m.records[0]!.date),
                      label: m.records[0]!.label || t("reports.pkoRecordExpense"),
                    })}
                  />
                ))}
            </Group>

            <Group
              title={t("reports.pkoMatchedTitle")}
              status="ok"
              count={check.matches.filter((m) => m.kind === "exact" || m.kind === "combined").length}
              sum={total(
                check.matches
                  .filter((m) => m.kind === "exact" || m.kind === "combined")
                  .flatMap((m) => m.lines.map((l) => l.amount)),
              )}
            >
              {check.matches
                .filter((m) => m.kind === "exact" || m.kind === "combined")
                .flatMap((m) =>
                  m.lines.map((l, i) => (
                    <BankRow
                      key={l.id}
                      line={l}
                      extra={
                        i === 0
                          ? [matchLabel(t, m), m.records.map((r) => r.label).filter(Boolean).join("; ")]
                              .filter(Boolean)
                              .join(" · ")
                          : undefined
                      }
                    />
                  )),
                )}
            </Group>

            <Group title={t("reports.pkoPendingTitle")} count={check.pending.lines.length} sum={check.pending.total}>
              {check.pending.lines.map((l) => (
                <BankRow key={l.id} line={l} />
              ))}
            </Group>
          </>
        ) : null}
      </div>
    </CollapsibleReportBlock>
  );
}
