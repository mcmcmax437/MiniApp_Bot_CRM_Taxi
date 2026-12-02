import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCars, useExpenses, usePayments } from "../../hooks";
import { Icon } from "../crm";
import { formatFinanceMonthLabel } from "../finance/FinanceUi";
import { formatMoney } from "../ui";
import { monthCarDeals, monthSheetKeys, sumMonthSheet, type CarDeals, type MonthSheet } from "./monthSheet";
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
          {!props.includeCarDeals ? (
            <p className="crm-form-hint">{t("reports.carDealsHintExcluded")}</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function DealCell(props: { kind: DealKind; amount: number; counted: boolean; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  if (props.amount <= 0) {
    return (
      <div className={`crm-month-sheet__cell crm-month-sheet__money--${props.kind === "sale" ? "in" : "out"}`}>
        {formatMoney(0)}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={`crm-month-sheet__cell crm-month-sheet__cars crm-month-sheet__money--${props.kind === "sale" ? "in" : "out"}${
        props.counted ? "" : " crm-month-sheet__cars--muted"
      }`}
      aria-expanded={props.open}
      title={props.counted ? t("reports.monthSheetCarsHint") : t("reports.carDealsHintExcluded")}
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

function MonthSheetTable(props: { sheet: MonthSheet; title: string; deals: CarDeals; includeCarDeals: boolean }) {
  const { t } = useTranslation();
  const s = props.sheet;
  const net = signedNet(s.net);
  const [saleOpen, setSaleOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const hasDeals = s.carSales > 0 || s.carPurchases > 0;
  // The other way round from the table: without deals when they are counted, with them when not.
  const other = signedNet(props.includeCarDeals ? s.netWithoutCars : s.netWithCars);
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
        <div className="crm-month-sheet__cell crm-month-sheet__money--in">{formatMoney(s.cashMine)}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__who">{t("reports.monthSheetWhoPartner")}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__money--out crm-month-sheet__span-exp">
          {formatMoney(s.expensePartner)}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__money--partner crm-month-sheet__span-partner">
          {formatMoney(s.partnerNet)}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__net-label crm-month-sheet__span-label">
          {t("reports.monthSheetNet")}
        </div>

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label">{t("reports.monthSheetCashPartner")}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__money--in">{formatMoney(s.cashPartner)}</div>
        <div className="crm-month-sheet__cell" />

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label">{t("reports.monthSheetBank")}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__money--in">{formatMoney(s.bankIncome)}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__who">{t("reports.monthSheetWhoMine")}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__money--out">{formatMoney(s.expenseMine)}</div>

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label" title={t("reports.monthSheetOtherHint")}>
          {t("reports.monthSheetOther")}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__money--in">{formatMoney(s.otherIncome)}</div>
        <div className="crm-month-sheet__cell crm-month-sheet__who crm-month-sheet__who--tax">
          {t("reports.monthSheetTaxes")}
        </div>
        <div className="crm-month-sheet__cell crm-month-sheet__money--tax">{formatMoney(s.tax)}</div>

        <div className="crm-month-sheet__cell crm-month-sheet__cell--label">{t("reports.monthSheetCarSales")}</div>
        <DealCell
          kind="sale"
          amount={s.carSales}
          counted={props.includeCarDeals}
          open={saleOpen}
          onToggle={() => setSaleOpen((v) => !v)}
        />
        <div className="crm-month-sheet__cell crm-month-sheet__who">{t("reports.monthSheetCarPurchases")}</div>
        <DealCell
          kind="purchase"
          amount={s.carPurchases}
          counted={props.includeCarDeals}
          open={purchaseOpen}
          onToggle={() => setPurchaseOpen((v) => !v)}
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
      {hasDeals ? (
        <p className="crm-month-sheet__without-cars">
          {props.includeCarDeals ? t("reports.carDealsNetWithout") : t("reports.carDealsNetWith")}:{" "}
          <strong className={`crm-car-deals__${other.tone === "minus" ? "out" : "in"}`}>{other.text}</strong>
        </p>
      ) : null}
      <CarDealsSection
        kind="sale"
        deals={props.deals}
        includeCarDeals={props.includeCarDeals}
        open={saleOpen}
        onToggle={() => setSaleOpen((v) => !v)}
      />
      <CarDealsSection
        kind="purchase"
        deals={props.deals}
        includeCarDeals={props.includeCarDeals}
        open={purchaseOpen}
        onToggle={() => setPurchaseOpen((v) => !v)}
      />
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
          icon={<Icon name="clipboard" size={28} color="#69f0ae" />}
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
              title={monthLabel(sheet.monthKey)}
            />
          ))
        )}
      </div>
    </CollapsibleReportBlock>
  );
}
