import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDate } from "../../dates";
import { useCars, useExpenses, usePayments } from "../../hooks";
import type { Expense, Payment } from "../../types";
import { Icon } from "../crm";
import {
  expenseDisplaySubtitle,
  expenseDisplayTitle,
  paymentDisplaySubtitle,
  paymentDisplayTitle,
} from "../finance/financeLabels";
import { formatFinanceMonthLabel } from "../finance/FinanceUi";
import { formatMoney } from "../ui";
import {
  monthCarDeals,
  monthNetByChannel,
  monthSheetEntries,
  monthSheetKeys,
  sumMonthSheet,
  type CarDeals,
  type MonthSheet,
  type NetByChannel,
  type SheetBucket,
} from "./monthSheet";
import { ReportYearMonthPicker } from "./ReportYearMonthPicker";
import { CollapsibleReportBlock, ReportBlockHead } from "./ReportSections";
import { useReportYearMonths } from "./useReportYearMonths";

function signedNet(amount: number): { text: string; tone: "plus" | "minus" | "zero" } {
  const abs = formatMoney(Math.abs(amount));
  if (amount > 0.005) return { text: `+${abs}`, tone: "plus" };
  if (amount < -0.005) return { text: `-${abs}`, tone: "minus" };
  return { text: abs, tone: "zero" };
}

function joinParts(parts: Array<[string, number]>): string {
  return parts
    .filter(([, amount]) => amount > 0.005)
    .map(([label, amount]) => `${label} ${formatMoney(amount)}`)
    .join(" · ");
}

type DealKind = "sale" | "purchase";

/** Sale or purchase details for one month: one row per car, with cash / bank / partner. */
function CarDealsSection(props: {
  kind: DealKind;
  deals: CarDeals;
  includeCarDeals: boolean;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const sale = props.kind === "sale";
  const rows = props.deals.rows.filter((r) => (sale ? r.sold.total : r.bought.total) > 0);
  if (rows.length === 0) return null;
  const total = sale ? props.deals.sold : props.deals.bought;
  const tone = sale ? "in" : "out";
  return (
    <div className={`crm-car-deals crm-car-deals--${props.kind}${props.open ? " crm-car-deals--open" : ""}`}>
      <button type="button" className="crm-car-deals__title" aria-expanded={props.open} onClick={props.onToggle}>
        <Icon name="car-01" size={16} color="currentColor" />
        <span className="crm-car-deals__title-text">
          {sale ? t("reports.carDealsSoldTotal") : t("reports.carDealsBoughtTotal")}
        </span>
        <span className={`crm-car-deals__${tone}`}>
          {sale ? "+" : "−"}
          {formatMoney(total)}
        </span>
        <Icon
          name="arrow-down-01"
          size={18}
          color="currentColor"
          className={`crm-car-deals__chevron${props.open ? " crm-car-deals__chevron--open" : ""}`}
        />
      </button>
      {props.open ? (
        <>
          <ul className="crm-car-deals__list">
            {rows.map((r) => (
              <li key={r.carId ?? "none"} className="crm-car-deals__row">
                <div className="crm-car-deals__head">
                  <span className="crm-car-deals__plate">
                    {r.plate || t("reports.carDealsNoCar")}
                    {r.title ? <span className="crm-car-deals__model"> · {r.title}</span> : null}
                  </span>
                  <span className={`crm-car-deals__${tone}`}>
                    {sale ? "+" : "−"}
                    {formatMoney(sale ? r.sold.total : r.bought.total)}
                  </span>
                </div>
                <div className="crm-car-deals__line">
                  {sale
                    ? joinParts([
                        [t("reports.carDealsCashMine"), r.sold.cashMine],
                        [t("reports.carDealsCashPartner"), r.sold.cashPartner],
                        [t("reports.carDealsBank"), r.sold.bank],
                      ])
                    : joinParts([
                        [t("reports.carDealsCash"), r.bought.cash],
                        [t("reports.carDealsBank"), r.bought.bank],
                        [t("reports.carDealsByPartner"), r.bought.partner],
                        [t("reports.carDealsUnknown"), r.bought.unknown],
                      ])}
                </div>
                <div className="crm-car-deals__line crm-car-deals__line--muted">
                  {[
                    r.purchasePrice != null
                      ? `${t("reports.carDealsPurchasePrice")} ${formatMoney(r.purchasePrice)}`
                      : null,
                    sale && r.salePrice != null
                      ? `${t("reports.carDealsSalePrice")} ${formatMoney(r.salePrice)}`
                      : null,
                    sale && r.margin != null ? `${t("reports.carDealsMargin")} ${signedNet(r.margin).text}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                {sale && r.salePrice != null ? (
                  <div className={`crm-car-deals__line${r.saleRemaining > 0 ? " crm-car-deals__line--owed" : ""}`}>
                    {r.saleRemaining > 0
                      ? t("reports.carDealsOwed", {
                          received: formatMoney(r.saleReceived),
                          price: formatMoney(r.salePrice),
                          left: formatMoney(r.saleRemaining),
                        })
                      : t("reports.carDealsPaidInFull", { price: formatMoney(r.salePrice) })}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {props.children}
          {!props.includeCarDeals ? <p className="crm-form-hint">{t("reports.carDealsHintExcluded")}</p> : null}
        </>
      ) : null}
    </div>
  );
}

const BUCKET_LABEL: Record<SheetBucket, string> = {
  cashMine: "reports.monthSheetCashMine",
  cashPartner: "reports.monthSheetCashPartner",
  bank: "reports.monthSheetBank",
  other: "reports.monthSheetOther",
  sale: "reports.monthSheetCarSales",
  expensePartner: "reports.monthSheetExpensePartner",
  expenseMine: "reports.monthSheetExpenseMine",
  tax: "reports.monthSheetTaxes",
  purchase: "reports.monthSheetCarPurchases",
};

/** Every payment and expense in one table cell, with date, who / what and method. */
function EntriesList(props: { payments: Payment[]; expenses: Expense[]; empty?: string }) {
  const { t } = useTranslation();
  const none = t("common.none");
  const rows = [
    ...props.payments.map((p) => ({
      id: `p:${p.id}`,
      date: p.date,
      title: paymentDisplayTitle(p, t, none),
      subtitle: paymentDisplaySubtitle(p, formatDate(p.date), t, none),
      amount: p.amount,
      tone: "in",
    })),
    ...props.expenses.map((e) => ({
      id: `e:${e.id}`,
      date: e.date,
      title: expenseDisplayTitle(e, t),
      subtitle: expenseDisplaySubtitle(e, formatDate(e.date), t, none),
      amount: e.amount,
      tone: "out",
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length === 0) return <p className="crm-form-hint">{props.empty ?? t("reports.monthSheetNoEntries")}</p>;
  return (
    <ul className="crm-month-entries__list">
      {rows.map((r) => (
        <li key={r.id} className="crm-month-entries__row">
          <div className="crm-month-entries__main">
            <span className="crm-month-entries__title">{r.title}</span>
            <span className="crm-month-entries__sub">{r.subtitle}</span>
          </div>
          <span className={`crm-car-deals__${r.tone}`}>{formatMoney(r.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A money cell that opens the list of records counted in it. */
function MoneyCell(props: {
  amount: number;
  tone: "in" | "out" | "tax";
  open: boolean;
  onToggle: () => void;
  className?: string;
  muted?: boolean;
  title?: string;
}) {
  const extra = props.className ? ` ${props.className}` : "";
  if (props.amount === 0) {
    return (
      <div className={`crm-month-sheet__cell crm-month-sheet__money--${props.tone}${extra}`}>{formatMoney(0)}</div>
    );
  }
  return (
    <button
      type="button"
      className={`crm-month-sheet__cell crm-month-sheet__cars crm-month-sheet__money--${props.tone}${
        props.muted ? " crm-month-sheet__cars--muted" : ""
      }${props.open ? " crm-month-sheet__cars--open" : ""}${extra}`}
      aria-expanded={props.open}
      title={props.title}
      onClick={props.onToggle}
    >
      <span>{formatMoney(props.amount)}</span>
      <Icon
        name="arrow-down-01"
        size={14}
        color="currentColor"
        className={`crm-car-deals__chevron${props.open ? " crm-car-deals__chevron--open" : ""}`}
      />
    </button>
  );
}

/** Where the net is: card, my cash, partner's cash, and expenses with no method. */
function NetSplit(props: { split: NetByChannel }) {
  const { t } = useTranslation();
  const parts: Array<[string, number, string]> = [
    [t("reports.netSplitBank"), props.split.bank, "bank"],
    [t("reports.netSplitCashMine"), props.split.cashMine, "cash"],
    [t("reports.netSplitCashPartner"), props.split.cashPartner, "partner"],
  ];
  if (props.split.unknown !== 0) parts.push([t("reports.netSplitUnknown"), props.split.unknown, "unknown"]);
  return (
    <div className="crm-net-split">
      <span className="crm-net-split__title">{t("reports.netSplitTitle")}</span>
      {parts.map(([label, value, kind]) => {
        const v = signedNet(value);
        return (
          <span key={kind} className={`crm-net-split__item crm-net-split__item--${kind}`}>
            <span className="crm-net-split__label">{label}</span>
            <strong className={`crm-car-deals__${v.tone === "minus" ? "out" : "in"}`}>{v.text}</strong>
          </span>
        );
      })}
      {props.split.unknown !== 0 ? <p className="crm-form-hint">{t("reports.netSplitUnknownHint")}</p> : null}
    </div>
  );
}

function MonthSheetTable(props: {
  sheet: MonthSheet;
  title: string;
  deals: CarDeals;
  includeCarDeals: boolean;
  payments: Payment[];
  expenses: Expense[];
}) {
  const { t } = useTranslation();
  const s = props.sheet;
  const net = signedNet(s.net);
  const [open, setOpen] = useState<SheetBucket | null>(null);
  const toggle = (bucket: SheetBucket) => setOpen((cur) => (cur === bucket ? null : bucket));
  const entries = (bucket: SheetBucket) => monthSheetEntries(props.payments, props.expenses, s.monthKey, bucket);
  const cell = (bucket: SheetBucket, amount: number, tone: "in" | "out" | "tax", className?: string) => (
    <MoneyCell
      amount={amount}
      tone={tone}
      open={open === bucket}
      onToggle={() => toggle(bucket)}
      className={className}
      title={t("reports.monthSheetEntriesHint")}
    />
  );
  const listed = open && open !== "sale" && open !== "purchase" ? entries(open) : null;
  const listedTotal = listed ? [...listed.payments, ...listed.expenses].reduce((sum, r) => sum + r.amount, 0) : 0;
  const hasDeals = s.carSales > 0 || s.carPurchases > 0;
  // The other way round from the table: without deals when they are counted, with them when not.
  const other = signedNet(props.includeCarDeals ? s.netWithoutCars : s.netWithCars);
  const dealHint = props.includeCarDeals ? t("reports.monthSheetCarsHint") : t("reports.carDealsHintExcluded");
  return (
    <div className="crm-month-sheet">
      <div className="crm-month-sheet__title">{props.title}</div>
      <div className="crm-month-sheet__grid">
        <div className="crm-month-sheet__cell crm-month-sheet__cell--head" />
        <div className="crm-month-sheet__cell crm-month-sheet__cell--head crm-month-sheet__head--in">
          {t("reports.monthSheetIncome")}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__cell--head" />
        <div className="crm-month-sheet__cell crm-month-sheet__cell--head crm-month-sheet__head--out">
          {t("reports.monthSheetExpenses")}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__cell--head crm-month-sheet__head--partner">
          {t("reports.monthSheetPartner")}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__cell--head crm-month-sheet__head--net">
          {t("reports.monthSheetNet")}
        </div>

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label">{t("reports.monthSheetCashMine")}</div>
        {cell("cashMine", s.cashMine, "in")}
        <div className="crm-month-sheet__cell crm-month-sheet__who">{t("reports.monthSheetWhoPartner")}</div>
        {cell("expensePartner", s.expensePartner, "out", "crm-month-sheet__span-exp")}
        <div className="crm-month-sheet__cell crm-month-sheet__money--partner crm-month-sheet__span-partner">
          {formatMoney(s.partnerNet)}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__net-label crm-month-sheet__span-label">
          {t("reports.monthSheetNet")}
        </div>

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label">{t("reports.monthSheetCashPartner")}</div>
        {cell("cashPartner", s.cashPartner, "in")}
        <div className="crm-month-sheet__cell" />

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label">{t("reports.monthSheetBank")}</div>
        {cell("bank", s.bankIncome, "in")}
        <div className="crm-month-sheet__cell crm-month-sheet__who">{t("reports.monthSheetWhoMine")}</div>
        {cell("expenseMine", s.expenseMine, "out")}

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label" title={t("reports.monthSheetOtherHint")}>
          {t("reports.monthSheetOther")}
        </div>
        {cell("other", s.otherIncome, "in")}
        <div className="crm-month-sheet__cell crm-month-sheet__who crm-month-sheet__who--tax">
          {t("reports.monthSheetTaxes")}
        </div>
        {cell("tax", s.tax, "tax")}

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label">{t("reports.monthSheetCarSales")}</div>
        <MoneyCell
          amount={s.carSales}
          tone="in"
          muted={!props.includeCarDeals}
          open={open === "sale"}
          onToggle={() => toggle("sale")}
          title={dealHint}
        />
        <div className="crm-month-sheet__cell crm-month-sheet__who">{t("reports.monthSheetCarPurchases")}</div>
        <MoneyCell
          amount={s.carPurchases}
          tone="out"
          muted={!props.includeCarDeals}
          open={open === "purchase"}
          onToggle={() => toggle("purchase")}
          title={dealHint}
        />

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label crm-month-sheet__sum">
          {t("reports.monthSheetSum")}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__sum">{formatMoney(s.incomeSum)}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__who crm-month-sheet__sum">
          {t("reports.monthSheetSum")}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__sum">{formatMoney(s.expenseSum)}</div>
        <div className={`crm-month-sheet__cell crm-month-sheet__money--${net.tone} crm-month-sheet__span-net`}>
          {net.text}
        </div>
      </div>
      <NetSplit split={monthNetByChannel(props.payments, props.expenses, s.monthKey, props.includeCarDeals)} />
      {listed && open ? (
        <div className="crm-month-entries">
          <button type="button" className="crm-car-deals__title" aria-expanded onClick={() => setOpen(null)}>
            <span className="crm-car-deals__title-text">
              {t(BUCKET_LABEL[open])} ·{" "}
              {t("reports.monthSheetEntriesCount", { count: listed.payments.length + listed.expenses.length })}
            </span>
            <span className={`crm-car-deals__${listed.payments.length > 0 ? "in" : "out"}`}>
              {formatMoney(Math.round(listedTotal * 100) / 100)}
            </span>
            <Icon
              name="arrow-down-01"
              size={18}
              color="currentColor"
              className="crm-car-deals__chevron crm-car-deals__chevron--open"
            />
          </button>
          <EntriesList payments={listed.payments} expenses={listed.expenses} />
        </div>
      ) : null}
      {hasDeals ? (
        <p className="crm-month-sheet__without-cars">
          {props.includeCarDeals ? t("reports.carDealsNetWithout") : t("reports.carDealsNetWith")}:{" "}
          <strong className={`crm-car-deals__${other.tone === "minus" ? "out" : "in"}`}>{other.text}</strong>
        </p>
      ) : null}
      {(["sale", "purchase"] as const).map((kind) => {
        const list = open === kind ? entries(kind) : null;
        return (
          <CarDealsSection
            key={kind}
            kind={kind}
            deals={props.deals}
            includeCarDeals={props.includeCarDeals}
            open={open === kind}
            onToggle={() => toggle(kind)}
          >
            {list ? (
              <>
                <div className="crm-month-entries__heading">{t("reports.monthSheetEntriesTitle")}</div>
                <EntriesList payments={list.payments} expenses={list.expenses} />
              </>
            ) : null}
          </CarDealsSection>
        );
      })}
    </div>
  );
}

/** Monthly income / expense sheet: your cash, partner cash, bank, and the net left. */
export function MonthSheetCard() {
  const { t, i18n } = useTranslation();
  const payments = usePayments();
  const expenses = useExpenses();
  const cars = useCars();
  const [includeCarDeals, setIncludeCarDeals] = useState(false);
  const { year, changeYear, applied, selectedMonths, syncAvailableMonths, toggleMonth, selectAllMonths } =
    useReportYearMonths();

  const paymentList = payments.data ?? [];
  const expenseList = expenses.data ?? [];
  const loading = payments.isLoading || expenses.isLoading;

  const monthKeys = useMemo(
    () => monthSheetKeys(paymentList, expenseList, applied.from, applied.to),
    [paymentList, expenseList, applied.from, applied.to],
  );

  useEffect(() => {
    syncAvailableMonths(monthKeys);
  }, [applied.from, applied.to, monthKeys.join("|")]);

  const sheets = useMemo(() => {
    return [...selectedMonths]
      .filter((key) => monthKeys.includes(key))
      .sort()
      .reverse()
      .map((key) => ({
        sheet: sumMonthSheet(paymentList, expenseList, key, includeCarDeals),
        deals: monthCarDeals(paymentList, expenseList, cars.data ?? [], key),
      }));
  }, [paymentList, expenseList, cars.data, selectedMonths, monthKeys, includeCarDeals]);

  const monthLabel = (monthKey: string) => formatFinanceMonthLabel(monthKey, i18n.language);

  return (
    <CollapsibleReportBlock
      storageKey="reports-month-sheet"
      className="crm-month-sheet-card"
      head={
        <ReportBlockHead
          avatarClassName="crm-report-section__avatar--month"
          icon={<Icon name="clipboard" size={28} color="currentColor" />}
          title={t("reports.monthSheetTitle")}
          subtitle={t("reports.monthSheetSubtitle")}
        />
      }
    >
      <div className="crm-month-sheet-card__body">
        <ReportYearMonthPicker
          year={year}
          onYearChange={changeYear}
          monthKeys={monthKeys}
          selectedMonths={selectedMonths}
          onToggleMonth={toggleMonth}
          onSelectAllMonths={() => selectAllMonths(monthKeys)}
          monthLabel={monthLabel}
          loading={loading}
        />

        <button
          type="button"
          className={`crm-month-sheet__purchase${includeCarDeals ? " crm-month-sheet__purchase--on" : ""}`}
          aria-pressed={includeCarDeals}
          onClick={() => setIncludeCarDeals((on) => !on)}
        >
          <Icon name="car-01" size={18} color="currentColor" />
          <span>
            {includeCarDeals ? t("reports.monthSheetExcludePurchase") : t("reports.monthSheetIncludePurchase")}
          </span>
        </button>

        {loading ? (
          <div className="crm-report-section__empty">
            <span className="crm-spinner" />
            <p>{t("common.loading")}</p>
          </div>
        ) : monthKeys.length === 0 ? (
          <div className="crm-report-section__empty">
            <p className="crm-form-hint">{t("reports.accountantNoMonthsInYear", { year })}</p>
          </div>
        ) : selectedMonths.size === 0 ? (
          <div className="crm-report-section__empty">
            <p className="crm-form-hint">{t("reports.accountantNoMonthsSelected")}</p>
          </div>
        ) : (
          sheets.map(({ sheet, deals }) => (
            <MonthSheetTable
              key={sheet.monthKey}
              sheet={sheet}
              deals={deals}
              includeCarDeals={includeCarDeals}
              payments={paymentList}
              expenses={expenseList}
              title={monthLabel(sheet.monthKey)}
            />
          ))
        )}
      </div>
    </CollapsibleReportBlock>
  );
}
