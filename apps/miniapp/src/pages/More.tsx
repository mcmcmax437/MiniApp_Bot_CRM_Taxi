import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useMe, useRequestBackup, useSetCurrency, useSetLocale } from "../hooks";
import { CURRENCY_OPTIONS } from "../currency";
import type { Currency } from "@taxi/shared";
import { ReminderSettingsCard } from "../components/ReminderSettingsCard";
import { useReadOnly } from "../readOnly";
import { Icon, SectionCard, type IconName } from "../components/crm";
import i18n from "../i18n";
import { LOCALE_OPTIONS, normalizeLocale, type AppLocale } from "../locales";
import { closeTelegramApp, showAlert } from "../telegram";

/**
 * "More" tab: rarely used sections (documents, reminders, admin) and all
 * account settings that used to live at the bottom of the dashboard.
 */
export function MorePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const backup = useRequestBackup();
  const me = useMe();
  const setLocale = useSetLocale();
  const setCurrency = useSetCurrency();

  const currentLocale =
    LOCALE_OPTIONS.find((o) => o.value === normalizeLocale(i18n.language))?.label ?? "English";
  const activeCurrency = me.data?.currency ?? "UAH";
  const currentCurrency =
    CURRENCY_OPTIONS.find((o) => o.value === activeCurrency)?.symbol ?? activeCurrency;

  const links: { to: string; title: string; hint: string; icon: IconName }[] = [
    { to: "/documents", title: t("nav.documents"), hint: t("more.documentsHint"), icon: "file-02" },
    { to: "/reminders", title: t("reminders.pageTitle"), hint: t("more.remindersHint"), icon: "notification-01" },
  ];
  if (!readOnly) {
    links.push({ to: "/admin", title: t("nav.admin"), hint: t("more.adminHint"), icon: "settings-01" });
  }

  return (
    <div className="crm-page">
      <div className="crm-page-head">
        <div className="crm-page-head__titles">
          <h2 className="crm-page-head__title">{t("nav.more")}</h2>
        </div>
      </div>

      <nav className="crm-more-links" aria-label={t("nav.more")}>
        {links.map((link) => (
          <button
            key={link.to}
            type="button"
            className="crm-more-link"
            onClick={() => navigate(link.to)}
          >
            <span className="crm-more-link__icon">
              <Icon name={link.icon} size={20} color="currentColor" />
            </span>
            <span className="crm-more-link__body">
              <span className="crm-more-link__title">{link.title}</span>
              <span className="crm-more-link__hint">{link.hint}</span>
            </span>
            <Icon name="arrow-right-01" size={18} color="currentColor" />
          </button>
        ))}
      </nav>

      {!readOnly ? <ReminderSettingsCard /> : null}

      {!readOnly ? (
        <SectionCard
          storageKey="fleet-backup"
          defaultOpen={false}
          title={t("settings.backupTitle")}
          subtitle={t("settings.backupHint")}
          icon={<Icon name="download-01" size={24} color="var(--taxi-text-muted)" />}
        >
          <button
            type="button"
            className="crm-btn-primary"
            disabled={backup.isPending}
            onClick={() => {
              backup.mutate(undefined, {
                onSuccess: () => showAlert(t("settings.backupSent")),
                onError: () => showAlert(t("settings.backupFailed")),
              });
            }}
          >
            <Icon name="download-01" size={18} color="currentColor" />
            <span>{backup.isPending ? t("common.loading") : t("settings.backupButton")}</span>
          </button>
        </SectionCard>
      ) : null}

      <SectionCard
        storageKey="language"
        defaultOpen={false}
        title={t("settings.language")}
        icon={<Icon name="globe" size={24} color="var(--taxi-text-muted)" />}
      >
        <label className="crm-language">
          <select
            className="crm-language__select"
            value={normalizeLocale(i18n.language)}
            onChange={(e) => {
              const v = e.target.value as AppLocale;
              void i18n.changeLanguage(v);
              localStorage.setItem("locale", v);
              setLocale.mutate(v);
            }}
          >
            {LOCALE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="crm-language__label">{currentLocale}</span>
          <Icon name="arrow-down-01" size={20} color="var(--taxi-text-muted)" />
        </label>
      </SectionCard>

      {!readOnly && !me.data?.isSuperAdmin ? (
        <>
          <SectionCard
            storageKey="currency"
            defaultOpen={false}
            title={t("settings.currency")}
            icon={<Icon name="dollar-01" size={24} color="var(--taxi-text-muted)" />}
          >
            <label className="crm-language">
              <select
                className="crm-language__select"
                value={activeCurrency}
                onChange={(e) => {
                  const v = e.target.value as Currency;
                  setCurrency.mutate(v);
                }}
              >
                {CURRENCY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {t(o.nameKey)} ({o.symbol})
                  </option>
                ))}
              </select>
              <span
                className="crm-language__label crm-currency-picker__value"
                aria-label={t(
                  CURRENCY_OPTIONS.find((o) => o.value === activeCurrency)?.nameKey ?? "currency.UAH",
                )}
              >
                {currentCurrency}
              </span>
              <Icon name="arrow-down-01" size={20} color="var(--taxi-text-muted)" />
            </label>
          </SectionCard>

          <SectionCard
            storageKey="logout"
            defaultOpen={false}
            title={t("settings.account")}
            icon={<Icon name="user" size={24} color="var(--taxi-text-muted)" />}
          >
            <p className="crm-form-hint">{t("settings.logoutHint")}</p>
            <button
              type="button"
              className="crm-btn-outline crm-logout-btn"
              onClick={() => closeTelegramApp()}
            >
              {t("settings.logout")}
            </button>
          </SectionCard>
        </>
      ) : null}
    </div>
  );
}
