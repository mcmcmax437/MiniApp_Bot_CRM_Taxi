import { useTranslation } from "react-i18next";
import { CarStatus } from "@taxi/shared";
import type { ReminderItem } from "@taxi/shared";
import type { Car } from "../types";
import { formatDate, formatMoney } from "./ui";
import { Icon } from "./crm";
import { DocumentThumbnail } from "./DocumentThumbnail";
import { CarAttentionMark } from "./CarAttentionMark";
import { TrackerSyncRing } from "./TrackerSyncRing";
import { expiryUrgency } from "../utils/expiryUrgency";

const statusClass: Record<CarStatus, string> = {
  [CarStatus.AVAILABLE]: "crm-car-status--available",
  [CarStatus.RENTED]: "crm-car-status--rented",
  [CarStatus.MAINTENANCE]: "crm-car-status--maintenance",
  [CarStatus.INACTIVE]: "crm-car-status--inactive",
  [CarStatus.SOLD]: "crm-car-status--sold",
};

/**
 * One car in the fleet list, as a compact row: photo, plate, model, who is
 * driving it and that driver's balance, plus the two expiry dates as small
 * chips. Tapping opens the car card where every action lives.
 */
export function CarCard(props: {
  car: Car;
  coverDocumentId?: string;
  needsAttention?: boolean;
  reminders?: ReminderItem[];
  /** Balance of the driver currently renting the car (positive = owes). */
  driverBalance?: number;
}) {
  const { t } = useTranslation();
  const { car } = props;
  const subtitle = [car.make, car.model, car.year].filter(Boolean).join(" ");
  const agreement = car.agreements?.find((a) => a.driver?.fullName || a.temporaryDriverName);
  const driverName = agreement?.driver?.fullName ?? agreement?.temporaryDriverName ?? null;
  const sold = car.status === CarStatus.SOLD;
  const balance = props.driverBalance;
  const balanceTone =
    balance == null || balance === 0 ? "zero" : balance > 0 ? "debt" : "credit";

  return (
    <div className="crm-car-row">
      <div className="crm-car-row__thumb">
        {props.coverDocumentId ? (
          <DocumentThumbnail documentId={props.coverDocumentId} alt={subtitle || car.plate} className="crm-car-card__photo" />
        ) : (
          <Icon name="car-01" size={26} color="rgba(242, 243, 245, 0.45)" />
        )}
      </div>

      <div className="crm-car-row__body">
        <div className="crm-car-row__title">
          <span className="crm-car-row__plate">{car.plate}</span>
          {props.needsAttention ? <CarAttentionMark carId={car.id} reminders={props.reminders} /> : null}
          {subtitle ? <span className="crm-car-row__model">{subtitle}</span> : null}
          {!sold && car.trackerLogin ? <TrackerSyncRing /> : null}
        </div>
        <div className="crm-car-row__driver">
          <span className={`crm-car-row__dot ${statusClass[car.status]}`} aria-hidden />
          <span>{driverName ? `${driverName} · ${t(`cars.${car.status}`)}` : t(`cars.${car.status}`)}</span>
        </div>
        <div className="crm-car-row__dates">
          {sold ? (
            <>
              <DateChip label={t("cars.salePrice")} value={car.salePrice != null ? formatMoney(car.salePrice) : "—"} />
              <DateChip label={t("cars.saleDate")} value={formatDate(car.saleDate)} />
            </>
          ) : (
            <>
              <DateChip label={t("cars.insurance")} value={formatDate(car.insuranceExpiry)} rawDate={car.insuranceExpiry} />
              <DateChip label={t("cars.inspection")} value={formatDate(car.inspectionExpiry)} rawDate={car.inspectionExpiry} />
            </>
          )}
        </div>
      </div>

      {driverName && balance != null ? (
        <div className="crm-car-row__money">
          <span className={`crm-car-row__balance crm-car-row__balance--${balanceTone}`}>{formatMoney(balance)}</span>
          <span className="crm-car-row__balance-label">{t("drivers.balance")}</span>
        </div>
      ) : null}
    </div>
  );
}

function DateChip(props: { label: string; value: string; rawDate?: string | null }) {
  const urgency = props.rawDate !== undefined ? expiryUrgency(props.rawDate) : "unknown";
  return (
    <span className={`crm-car-row__chip crm-car-row__chip--${urgency}`}>
      {props.label} <b>{props.value}</b>
    </span>
  );
}

export function CarsEmptyState(props: { onAdd: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="crm-car-empty">
      <div className="crm-car-empty__icon">
        <Icon name="car-01" size={72} color="rgba(242, 243, 245, 0.85)" />
        <span className="crm-car-empty__plus">+</span>
      </div>
      <h3 className="crm-car-empty__title">{t("cars.noCarsYet")}</h3>
      <p className="crm-car-empty__subtitle">{t("cars.addFirstCar")}</p>
      <button type="button" className="crm-btn-primary" onClick={props.onAdd}>
        <Icon name="add-01" size={18} color="currentColor" />
        <span>{t("cars.addCar")}</span>
      </button>
    </div>
  );
}
