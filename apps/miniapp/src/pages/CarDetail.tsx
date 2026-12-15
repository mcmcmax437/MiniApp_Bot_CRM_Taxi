import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CarStatus, PaymentMethod, PaymentType, agreementDriverDisplayName, agreementIsTemporaryDriver, pickMisfiledSalePayments } from "@taxi/shared";
import { useCar, usePayments, useReminders } from "../hooks";
import { AppHeader, Icon, IconActionButton, SectionCard } from "../components/crm";
import { CopyOnDoubleTap, formatDate, formatMoney } from "../components/ui";
import { carNeedsAttention } from "../components/carAttention";
import { CarAttentionMark } from "../components/CarAttentionMark";
import { CarDetailHeroGallery } from "../components/CarDetailHeroGallery";
import { CarFinanceChart } from "../components/CarFinanceChart";
import { CarOverviewPanel } from "../components/CarOverviewPanel";
import { CarPhotosSection } from "../components/CarPhotosSection";
import { CarDocumentsSection } from "../components/CarDocumentsSection";
import { CarTrackingSections } from "../components/CarTrackingSections";
import { CarTrackerSection } from "../components/CarTrackerSection";
import { CarFormModal } from "../components/CarFormModal";
import { CarSellModal, salePartsFromPayments } from "../components/CarSellModal";
import { CarTiresModal } from "../components/CarTiresModal";
import { CarTrackerModal } from "../components/CarTrackerModal";
import { CarTrackerMapModal } from "../components/CarTrackerMapModal";
import { useReadOnly } from "../readOnly";

const statusClass: Record<CarStatus, string> = {
  [CarStatus.AVAILABLE]: "crm-car-status--available",
  [CarStatus.RENTED]: "crm-car-status--rented",
  [CarStatus.MAINTENANCE]: "crm-car-status--maintenance",
  [CarStatus.INACTIVE]: "crm-car-status--inactive",
  [CarStatus.SOLD]: "crm-car-status--sold",
};

export function CarDetailPage() {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  // The dashboard chart sets `?finance=1` to tell us the user came from the
  // "Fleet at a glance" chart and wants the per-car monthly view front and
  // centre. We honour it by default-opening the finance section and scrolling
  // to it once the section has rendered.
  const fromFinanceChart = searchParams.get("finance") === "1";
  const financeSectionRef = useRef<HTMLDivElement | null>(null);
  const carQuery = useCar(id);
  const paymentsQuery = usePayments();
  const reminders = useReminders();
  const [editOpen, setEditOpen] = useState(false);
  const [tiresOpen, setTiresOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const [trackerMapOpen, setTrackerMapOpen] = useState(false);
  const [sellOpen, setSellOpen] = useState(false);

  const car = carQuery.data;
  const salePayments = useMemo(() => {
    if (!car) return [];
    const onCar = (paymentsQuery.data ?? []).filter((payment) => payment.carId === car.id);
    const filed = onCar.filter((payment) => payment.type === PaymentType.SALE);
    const rows = filed.length > 0 ? filed : pickMisfiledSalePayments(onCar, {
      plate: car.plate,
      saleNote: car.saleNote,
      salePrice: car.salePrice,
    });
    return [...rows].sort((a, b) => a.date.localeCompare(b.date));
  }, [paymentsQuery.data, car]);
  const saleDrafts = useMemo(() => {
    const fromPayments = salePartsFromPayments(salePayments, car?.saleNote ?? null);
    if (fromPayments.length > 0) return fromPayments;
    if (!car || car.salePrice == null) return [];
    return [
      {
        key: "sale-price",
        amount: car.salePrice,
        date: car.saleDate ? car.saleDate.slice(0, 10) : "",
        method: PaymentMethod.CASH,
        bank: "NONE" as const,
        note: "",
      },
    ];
  }, [salePayments, car]);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [id]);

  useLayoutEffect(() => {
    if (!carQuery.isLoading && car) {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }, [id, carQuery.isLoading, car?.id]);

  // When the dashboard chart opens this page with `?finance=1`, wait for
  // the car to load, then scroll the finance section into view. We also
  // clear the query param so a manual reload doesn't re-trigger the scroll.
  useEffect(() => {
    if (!fromFinanceChart) return;
    if (carQuery.isLoading || !car) return;
    const node = financeSectionRef.current;
    if (!node) return;
    node.scrollIntoView({ behavior: "smooth", block: "start" });
    if (searchParams.has("finance")) {
      const next = new URLSearchParams(searchParams);
      next.delete("finance");
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromFinanceChart, carQuery.isLoading, car?.id]);
  const subtitle = car ? [car.make, car.model, car.year].filter(Boolean).join(" ") : "";
  const needsAttention = useMemo(
    () => (car ? carNeedsAttention(car.id, reminders.data) : false),
    [car, reminders.data],
  );
  const assignedDriver = useMemo(() => {
    if (!car) return null;
    const agreement = car.agreements?.find((a) => {
      if (a.driver?.id && a.driver?.fullName) return true;
      return agreementIsTemporaryDriver(a);
    });
    if (!agreement) return null;
    const name = agreementDriverDisplayName(agreement);
    if (name === "—") return null;
    if (agreementIsTemporaryDriver(agreement)) {
      return { name, temporary: true as const };
    }
    if (!agreement.driver?.id) return null;
    return { id: agreement.driver.id, name, temporary: false as const };
  }, [car]);

  function refresh() {
    void carQuery.refetch();
  }

  if (carQuery.isLoading) {
    return (
      <div className="crm-page crm-page--car-detail">
        <div className="crm-empty-box">
          <span className="crm-spinner" />
          <p>{t("common.loading")}</p>
        </div>
      </div>
    );
  }

  if (!car) {
    return (
      <div className="crm-page crm-page--car-detail">
        <button type="button" className="crm-doc-back" onClick={() => navigate("/cars")}>
          <Icon name="arrow-left-01" size={20} color="currentColor" />
          {t("cars.backToList")}
        </button>
        <div className="crm-empty-box">
          <p className="crm-empty-box__title">{t("common.empty")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="crm-page crm-page--car-detail">
      <div className="crm-page-header-block">
        <AppHeader title={t("dashboard.appName")} subtitle={t("dashboard.appSubtitle")} />
      </div>

      <button type="button" className="crm-doc-back" onClick={() => navigate("/cars")}>
        <Icon name="arrow-left-01" size={20} color="currentColor" />
        {t("cars.backToList")}
      </button>

      <CarDetailHeroGallery
        carId={car.id}
        coverDocumentId={car.coverDocumentId}
        alt={subtitle || car.plate}
      />

      <div className="crm-doc-detail-head crm-car-detail-head">
        <div className="crm-car-detail-head__toolbar">
          <span className="crm-doc-detail-head__badge">{t("cars.title")}</span>
          <div className="crm-car-detail-head__actions">
            {needsAttention ? (
              <span className="crm-car-detail-head__attention">
                <CarAttentionMark carId={car.id} reminders={reminders.data} />
              </span>
            ) : null}
            {!readOnly ? (
              <IconActionButton
                icon="edit-02"
                label={t("common.edit")}
                onClick={() => setEditOpen(true)}
              />
            ) : null}
          </div>
        </div>
        <h1 className="crm-doc-detail-head__title crm-car-detail-head__plate">
          <CopyOnDoubleTap value={car.plate}>{car.plate}</CopyOnDoubleTap>
        </h1>
        {subtitle ? <p className="crm-doc-detail-head__subtitle crm-car-detail-head__model">{subtitle}</p> : null}
        <div className="crm-car-detail-head__meta">
          <div className={`crm-car-status ${statusClass[car.status]}`}>
            <Icon name="checkmark-circle-01" size={16} color="currentColor" />
            <span>{t(`cars.${car.status}`)}</span>
          </div>
          {assignedDriver ? (
            assignedDriver.temporary ? (
              <span
                className="crm-car-detail-head__driver-pill crm-car-detail-head__driver-pill--temp"
                title={assignedDriver.name}
              >
                <Icon name="user" size={14} color="var(--taxi-accent, #ffc107)" />
                <span className="crm-car-detail-head__driver-pill-name">{assignedDriver.name}</span>
                <span className="crm-fleet-card__temp-badge">{t("fleet.temporaryDriver")}</span>
              </span>
            ) : (
              <button
                type="button"
                className="crm-car-detail-head__driver-pill"
                title={assignedDriver.name}
                aria-label={t("cars.openDriverProfile")}
                onClick={() => navigate(`/drivers?view=${assignedDriver.id}`)}
              >
                <Icon name="user" size={14} color="var(--taxi-accent, #ffc107)" />
                <span className="crm-car-detail-head__driver-pill-name">{assignedDriver.name}</span>
                <Icon name="arrow-right-01" size={12} color="rgba(242, 243, 245, 0.45)" />
              </button>
            )
          ) : null}
        </div>
        {car.status === CarStatus.SOLD && car.salePrice != null ? (
          <div className="crm-car-sale-summary">
            <p className="crm-form-hint crm-car-sold-note">
              {t("cars.soldOn", { date: car.saleDate ? formatDate(car.saleDate) : "—" })}
            </p>
            {salePayments.length > 0 ? (
              <ul className="crm-car-sale-payments">
                {salePayments.map((payment, index) => (
                  <li key={payment.id}>
                    <span>{t("cars.salePartLabel", { n: index + 1 })}</span>
                    <strong>{formatMoney(payment.amount)}</strong>
                    <span>{formatDate(payment.date)}</span>
                    <span>{t(`finance.${payment.method}`)}</span>
                  </li>
                ))}
              </ul>
            ) : car.salePrice != null ? (
              <ul className="crm-car-sale-payments">
                <li>
                  <span>{t("cars.salePartLabel", { n: 1 })}</span>
                  <strong>{formatMoney(car.salePrice)}</strong>
                  <span>{car.saleDate ? formatDate(car.saleDate) : "—"}</span>
                </li>
              </ul>
            ) : null}
            {!readOnly ? (
              <button type="button" className="crm-car-sale-edit-btn" onClick={() => setSellOpen(true)}>
                {t("cars.editSale")}
              </button>
            ) : null}
          </div>
        ) : null}
        {!readOnly && car.status !== CarStatus.SOLD ? (
          <div className="crm-car-detail-head__sell">
            <button type="button" className="crm-car-sell-btn" onClick={() => setSellOpen(true)}>
              <Icon name="wallet-01" size={18} color="currentColor" />
              <span>{t("cars.sellCar")}</span>
            </button>
          </div>
        ) : null}
      </div>

      <CarOverviewPanel car={car} readOnly={readOnly} onEditTires={() => setTiresOpen(true)} />

      <div ref={financeSectionRef}>
        <SectionCard
          storageKey="car-finance-chart"
          // When arriving from the dashboard chart we want the section
          // to be open by default so the user sees what they came for.
          // Otherwise we keep it closed so the page doesn't feel noisy.
          defaultOpen={fromFinanceChart}
          title={t("cars.financeChartTitle")}
          subtitle={t("cars.financeChartSubtitle")}
          icon={<Icon name="chart-increase" size={24} color="var(--taxi-accent)" />}
        >
          <CarFinanceChart carId={car.id} />
        </SectionCard>
      </div>

      <CarTrackingSections car={car} readOnly={readOnly} onUpdated={refresh} />

      <CarTrackerSection
        car={car}
        readOnly={readOnly}
        onEdit={() => setTrackerOpen(true)}
        onShowMap={() => setTrackerMapOpen(true)}
      />

      <CarDocumentsSection carId={car.id} />

      <section className="glass-card crm-car-detail-section">
        <CarPhotosSection carId={car.id} coverDocumentId={car.coverDocumentId} />
      </section>

      <CarFormModal
        open={editOpen}
        mode="edit"
        car={car}
        onClose={() => setEditOpen(false)}
        onSaved={refresh}
        onDeleted={() => navigate("/cars")}
      />

      <CarTiresModal
        open={tiresOpen}
        car={car}
        onClose={() => setTiresOpen(false)}
        onSaved={refresh}
      />

      <CarTrackerModal
        open={trackerOpen}
        car={car}
        onClose={() => setTrackerOpen(false)}
        onSaved={refresh}
      />

      <CarTrackerMapModal
        open={trackerMapOpen}
        carId={car.id}
        plate={car.plate}
        onClose={() => setTrackerMapOpen(false)}
      />

      <CarSellModal
        open={sellOpen}
        mode={car.status === CarStatus.SOLD ? "edit" : "create"}
        carId={car.id}
        plate={car.plate}
        initialParts={saleDrafts}
        initialNote={car.saleNote ?? ""}
        loading={car.status === CarStatus.SOLD && paymentsQuery.isLoading}
        onClose={() => setSellOpen(false)}
        onSold={refresh}
      />
    </div>
  );
}
