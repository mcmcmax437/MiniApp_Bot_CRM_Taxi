import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AgreementStatus,
  CarStatus,
  RentPeriod,
  type RentalCompany,
  agreementDriverDisplayName,
  inferAgreementStatus,
  validateAgreementDates,
} from "@taxi/shared";
import { confirmAction, showAlert } from "../../telegram";
import {
  useAgreements,
  useCars,
  useCarCoverPhotos,
  useDrivers,
  useCreateAgreement,
  useUpdateAgreement,
  useEndAgreement,
} from "../../hooks";
import type { Agreement, Car } from "../../types";
import {
  Modal,
  Field,
  DateInput,
  SelectInput,
  SearchableSelect,
  TextInput,
  FormActions,
  formatDate,
  MoneyNumberInput,
  todayInput,
} from "../ui";
import { Icon } from "../crm";
import { CompanyPick } from "../CompanyTag";
import {
  FinanceAddButton,
  FinanceStatCard,
  FinanceStatsRow,
  FinanceEmptyState,
  FinanceList,
} from "./FinanceUi";
import { CarDriverHistoryModal } from "./CarDriverHistoryModal";
import { FleetCarCard } from "./FleetCarCard";
import { FleetTimelineCard } from "../reports/FleetTimelineCard";
import { useReadOnly } from "../../readOnly";
import {
  findAgreementDateConflict,
  rentalOverlapMessage,
  agreementDateValidationMessage,
  agreementApiErrorMessage,
} from "../../agreementOverlap";
import { ApiError } from "../../api";

type AssignFormField = "driver" | "car" | "company" | "rentAmount" | "startDate";

function scrollToFirstFieldError() {
  requestAnimationFrame(() => {
    document.querySelector(".crm-field--error")?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  });
}

export function FleetTab() {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const agreements = useAgreements();
  const cars = useCars();
  const covers = useCarCoverPhotos();
  const drivers = useDrivers();
  const create = useCreateAgreement();
  const update = useUpdateAgreement();
  const end = useEndAgreement();

  const [search, setSearch] = useState("");
  const [listView, setListView] = useState<"fleet" | "archive">("fleet");
  const [open, setOpen] = useState(false);
  const [lockedCarId, setLockedCarId] = useState<string | null>(null);
  const [historyCar, setHistoryCar] = useState<Car | null>(null);
  const [form, setForm] = useState({
    useTemporaryDriver: false,
    driverId: "",
    temporaryDriverName: "",
    carId: "",
    company: "" as RentalCompany | "",
    startDate: todayInput(),
    endDate: "",
    rentAmount: "" as number | "",
    depositAmount: "" as number | "",
    period: RentPeriod.DAILY as RentPeriod,
    paysCash: false,
  });
  const [fieldErrors, setFieldErrors] = useState<Set<AssignFormField>>(new Set());

  const active = useMemo(
    () => (agreements.data ?? []).filter((a) => a.status === AgreementStatus.ACTIVE),
    [agreements.data],
  );

  const activeByCarId = useMemo(() => new Map(active.map((a) => [a.carId, a])), [active]);

  const historyByCarId = useMemo(() => {
    const map = new Map<string, Agreement[]>();
    for (const agreement of agreements.data ?? []) {
      const list = map.get(agreement.carId) ?? [];
      list.push(agreement);
      map.set(agreement.carId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
    }
    return map;
  }, [agreements.data]);

  const unsoldCars = useMemo(
    () => (cars.data ?? []).filter((c) => c.status !== CarStatus.SOLD),
    [cars.data],
  );
  const soldCars = useMemo(
    () => (cars.data ?? []).filter((c) => c.status === CarStatus.SOLD),
    [cars.data],
  );
  const availableCars = useMemo(
    () => unsoldCars.filter((c) => !activeByCarId.has(c.id)),
    [unsoldCars, activeByCarId],
  );
  const isHistoricalAssign =
    lockedCarId != null ||
    (Boolean(form.endDate.trim()) && form.endDate.trim() < form.startDate);
  const assignCarOptions = useMemo(() => {
    const base = isHistoricalAssign ? unsoldCars : availableCars;
    const selected = form.carId ? base.find((c) => c.id === form.carId) : undefined;
    const list =
      selected || !form.carId
        ? base
        : [...base, ...(cars.data ?? []).filter((c) => c.id === form.carId)];
    return list.map((c) => ({ value: c.id, label: c.plate }));
  }, [isHistoricalAssign, unsoldCars, availableCars, form.carId]);
  const lockedCar = lockedCarId ? cars.data?.find((c) => c.id === lockedCarId) : undefined;

  function matchesFleetSearch(car: Car, agreement: Agreement | undefined, query: string) {
    if (!query) return true;
    const hay = [
      car.plate,
      car.make,
      car.model,
      agreement ? agreementDriverDisplayName(agreement) : "",
      agreement ? agreement.temporaryDriverName : "",
      agreement?.company ?? "",
      agreement ? formatDate(agreement.startDate) : "",
      car.saleDate ? formatDate(car.saleDate) : "",
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(query);
  }

  const fleetRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unsoldCars
      .map((car) => ({ car, agreement: activeByCarId.get(car.id) }))
      .filter(({ car, agreement }) => matchesFleetSearch(car, agreement, q))
      .sort((a, b) => {
        if (a.agreement && !b.agreement) return -1;
        if (!a.agreement && b.agreement) return 1;
        return a.car.plate.localeCompare(b.car.plate);
      });
  }, [unsoldCars, activeByCarId, search]);

  const archiveRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return soldCars
      .map((car) => ({ car, agreement: historyByCarId.get(car.id)?.[0] }))
      .filter(({ car, agreement }) => matchesFleetSearch(car, agreement, q))
      .sort((a, b) => {
        const ad = a.car.saleDate ?? "";
        const bd = b.car.saleDate ?? "";
        if (ad !== bd) return bd.localeCompare(ad);
        return a.car.plate.localeCompare(b.car.plate);
      });
  }, [soldCars, historyByCarId, search]);

  const shownRows = listView === "archive" ? archiveRows : fleetRows;

  function openAssign(carId = "", options?: { historical?: boolean }) {
    const historical = Boolean(options?.historical && carId);
    const noDrivers = (drivers.data?.length ?? 0) === 0;
    setLockedCarId(historical ? carId : null);
    setForm({
      useTemporaryDriver: noDrivers,
      driverId: drivers.data?.[0]?.id ?? "",
      temporaryDriverName: "",
      carId: carId || (availableCars[0]?.id ?? unsoldCars[0]?.id ?? ""),
      company: "",
      startDate: todayInput(),
      endDate: "",
      rentAmount: "",
      depositAmount: "",
      period: RentPeriod.DAILY,
      paysCash: false,
    });
    setFieldErrors(new Set());
    setOpen(true);
  }

  function closeAssign() {
    setOpen(false);
    setLockedCarId(null);
    setFieldErrors(new Set());
  }

  function patchForm(patch: Partial<typeof form>) {
    setForm((prev) => ({ ...prev, ...patch }));
    if (fieldErrors.size === 0) return;
    setFieldErrors((prev) => {
      const next = new Set(prev);
      if (
        "useTemporaryDriver" in patch ||
        "driverId" in patch ||
        "temporaryDriverName" in patch
      ) {
        next.delete("driver");
      }
      if ("carId" in patch) next.delete("car");
      if ("company" in patch) next.delete("company");
      if ("rentAmount" in patch) next.delete("rentAmount");
      if ("startDate" in patch) next.delete("startDate");
      return next;
    });
  }

  function collectAssignErrors(): Set<AssignFormField> {
    const errors = new Set<AssignFormField>();
    const hasDriver = !form.useTemporaryDriver && Boolean(form.driverId);
    const hasTemp = form.useTemporaryDriver && Boolean(form.temporaryDriverName.trim());
    if (!hasDriver && !hasTemp) errors.add("driver");
    if (!form.carId) errors.add("car");
    if (!form.company) errors.add("company");
    if (form.rentAmount === "") errors.add("rentAmount");
    if (!form.startDate.trim()) errors.add("startDate");
    return errors;
  }

  function fieldInvalid(name: AssignFormField): boolean {
    return fieldErrors.has(name);
  }

  function submit() {
    const errors = collectAssignErrors();
    if (errors.size > 0) {
      setFieldErrors(errors);
      scrollToFirstFieldError();
      return;
    }
    const hasTemp = form.useTemporaryDriver && Boolean(form.temporaryDriverName.trim());
    const endDate = form.endDate.trim();
    const asOf = todayInput();
    const dateCheck = validateAgreementDates(form.startDate, endDate || null, {
      requireEndDate: Boolean(lockedCarId),
      asOf,
    });
    if (!dateCheck.ok) {
      showAlert(agreementDateValidationMessage(dateCheck, t));
      return;
    }
    if (!endDate && activeByCarId.has(form.carId)) {
      showAlert(t("fleet.noAvailableCars"));
      return;
    }

    const status = inferAgreementStatus(endDate || null, asOf);
    const conflict = findAgreementDateConflict(
      {
        carId: form.carId,
        startDate: form.startDate,
        endDate: endDate || null,
        status,
      },
      agreements.data ?? [],
    );
    if (conflict) {
      showAlert(rentalOverlapMessage(conflict, t, formatDate));
      return;
    }
    if (!form.company) return;

    create.mutate(
      {
        ...(hasTemp
          ? { temporaryDriverName: form.temporaryDriverName.trim(), driverId: null }
          : { driverId: form.driverId, temporaryDriverName: null }),
        carId: form.carId,
        company: form.company,
        rentAmount: form.rentAmount,
        depositAmount: form.depositAmount === "" ? 0 : form.depositAmount,
        period: form.period,
        paysCash: form.paysCash,
        startDate: form.startDate,
        ...(endDate ? { endDate, status } : {}),
      },
      {
        onSuccess: () => closeAssign(),
        onError: (err) => {
          if (err instanceof ApiError) {
            if (err.code === "rental_overlap") {
              showAlert(t("fleet.rentalOverlap"));
            } else {
              showAlert(agreementApiErrorMessage(err.code, t));
            }
          }
        },
      },
    );
  }

  function assignBlockedReason(): string | undefined {
    return undefined;
  }

  function handleAssign(carId = "") {
    const blocked = assignBlockedReason();
    if (blocked) {
      showAlert(blocked);
      return;
    }
    openAssign(carId);
  }

  function carSubtitle(car: Car): string {
    return [car.make, car.model, car.year].filter(Boolean).join(" ");
  }

  return (
    <>
      {!readOnly ? (
        <FinanceAddButton
          label={t("fleet.assignCar")}
          onClick={() => openAssign()}
          blockedReason={assignBlockedReason()}
        />
      ) : null}

      <FinanceStatsRow>
        <FinanceStatCard
          title={t("fleet.activeRentals")}
          value={String(active.length)}
          subtitle={t("fleet.onTheRoad")}
          tone="green"
          icon={<Icon name="car-01" size={16} color="currentColor" />}
        />
        <FinanceStatCard
          title={t("fleet.availableCars")}
          value={String(availableCars.length)}
          subtitle={t("fleet.readyToAssign")}
          tone="blue"
          icon={<Icon name="garage" size={16} color="currentColor" />}
        />
      </FinanceStatsRow>

      <FleetTimelineCard />

      <div className="crm-search-row crm-fleet-search">
        <label className="crm-search-input">
          <Icon name="search-01" size={20} color="rgba(242, 243, 245, 0.45)" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("fleet.searchPlaceholder")}
          />
        </label>
      </div>

      {!cars.isLoading && (unsoldCars.length > 0 || soldCars.length > 0) ? (
        <div className="crm-car-archive-toggle" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={listView === "fleet"}
            className={listView === "fleet" ? "is-active" : undefined}
            onClick={() => setListView("fleet")}
          >
            {t("cars.fleetList")}
            <span>{unsoldCars.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listView === "archive"}
            className={listView === "archive" ? "is-active" : undefined}
            onClick={() => setListView("archive")}
          >
            {t("cars.archive")}
            <span>{soldCars.length}</span>
          </button>
        </div>
      ) : null}

      <h3 className="crm-fleet-section-title">
        {listView === "archive" ? t("cars.archive") : t("fleet.allCarsTitle")}
      </h3>
      <p className="crm-fleet-section-hint">
        {listView === "archive" ? t("fleet.archiveHint") : t("fleet.allCarsHint")}
      </p>

      {!cars.isLoading && shownRows.length === 0 ? (
        <FinanceEmptyState
          title={t("common.empty")}
          description={listView === "archive" ? t("cars.archiveEmpty") : t("fleet.emptyDesc")}
          actionLabel={readOnly || listView === "archive" ? undefined : t("fleet.assignCar")}
          onAction={readOnly || listView === "archive" ? undefined : () => handleAssign()}
        />
      ) : (
        <FinanceList loading={cars.isLoading || agreements.isLoading} className="crm-fleet-list">
          {shownRows.map(({ car, agreement }) => (
            <FleetCarCard
              key={car.id}
              car={car}
              agreement={agreement}
              archived={listView === "archive"}
              coverDocumentId={covers.data?.get(car.id)}
              readOnly={readOnly}
              ending={end.isPending}
              onOpenHistory={() => setHistoryCar(car)}
              onAssign={() => handleAssign(car.id)}
              onToggleCash={
                agreement && listView === "fleet"
                  ? () =>
                      update.mutate({
                        id: agreement.id,
                        body: { paysCash: !agreement.paysCash },
                      })
                  : undefined
              }
              onReturn={() => {
                if (!agreement || listView === "archive") return;
                void confirmAction(t("fleet.endConfirm"), t("common.delete"), t("common.cancel")).then(
                  (ok) => {
                    if (ok) end.mutate(agreement.id);
                  },
                );
              }}
            />
          ))}
        </FinanceList>
      )}

      <CarDriverHistoryModal
        open={historyCar != null}
        carPlate={historyCar?.plate ?? ""}
        carSubtitle={historyCar ? carSubtitle(historyCar) : undefined}
        history={historyCar ? (historyByCarId.get(historyCar.id) ?? []) : []}
        readOnly={readOnly}
        onClose={() => setHistoryCar(null)}
        onAddPast={
          historyCar
            ? () => {
                const carId = historyCar.id;
                setHistoryCar(null);
                openAssign(carId, { historical: true });
              }
            : undefined
        }
      />

      <Modal
        open={open}
        title={lockedCarId ? t("fleet.addPastRental") : t("fleet.assignCar")}
        onClose={closeAssign}
        footer={<FormActions onCancel={closeAssign} onSave={submit} saving={create.isPending} />}
      >
        <Field
          label={t("finance.driver")}
          invalid={fieldInvalid("driver")}
          errorMessage={fieldInvalid("driver") ? t("fleet.driverOrTempRequired") : undefined}
        >
          <div className="crm-fleet-driver-mode">
            <button
              type="button"
              className={`crm-fleet-driver-mode__btn${!form.useTemporaryDriver ? " crm-fleet-driver-mode__btn--active" : ""}`}
              onClick={() => patchForm({ useTemporaryDriver: false })}
            >
              {t("fleet.registeredDriver")}
            </button>
            <button
              type="button"
              className={`crm-fleet-driver-mode__btn${form.useTemporaryDriver ? " crm-fleet-driver-mode__btn--active" : ""}`}
              onClick={() =>
                patchForm({
                  useTemporaryDriver: true,
                  driverId: "",
                })
              }
            >
              {t("fleet.temporaryDriver")}
            </button>
          </div>
          {form.useTemporaryDriver ? (
            <>
              <TextInput
                value={form.temporaryDriverName}
                placeholder={t("fleet.temporaryDriverPlaceholder")}
                invalid={fieldInvalid("driver")}
                onChange={(v) => patchForm({ temporaryDriverName: v })}
              />
              <p className="crm-form-hint">{t("fleet.temporaryDriverHint")}</p>
            </>
          ) : (drivers.data?.length ?? 0) > 0 ? (
            <SearchableSelect
              value={form.driverId}
              onChange={(v) => patchForm({ driverId: v })}
              options={(drivers.data ?? []).map((d) => ({ value: d.id, label: d.fullName }))}
              placeholder={t("common.searchToFilter")}
              invalid={fieldInvalid("driver")}
            />
          ) : (
            <p className="crm-form-hint">{t("fleet.noDriversUseTemporary")}</p>
          )}
        </Field>
        {lockedCar ? (
          <Field label={t("finance.car")}>
            <div className="crm-form-readonly">{lockedCar.plate}</div>
          </Field>
        ) : (
          <Field
            label={t("finance.car")}
            invalid={fieldInvalid("car")}
            errorMessage={fieldInvalid("car") ? t("common.requiredField") : undefined}
          >
            <SearchableSelect
              value={form.carId}
              onChange={(v) => patchForm({ carId: v })}
              options={assignCarOptions}
              placeholder={t("common.searchToFilter")}
              invalid={fieldInvalid("car")}
            />
          </Field>
        )}
        <Field
          label={t("fleet.company")}
          invalid={fieldInvalid("company")}
          errorMessage={fieldInvalid("company") ? t("fleet.companyRequired") : undefined}
        >
          <CompanyPick
            value={form.company}
            label={t("fleet.company")}
            onChange={(company) => patchForm({ company })}
          />
          <p className="crm-form-hint">{t("fleet.companyHint")}</p>
        </Field>
        <Field
          label={t("drivers.startDate")}
          invalid={fieldInvalid("startDate")}
          errorMessage={fieldInvalid("startDate") ? t("common.requiredField") : undefined}
        >
          <DateInput
            value={form.startDate}
            invalid={fieldInvalid("startDate")}
            onChange={(v) => patchForm({ startDate: v })}
          />
        </Field>
        <Field label={t("drivers.endDate")}>
          <DateInput
            value={form.endDate}
            clearable
            min={form.startDate}
            onChange={(v) => patchForm({ endDate: v })}
          />
        </Field>
        <p className="crm-form-hint">{t("fleet.endDateHint")}</p>
        <Field
          label={t("drivers.rentAmount")}
          invalid={fieldInvalid("rentAmount")}
          errorMessage={fieldInvalid("rentAmount") ? t("common.requiredField") : undefined}
        >
          <MoneyNumberInput
            value={form.rentAmount}
            invalid={fieldInvalid("rentAmount")}
            onChange={(v) => patchForm({ rentAmount: v })}
          />
        </Field>
        <Field label={t("drivers.deposit")}>
          <MoneyNumberInput
            value={form.depositAmount}
            onChange={(v) => patchForm({ depositAmount: v })}
          />
        </Field>
        <Field label={t("drivers.period")}>
          <SelectInput
            value={form.period}
            onChange={(v) => patchForm({ period: v })}
            options={Object.values(RentPeriod).map((p) => ({ value: p, label: t(`drivers.${p}`) }))}
          />
        </Field>
        <label className="crm-checkbox-field">
          <input
            type="checkbox"
            checked={form.paysCash}
            onChange={(e) => patchForm({ paysCash: e.target.checked })}
          />
          <span>{t("fleet.paysCash")}</span>
        </label>
        <p className="crm-form-hint">{t("fleet.paysCashHint")}</p>
      </Modal>
    </>
  );
}
