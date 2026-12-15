import { useMemo, useState } from "react";
import { useExpenses, usePayments } from "../../hooks";
import type { Expense, Payment } from "../../types";
import { Icon } from "../crm";
import { PartnerAlertMark } from "../finance/FinanceUi";
import { formatMoney } from "../ui";
import { formatDate } from "../../dates";
import {
  isIncomePayment,
  monthKeyFromIso,
  partnerExpenseDescription,
  partnerPaymentDescription,
} from "./partnerSettlementFormat";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

type ActivityMonth = {
  monthKey: string;
  incomeTotal: number;
  expenseTotal: number;
  payments: Payment[];
  expenses: Expense[];
};

function ActivityMonthBlock({
  section,
  monthLabel,
  t,
}: {
  section: ActivityMonth;
  monthLabel: string;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const [open, setOpen] = useState(false);
  const hasLines = section.payments.length > 0 || section.expenses.length > 0;

  return (
    <div className="crm-partner-settlement__month">
      <button
        type="button"
        className="crm-partner-settlement__month-head"
        onClick={() => hasLines && setOpen((v) => !v)}
        disabled={!hasLines}
      >
        <span className="crm-partner-settlement__month-title">{monthLabel}</span>
        <div className="crm-partner-settlement__month-summary">
          <span className="crm-partner-settlement__col crm-partner-settlement__col--in">
            <span className="crm-partner-settlement__col-label">{t("reports.partnerActivityIncome")}</span>
            <strong className="crm-partner-settlement__amount--in">+{formatMoney(section.incomeTotal)}</strong>
          </span>
          <span className="crm-partner-settlement__col crm-partner-settlement__col--out">
            <span className="crm-partner-settlement__col-label">{t("reports.partnerActivityExpenses")}</span>
            <strong className="crm-partner-settlement__amount--out">−{formatMoney(section.expenseTotal)}</strong>
          </span>
        </div>
        {hasLines ? (
          <Icon
            name="arrow-down-01"
            size={18}
            color="var(--taxi-text-muted)"
            className={open ? "crm-partner-settlement__chevron--open" : undefined}
          />
        ) : null}
      </button>

      {open ? (
        <div className="crm-partner-settlement__details">
          {section.payments.length > 0 ? (
            <div className="crm-partner-settlement__group">
              <div className="crm-partner-settlement__group-title">{t("reports.partnerActivityIncomeTitle")}</div>
              <ul className="crm-partner-settlement__lines">
                {section.payments.map((line) => (
                  <li key={line.id} className="crm-partner-settlement__line">
                    <span className="crm-partner-settlement__line-date">
                      {formatDate(line.date)}
                    </span>
                    <span className="crm-partner-settlement__line-desc">
                      <span className="crm-partner-settlement__line-desc-text">
                        {partnerPaymentDescription(line)}
                      </span>
                      {line.receivedByPartner ? (
                        <PartnerAlertMark label={t("finance.receivedByPartner")} />
                      ) : null}
                    </span>
                    <span className="crm-partner-settlement__line-amount crm-partner-settlement__line-amount--income">
                      +{formatMoney(line.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {section.expenses.length > 0 ? (
            <div className="crm-partner-settlement__group">
              <div className="crm-partner-settlement__group-title">{t("reports.partnerActivityExpensesTitle")}</div>
              <ul className="crm-partner-settlement__lines">
                {section.expenses.map((line) => (
                  <li key={line.id} className="crm-partner-settlement__line">
                    <span className="crm-partner-settlement__line-date">
                      {formatDate(line.date)}
                    </span>
                    <span className="crm-partner-settlement__line-desc">
                      <span className="crm-partner-settlement__line-desc-text">
                        {partnerExpenseDescription(line)}
                      </span>
                      {line.paidByPartner ? (
                        <PartnerAlertMark label={t("finance.paidByPartner")} />
                      ) : null}
                      {line.paidByFather ? (
                        <PartnerAlertMark
                          className="crm-payer-mark--father"
                          label={t("finance.paidByFather")}
                        />
                      ) : null}
                    </span>
                    <span className="crm-partner-settlement__line-amount crm-partner-settlement__line-amount--expense">
                      −{formatMoney(line.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function PartnerMonthActivity({
  selectedMonths,
  monthLabel,
  t,
}: {
  selectedMonths: Set<string>;
  monthLabel: (monthKey: string) => string;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const payments = usePayments();
  const expenses = useExpenses();

  const { months, grandIncome, grandExpenses, hasPartnerMarkers } = useMemo(() => {
    const sorted = [...selectedMonths].sort();
    let grandIncome = 0;
    let grandExpenses = 0;
    let hasPartnerMarkers = false;
    const months = sorted.map((monthKey) => {
      const monthPayments = (payments.data ?? [])
        .filter((p) => isIncomePayment(p.type) && monthKeyFromIso(p.date) === monthKey)
        .sort((a, b) => b.date.localeCompare(a.date));
      const monthExpenses = (expenses.data ?? [])
        .filter((e) => monthKeyFromIso(e.date) === monthKey)
        .sort((a, b) => b.date.localeCompare(a.date));
      if (
        monthPayments.some((p) => p.receivedByPartner) ||
        monthExpenses.some((e) => e.paidByPartner || e.paidByFather)
      ) {
        hasPartnerMarkers = true;
      }
      const incomeTotal = round2(monthPayments.reduce((s, p) => s + p.amount, 0));
      const expenseTotal = round2(monthExpenses.reduce((s, e) => s + e.amount, 0));
      grandIncome += incomeTotal;
      grandExpenses += expenseTotal;
      return { monthKey, incomeTotal, expenseTotal, payments: monthPayments, expenses: monthExpenses };
    });
    return {
      months,
      grandIncome: round2(grandIncome),
      grandExpenses: round2(grandExpenses),
      hasPartnerMarkers,
    };
  }, [payments.data, expenses.data, selectedMonths]);

  const loading = payments.isLoading || expenses.isLoading;
  const hasData = months.some((m) => m.payments.length > 0 || m.expenses.length > 0);

  if (loading) {
    return (
      <div className="crm-report-section__empty">
        <span className="crm-spinner" />
        <p>{t("common.loading")}</p>
      </div>
    );
  }

  if (!hasData) {
    return (
      <div className="crm-report-section__empty">
        <div className="crm-report-section__empty-icon">
          <Icon name="chart-line-data-01" size={28} color="rgba(242, 243, 245, 0.7)" />
        </div>
        <div>
          <div className="crm-report-section__empty-title">{t("reports.partnerActivityEmptyTitle")}</div>
          <div className="crm-report-section__empty-subtitle">{t("reports.partnerActivityEmpty")}</div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="crm-partner-settlement__grand glass-card">
        <div className="crm-partner-settlement__grand-row">
          <span>{t("reports.partnerActivityGrandIncome")}</span>
          <strong className="crm-partner-settlement__amount--in">+{formatMoney(grandIncome)}</strong>
        </div>
        <div className="crm-partner-settlement__grand-row">
          <span>{t("reports.partnerActivityGrandExpenses")}</span>
          <strong className="crm-partner-settlement__amount--out">−{formatMoney(grandExpenses)}</strong>
        </div>
        <div className="crm-partner-settlement__grand-row crm-partner-settlement__grand-row--net">
          <span>{t("dashboard.profit")}</span>
          <strong>{formatMoney(round2(grandIncome - grandExpenses))}</strong>
        </div>
      </div>

      {hasPartnerMarkers ? (
        <div className="crm-partner-activity-legend">
          <span className="crm-partner-activity-legend__item">
            <PartnerAlertMark label={t("finance.receivedByPartner")} />
            <span>{t("finance.receivedByPartner")}</span>
          </span>
          <span className="crm-partner-activity-legend__item">
            <PartnerAlertMark label={t("finance.paidByPartner")} />
            <span>{t("finance.paidByPartner")}</span>
          </span>
          <span className="crm-partner-activity-legend__item">
            <PartnerAlertMark className="crm-payer-mark--father" label={t("finance.paidByFather")} />
            <span>{t("finance.paidByFather")}</span>
          </span>
        </div>
      ) : null}

      <div className="crm-partner-settlement__months">
        {months.map((section) => (
          <ActivityMonthBlock
            key={section.monthKey}
            section={section}
            monthLabel={monthLabel(section.monthKey)}
            t={t}
          />
        ))}
      </div>
    </>
  );
}
