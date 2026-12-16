import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CarStatus } from "@taxi/shared";
import { useCars } from "../hooks";
import { FleetSwitch } from "./SectionSwitch";

/**
 * Desktop-only list of cars shown to the left of an open car card, so the
 * owner can jump between cars without going back to the list. Hidden on
 * phones by CSS.
 */
export function CarSideList(props: { activeId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cars = useCars();
  const list = useMemo(
    () =>
      (cars.data ?? [])
        .filter((car) => car.status !== CarStatus.SOLD || car.id === props.activeId)
        .sort((a, b) => a.plate.localeCompare(b.plate)),
    [cars.data, props.activeId],
  );

  return (
    <aside className="crm-car-side" aria-label={t("nav.cars")}>
      <FleetSwitch />
      <div className="crm-car-side__list">
        {list.map((car) => {
          const active = car.id === props.activeId;
          return (
            <button
              key={car.id}
              type="button"
              className={`crm-car-side__item${active ? " is-active" : ""}`}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                if (!active) navigate(`/cars/${car.id}`);
              }}
            >
              <span className="crm-car-side__plate">{car.plate}</span>
              <span className="crm-car-side__meta">
                {[car.make, car.model].filter(Boolean).join(" ") || "—"} · {t(`cars.${car.status}`)}
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
