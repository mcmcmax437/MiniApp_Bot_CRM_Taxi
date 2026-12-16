import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CarStatus } from "@taxi/shared";
import { useBalances, useCars, useDrivers, useExpenses, usePayments } from "../hooks";
import { formatMoney } from "./ui";
import { sumExpensesByPayer, sumIncomeByMethod } from "../utils/dashboardStats";
import { calcRoi, formatRoi, round2 } from "../utils/roi";

type SwitchItem = { to: string; label: string; count?: number };

/** Pill switch between sibling sections that live on separate routes. */
export function SectionSwitch(props: { items: SwitchItem[]; ariaLabel: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div className="crm-car-archive-toggle crm-section-switch" role="tablist" aria-label={props.ariaLabel}>
      {props.items.map((item) => {
        const active = location.pathname === item.to;
        return (
          <button
            key={item.to}
            type="button"
            role="tab"
            aria-selected={active}
            className={active ? "is-active" : undefined}
            onClick={() => {
              if (!active) navigate(item.to);
            }}
          >
            {item.label}
            {item.count != null ? <span>{item.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** "Cars · N | Drivers · N" switch shown on top of both fleet lists. */
export function FleetSwitch() {
  const { t } = useTranslation();
  const cars = useCars();
  const drivers = useDrivers();
  const carCount = cars.data?.filter((c) => c.status !== CarStatus.SOLD).length;
  const driverCount = drivers.data?.length;
  return (
    <SectionSwitch
      ariaLabel={t("nav.fleet")}
      items={[
        { to: "/cars", label: t("nav.cars"), count: carCount },
        { to: "/drivers", label: t("nav.drivers"), count: driverCount },
      ]}
    />
  );
}

/** "Overview | Reports" switch for the analytics tab. */
export function OverviewSwitch() {
  const { t } = useTranslation();
  return (
    <SectionSwitch
      ariaLabel={t("nav.reports")}
      items={[
        { to: "/overview", label: t("nav.overview") },
        { to: "/reports", label: t("nav.reports") },
      ]}
    />
  );
}

/**
 * Three compact numbers for the current month (profit, drivers' debts, ROI)
 * on top of the fleet lists. Uses the same math as the overview's "this
 * month" cards; tapping opens the full overview.
 */
export function FleetKpis() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const expenses = useExpenses();
  const payments = usePayments();
  const balances = useBalances();

  const kpi = useMemo(() => {
    const income = sumIncomeByMethod(payments.data ?? [], "month", "").total;
    const spent = sumExpensesByPayer(expenses.data ?? [], "month", "").total;
    const debts = round2(
      (balances.data ?? []).reduce((sum, b) => sum + (b.balance > 0 ? b.balance : 0), 0),
    );
    return { profit: round2(income - spent), debts, roi: formatRoi(calcRoi(income, spent)) };
  }, [payments.data, expenses.data, balances.data]);

  return (
    <button
      type="button"
      className="crm-fleet-kpis"
      onClick={() => navigate("/overview")}
      aria-label={t("nav.overview")}
    >
      <span className="crm-fleet-kpi">
        <span className="crm-fleet-kpi__label">{t("fleet.kpiProfit")}</span>
        <span className="crm-fleet-kpi__value crm-fleet-kpi__value--profit">{formatMoney(kpi.profit)}</span>
      </span>
      <span className="crm-fleet-kpi">
        <span className="crm-fleet-kpi__label">{t("fleet.kpiDebts")}</span>
        <span className="crm-fleet-kpi__value crm-fleet-kpi__value--debt">{formatMoney(kpi.debts)}</span>
      </span>
      <span className="crm-fleet-kpi">
        <span className="crm-fleet-kpi__label">{t("dashboard.roi")}</span>
        <span className="crm-fleet-kpi__value crm-fleet-kpi__value--roi">{kpi.roi}</span>
      </span>
    </button>
  );
}
