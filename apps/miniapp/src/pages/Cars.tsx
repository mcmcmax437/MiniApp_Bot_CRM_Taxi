import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CarStatus } from "@taxi/shared";
import { useBalances, useCars, useCarCoverPhotos, useDeleteCar, useReminders } from "../hooks";
import { useReadOnly } from "../readOnly";
import type { Car } from "../types";
import { carAttentionIds } from "../components/carAttention";
import { Icon } from "../components/crm";
import { FleetKpis, FleetSwitch } from "../components/SectionSwitch";
import { CarCard, CarsEmptyState } from "../components/CarCard";
import { CarFormModal } from "../components/CarFormModal";
import { FleetTrackerMapModal } from "../components/FleetTrackerMapModal";
import { SwipeToDelete } from "../components/SwipeToDelete";

function driverBalanceForCar(car: Car, balances: Map<string, number>): number | undefined {
  const driverId = car.agreements?.find((a) => a.driver?.id)?.driver?.id;
  return driverId ? (balances.get(driverId) ?? 0) : undefined;
}

export function CarsPage() {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const cars = useCars();
  const covers = useCarCoverPhotos();
  const del = useDeleteCar();
  const reminders = useReminders();
  const balances = useBalances();
  const balanceByDriver = useMemo(
    () => new Map((balances.data ?? []).map((b) => [b.driverId, b.balance])),
    [balances.data],
  );
  const attentionCarIds = useMemo(() => carAttentionIds(reminders.data), [reminders.data]);
  const [createOpen, setCreateOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [editCarId, setEditCarId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [listView, setListView] = useState<"fleet" | "archive">("fleet");
  const editCar = (cars.data ?? []).find((car) => car.id === editCarId);

  const fleetCars = useMemo(
    () => (cars.data ?? []).filter((car) => car.status !== CarStatus.SOLD),
    [cars.data],
  );
  const archivedCars = useMemo(
    () => (cars.data ?? []).filter((car) => car.status === CarStatus.SOLD),
    [cars.data],
  );
  const hasCars = fleetCars.length > 0;
  const listSource = listView === "archive" ? archivedCars : fleetCars;

  const filteredCars = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listSource.filter((car) => {
      if (!q) return true;
      const hay = [
        car.plate,
        car.make,
        car.model,
        car.year != null ? String(car.year) : null,
        car.notes,
        car.status,
        t(`cars.${car.status}`),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [listSource, search, t]);

  return (
    <div className="crm-page">
      <FleetKpis />

      <div className="crm-page-head crm-page-head--switch">
        <FleetSwitch />
        <div className="crm-page-head__actions">
          {hasCars ? (
            <button
              type="button"
              className="crm-fleet-map-btn"
              aria-label={t("cars.fleetMap")}
              onClick={() => setMapOpen(true)}
            >
              <svg className="crm-fleet-map-btn__pin" viewBox="0 0 24 24" aria-hidden>
                <path
                  fill="currentColor"
                  d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"
                />
              </svg>
              <span>{t("cars.fleetMap")}</span>
            </button>
          ) : null}
          {!readOnly ? (
            <button
              type="button"
              className="crm-btn-primary"
              aria-label={t("cars.addCar")}
              onClick={() => setCreateOpen(true)}
            >
              <Icon name="add-01" size={18} color="currentColor" />
              <span>{t("cars.addCar")}</span>
            </button>
          ) : null}
        </div>
      </div>

      {!cars.isLoading && (
        <div className="crm-search-row">
          <label className="crm-search-input">
            <Icon name="search-01" size={20} color="rgba(242, 243, 245, 0.45)" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("cars.searchPlaceholder")}
            />
          </label>
          {archivedCars.length > 0 || listView === "archive" ? (
            <button
              type="button"
              className={`crm-filter-btn crm-archive-btn${listView === "archive" ? " crm-filter-btn--active" : ""}`}
              aria-pressed={listView === "archive"}
              aria-label={t("cars.archive")}
              onClick={() => setListView(listView === "archive" ? "fleet" : "archive")}
            >
              <Icon name="archive-01" size={20} color="currentColor" />
              <span className="crm-filter-btn__label">
                {t("cars.archive")} {archivedCars.length}
              </span>
            </button>
          ) : null}
        </div>
      )}

      {cars.isLoading && (
        <div className="crm-empty-box">
          <span className="crm-spinner" />
          <p>{t("common.loading")}</p>
        </div>
      )}

      {!cars.isLoading && listView === "fleet" && !hasCars && archivedCars.length === 0 && !search.trim() && !readOnly && (
        <CarsEmptyState onAdd={() => setCreateOpen(true)} />
      )}

      {!cars.isLoading && listView === "fleet" && !hasCars && archivedCars.length > 0 && !search.trim() && (
        <div className="crm-empty-box">
          <p className="crm-empty-box__title">{t("cars.fleetEmptyArchived")}</p>
        </div>
      )}

      {!cars.isLoading && filteredCars.length === 0 && listView === "archive" && !search.trim() && (
        <div className="crm-empty-box">
          <p className="crm-empty-box__title">{t("cars.archiveEmpty")}</p>
        </div>
      )}

      {!cars.isLoading && filteredCars.length === 0 && (listSource.length > 0 || search.trim()) && listView === "fleet" && (
        <div className="crm-empty-box">
          <p className="crm-empty-box__title">{t("cars.noResults")}</p>
        </div>
      )}

      {!cars.isLoading && filteredCars.length === 0 && search.trim() && listView === "archive" && (
        <div className="crm-empty-box">
          <p className="crm-empty-box__title">{t("cars.noResults")}</p>
        </div>
      )}

      {filteredCars.length > 0 && (
        <div className="crm-car-list">
          {filteredCars.map((car) => (
            <SwipeToDelete
              key={car.id}
              className="crm-swipe-row--car"
              readOnly={readOnly}
              onPress={() => navigate(`/cars/${car.id}`)}
              onEdit={readOnly ? undefined : () => setEditCarId(car.id)}
              onDelete={() => del.mutate(car.id)}
            >
              <CarCard
                car={car}
                coverDocumentId={covers.data?.get(car.id)}
                needsAttention={attentionCarIds.has(car.id)}
                reminders={reminders.data}
                driverBalance={driverBalanceForCar(car, balanceByDriver)}
              />
            </SwipeToDelete>
          ))}
        </div>
      )}

      <FleetTrackerMapModal open={mapOpen} onClose={() => setMapOpen(false)} />

      <CarFormModal
        open={createOpen}
        mode="create"
        onClose={() => setCreateOpen(false)}
        onSaved={(car) => navigate(`/cars/${car.id}`)}
      />

      <CarFormModal
        open={editCarId !== null}
        mode="edit"
        car={editCar}
        onClose={() => setEditCarId(null)}
        onSaved={() => setEditCarId(null)}
        onDeleted={() => setEditCarId(null)}
      />
    </div>
  );
}
