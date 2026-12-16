import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Icon, type IconName } from "./crm";

export function BottomNav(_props: { isViewer: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  // Four tabs; each one also lights up for the pages that live inside it.
  const tabs: { id: string; label: string; icon: IconName; match: string[] }[] = [
    { id: "/cars", label: t("nav.fleet"), icon: "car-01", match: ["cars", "drivers"] },
    { id: "/finance", label: t("nav.money"), icon: "dollar-01", match: ["finance"] },
    { id: "/overview", label: t("nav.reports"), icon: "clipboard", match: ["overview", "reports", "stats"] },
    { id: "/more", label: t("nav.more"), icon: "menu-01", match: ["more", "documents", "reminders", "admin"] },
  ];

  const section = location.pathname.split("/")[1] ?? "";

  return (
    <div className="crm-bottom-nav-wrap">
      <nav className="crm-bottom-nav" aria-label="Main">
        <div className="crm-bottom-nav__brand" aria-hidden>
          Taxi <span>CRM</span>
        </div>
        {tabs.map((tab) => {
          const active = tab.match.includes(section);
          const color = active ? "var(--taxi-accent)" : "rgba(242, 243, 245, 0.72)";
          return (
            <button
              key={tab.id}
              type="button"
              className={`crm-bottom-nav__item${active ? " crm-bottom-nav__item--active" : ""}`}
              onClick={() => navigate(tab.id)}
            >
              <Icon name={tab.icon} size={24} color={color} />
              <span className="crm-bottom-nav__label">{tab.label}</span>
              <span className={`crm-bottom-nav__dot${active ? " crm-bottom-nav__dot--visible" : ""}`} />
            </button>
          );
        })}
      </nav>
    </div>
  );
}
