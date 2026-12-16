import { useTranslation } from "react-i18next";
import { useTrackerSchedule } from "../hooks";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * Small ring on a car row: how much of the week has passed since the last
 * automatic GPS mileage pull, with the time left until the next one.
 */
export function TrackerSyncRing() {
  const { t } = useTranslation();
  const schedule = useTrackerSchedule(true);
  if (!schedule.data) return null;
  const next = new Date(schedule.data.nextSyncAt).getTime();
  const prev = new Date(schedule.data.previousSyncAt).getTime();
  const now = Date.now();
  const left = Math.max(0, next - now);
  const progress = Math.min(1, Math.max(0, (now - prev) / (next - prev)));
  const label =
    left >= DAY
      ? t("cars.trackerSyncDays", { count: Math.ceil(left / DAY) })
      : t("cars.trackerSyncHours", { count: Math.max(1, Math.ceil(left / HOUR)) });
  const r = 9;
  const c = 2 * Math.PI * r;
  const title = t("cars.trackerSyncIn", { time: label });

  return (
    <span className="crm-sync-ring" title={title} aria-label={title}>
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r={r} className="crm-sync-ring__track" />
        <circle
          cx="12"
          cy="12"
          r={r}
          className="crm-sync-ring__bar"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          transform="rotate(-90 12 12)"
        />
      </svg>
      <span className="crm-sync-ring__label">{label}</span>
    </span>
  );
}
