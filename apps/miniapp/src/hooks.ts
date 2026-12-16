import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, apiUpload, fetchFleetTrackerLocations } from "./api";
import type {
  MeResponse,
  DriverBalance,
  DriverBalanceBreakdown,
  DriverIncomeReport,
  PartnerSettlementReport,
  ReportSummary,
  ReminderItem,
} from "@taxi/shared";
import type {
  Agreement,
  Car,
  Driver,
  Expense,
  Fine,
  Shift,
  DocumentItem,
  OwnerRow,
  Payment,
  TrackerLocation,
  FleetTrackerProgress,
  FleetMember,
} from "./types";
import { isCarGalleryPhoto } from "./components/documentUtils";
import { setAppCurrency } from "./currency";
import type { Currency } from "@taxi/shared";

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: () => apiFetch<MeResponse>("/me") });
}

export function useSetLocale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (locale: string) =>
      apiFetch("/me/locale", { method: "PATCH", body: { locale } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useSetCurrency() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (currency: string) =>
      apiFetch<{ currency: string }>("/me/currency", { method: "PATCH", body: { currency } }),
    onSuccess: (data) => {
      setAppCurrency(data.currency as Currency);
      localStorage.setItem("currency", data.currency);
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

// --- Cars -------------------------------------------------------------------
export function useCars() {
  return useQuery({ queryKey: ["cars"], queryFn: () => apiFetch<Car[]>("/cars") });
}

export function useCar(id: string | undefined) {
  return useQuery({
    queryKey: ["cars", id],
    queryFn: () => apiFetch<Car>(`/cars/${id}`),
    enabled: Boolean(id),
  });
}
export function useSaveCar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; data: Record<string, unknown> }) =>
      input.id
        ? apiFetch<Car>(`/cars/${input.id}`, { method: "PATCH", body: input.data })
        : apiFetch<Car>("/cars", { method: "POST", body: input.data }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["cars"] });
      if (vars.id) void qc.invalidateQueries({ queryKey: ["cars", vars.id] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["documents"] });
      // Purchase price / split payments write CAR_PURCHASE expense rows.
      void qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}
export function useSellCar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; data: Record<string, unknown> }) =>
      apiFetch<Car>(`/cars/${input.id}/sell`, { method: "POST", body: input.data }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["cars", vars.id] });
      void qc.invalidateQueries({ queryKey: ["payments"] });
      void qc.invalidateQueries({ queryKey: ["agreements"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
      void qc.invalidateQueries({ queryKey: ["reports"] });
    },
  });
}
export function useUpdateCarSale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; data: Record<string, unknown> }) =>
      apiFetch<Car>(`/cars/${input.id}/sale`, { method: "PATCH", body: input.data }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["cars", vars.id] });
      void qc.invalidateQueries({ queryKey: ["payments"] });
      void qc.invalidateQueries({ queryKey: ["reports"] });
    },
  });
}
export function useDeleteCar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/cars/${id}`, { method: "DELETE" }),
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.removeQueries({ queryKey: ["cars", id] });
      void qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}

export function useTrackerLocation(carId: string | undefined, enabled: boolean) {
  // When the user taps refresh we force a live read, bypassing the backend cache.
  const forceRef = useRef(false);
  const query = useQuery({
    queryKey: ["cars", carId, "tracker-location"],
    queryFn: () => {
      const force = forceRef.current;
      forceRef.current = false;
      return apiFetch<TrackerLocation>(
        `/cars/${carId}/tracker/location${force ? "?refresh=1" : ""}`,
      );
    },
    enabled: Boolean(carId) && enabled,
    refetchInterval: enabled ? 30_000 : false,
    retry: false,
    staleTime: 15_000,
  });
  const refresh = () => {
    forceRef.current = true;
    return query.refetch();
  };
  return { ...query, refresh };
}

export function useFleetTrackerLocations(enabled: boolean) {
  const forceRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<FleetTrackerProgress | null>(null);

  useEffect(() => {
    if (enabled) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setProgress(null);
  }, [enabled]);

  const query = useQuery({
    queryKey: ["cars", "tracker-locations"],
    queryFn: async () => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setProgress({ done: 0, total: 0, cars: [] });
      const force = forceRef.current;
      forceRef.current = false;
      try {
        return await fetchFleetTrackerLocations({
          force,
          signal: ac.signal,
          onProgress: setProgress,
        });
      } catch (err) {
        if (ac.signal.aborted) throw err;
        setProgress(null);
        throw err;
      }
    },
    enabled,
    retry: false,
    staleTime: 15_000,
  });
  const refresh = () => {
    forceRef.current = true;
    return query.refetch();
  };
  return { ...query, progress, refresh };
}

// --- Drivers ----------------------------------------------------------------
export function useDrivers() {
  return useQuery({ queryKey: ["drivers"], queryFn: () => apiFetch<Driver[]>("/drivers") });
}
export function useDriver(id: string | undefined) {
  return useQuery({
    queryKey: ["drivers", id],
    queryFn: () => apiFetch<Driver>(`/drivers/${id}`),
    enabled: Boolean(id),
  });
}
export function useSaveDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; data: Record<string, unknown> }) =>
      input.id
        ? apiFetch(`/drivers/${input.id}`, { method: "PATCH", body: input.data })
        : apiFetch("/drivers", { method: "POST", body: input.data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["drivers"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}
export function useDeleteDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/drivers/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["drivers"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

// --- Agreements -------------------------------------------------------------
export function useAgreements(params?: { driverId?: string; carId?: string; status?: string }) {
  return useQuery({
    queryKey: ["agreements", params],
    queryFn: () => apiFetch<Agreement[]>("/agreements", { query: params }),
  });
}
export function useCreateAgreement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      apiFetch("/agreements", { method: "POST", body: data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agreements"] });
      void qc.invalidateQueries({ queryKey: ["drivers"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}
export function useUpdateAgreement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; body: Record<string, unknown> }) =>
      apiFetch(`/agreements/${input.id}`, { method: "PATCH", body: input.body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agreements"] });
      void qc.invalidateQueries({ queryKey: ["drivers"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}
export function useEndAgreement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/agreements/${id}/end`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agreements"] });
      void qc.invalidateQueries({ queryKey: ["drivers"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}
export function useDeleteAgreement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/agreements/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agreements"] });
      void qc.invalidateQueries({ queryKey: ["drivers"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

// --- Payments ---------------------------------------------------------------
export function usePayments() {
  return useQuery({ queryKey: ["payments"], queryFn: () => apiFetch<Payment[]>("/payments") });
}
export function useSavePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; data: Record<string, unknown> }) =>
      input.id
        ? apiFetch(`/payments/${input.id}`, { method: "PATCH", body: input.data })
        : apiFetch("/payments", { method: "POST", body: input.data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["payments"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
      void qc.invalidateQueries({ queryKey: ["report"] });
    },
  });
}
export function useDeletePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/payments/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["payments"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
      void qc.invalidateQueries({ queryKey: ["report"] });
    },
  });
}

// --- Expenses ---------------------------------------------------------------
export function useExpenses() {
  return useQuery({ queryKey: ["expenses"], queryFn: () => apiFetch<Expense[]>("/expenses") });
}
export function useSaveExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; data: Record<string, unknown> }) =>
      input.id
        ? apiFetch(`/expenses/${input.id}`, { method: "PATCH", body: input.data })
        : apiFetch("/expenses", { method: "POST", body: input.data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["report"] });
    },
  });
}
export function useDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/expenses/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["report"] });
    },
  });
}

// --- Balances / reports / reminders ----------------------------------------
export function useBalances() {
  return useQuery({
    queryKey: ["balances"],
    queryFn: () => apiFetch<DriverBalance[]>("/balances"),
  });
}

/**
 * Detailed balance breakdown for the Driver Balance Breakdown modal.
 * The server is the single source of truth — the modal must show the
 * same numbers as `useBalances()` so the driver card and the modal
 * don't disagree after a fresh agreement or payment was just recorded.
 */
export function useDriverBalanceBreakdown(driverId: string | null | undefined) {
  return useQuery({
    queryKey: ["drivers", driverId, "balance-breakdown"],
    queryFn: () =>
      apiFetch<DriverBalanceBreakdown>(`/drivers/${driverId}/balance/breakdown`),
    enabled: Boolean(driverId),
    // Cached for a couple of seconds so opening the modal right after
    // the drivers list rendered doesn't trigger a second network call,
    // but the per-driver query key means it refreshes whenever the
    // [balances] cache is invalidated by a payment / agreement change.
    staleTime: 5_000,
  });
}
export function useReport(from?: string, to?: string) {
  return useQuery({
    queryKey: ["report", from, to],
    queryFn: () => apiFetch<ReportSummary>("/reports/summary", { query: { from, to } }),
  });
}
export function useDriverIncomeReport(from?: string, to?: string) {
  return useQuery({
    queryKey: ["report", "driver-income", from, to],
    queryFn: () =>
      apiFetch<DriverIncomeReport>("/reports/driver-income", { query: { from, to } }),
    enabled: Boolean(from && to),
  });
}
export function usePartnerSettlementReport(from?: string, to?: string) {
  return useQuery({
    queryKey: ["report", "partner-settlement", from, to],
    queryFn: () =>
      apiFetch<PartnerSettlementReport>("/reports/partner-settlement", { query: { from, to } }),
    enabled: Boolean(from && to),
  });
}
export function useReminders() {
  return useQuery({
    queryKey: ["reminders"],
    queryFn: () => apiFetch<ReminderItem[]>("/reminders"),
  });
}

// --- Fines ------------------------------------------------------------------
export function useFines() {
  return useQuery({ queryKey: ["fines"], queryFn: () => apiFetch<Fine[]>("/fines") });
}
export function useSaveFine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; data: Record<string, unknown> }) =>
      input.id
        ? apiFetch(`/fines/${input.id}`, { method: "PATCH", body: input.data })
        : apiFetch("/fines", { method: "POST", body: input.data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["fines"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}
export function useDeleteFine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/fines/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["fines"] });
      void qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

// --- Shifts -----------------------------------------------------------------
export function useShifts() {
  return useQuery({ queryKey: ["shifts"], queryFn: () => apiFetch<Shift[]>("/shifts") });
}
export function useSaveShift() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; data: Record<string, unknown> }) =>
      input.id
        ? apiFetch(`/shifts/${input.id}`, { method: "PATCH", body: input.data })
        : apiFetch("/shifts", { method: "POST", body: input.data }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["shifts"] }),
  });
}
export function useDeleteShift() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/shifts/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["shifts"] }),
  });
}

// --- Car tracking -----------------------------------------------------------
export function useMaintenanceRules(carId: string | undefined) {
  return useQuery({
    queryKey: ["maintenance-rules", carId],
    queryFn: () => apiFetch<import("./types.js").MaintenanceRule[]>("/maintenance-rules", { query: { carId } }),
    enabled: Boolean(carId),
  });
}
export function useCreateMaintenanceRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      apiFetch("/maintenance-rules", { method: "POST", body: data }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["maintenance-rules"] }),
  });
}
export function useDeleteMaintenanceRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/maintenance-rules/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["maintenance-rules"] }),
  });
}
export function useMaintenanceRecords(carId: string | undefined) {
  return useQuery({
    queryKey: ["maintenance-records", carId],
    queryFn: () =>
      apiFetch<import("./types.js").MaintenanceRecord[]>("/maintenance-records", { query: { carId } }),
    enabled: Boolean(carId),
  });
}
export function useCompleteMaintenance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      apiFetch("/maintenance-records", { method: "POST", body: data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["maintenance-records"] });
      void qc.invalidateQueries({ queryKey: ["maintenance-rules"] });
      void qc.invalidateQueries({ queryKey: ["mileage"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}
export function useCarDocuments(carId: string | undefined) {
  return useQuery({
    queryKey: ["car-documents", carId],
    queryFn: () => apiFetch<import("./types.js").CarDocument[]>("/car-documents", { query: { carId } }),
    enabled: Boolean(carId),
  });
}
export function useSaveCarDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; data: Record<string, unknown> }) =>
      input.id
        ? apiFetch(`/car-documents/${input.id}`, { method: "PATCH", body: input.data })
        : apiFetch("/car-documents", { method: "POST", body: input.data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["car-documents"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}
export function useDeleteCarDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/car-documents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["car-documents"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}
export function useMileageLogs(carId: string | undefined) {
  return useQuery({
    queryKey: ["mileage", carId],
    queryFn: () => apiFetch<import("./types.js").MileageLog[]>("/mileage", { query: { carId } }),
    enabled: Boolean(carId),
  });
}
export function useLogMileage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) => apiFetch("/mileage", { method: "POST", body: data }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["mileage"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}
export function useDeleteMileageLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/mileage/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["mileage"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}
/** When the server pulls weekly GPS kilometres next (shared by every car row). */
export function useTrackerSchedule(enabled: boolean) {
  return useQuery({
    queryKey: ["tracker-schedule"],
    queryFn: () => apiFetch<{ nextSyncAt: string; previousSyncAt: string }>("/cars/tracker/schedule"),
    enabled,
    staleTime: 60 * 60 * 1000,
  });
}
export function useTrackerDays(carId: string | undefined) {
  return useQuery({
    queryKey: ["tracker-days", carId],
    queryFn: () =>
      apiFetch<Array<{ id: string; day: string; distanceKm: number }>>(`/cars/${carId}/tracker/days`),
    enabled: Boolean(carId),
  });
}
export function useSyncTrackerDays(carId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (range?: { start: string; end: string }) =>
      apiFetch<{ saved: number }>(`/cars/${carId}/tracker/days/sync`, {
        method: "POST",
        body: range ?? {},
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["tracker-days", carId] }),
  });
}
export function useReminderSettings() {
  return useQuery({
    queryKey: ["reminder-settings"],
    queryFn: () => apiFetch<import("@taxi/shared").ReminderSettings>("/reminder-settings"),
  });
}
export function useSaveReminderSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      apiFetch("/reminder-settings", { method: "PATCH", body: data }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["reminder-settings"] }),
  });
}
export function useSkipWeeklyMileage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (skip: boolean) =>
      apiFetch<import("@taxi/shared").ReminderSettings>(
        skip ? "/reminder-settings/skip-weekly-mileage" : "/reminder-settings/unskip-weekly-mileage",
        { method: "POST" },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["reminder-settings"] });
      void qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
}

export function useRequestBackup() {
  return useMutation({
    mutationFn: () => apiFetch<{ ok: boolean }>("/backup", { method: "POST" }),
  });
}

// --- Documents --------------------------------------------------------------
export function useAllDocuments() {
  return useQuery({
    queryKey: ["documents", "all"],
    queryFn: () => apiFetch<DocumentItem[]>("/documents"),
  });
}

/** Cover image per car: chosen coverDocumentId, else newest image fallback. */
export function useCarCoverPhotos() {
  const cars = useCars();
  const docs = useQuery({
    queryKey: ["documents", "CAR", "covers"],
    queryFn: () => apiFetch<DocumentItem[]>("/documents", { query: { relatedType: "CAR" } }),
  });

  const data = useMemo(() => {
    if (!cars.data) return undefined;
    const fallback = new Map<string, string>();
    const sorted = [...(docs.data ?? [])].sort(
      (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime(),
    );
    for (const doc of sorted) {
      if (!isCarGalleryPhoto(doc)) continue;
      if (!fallback.has(doc.relatedId)) fallback.set(doc.relatedId, doc.id);
    }

    const map = new Map<string, string>();
    for (const car of cars.data) {
      const chosen = car.coverDocumentId ?? fallback.get(car.id);
      if (chosen) map.set(car.id, chosen);
    }
    return map;
  }, [cars.data, docs.data]);

  return { data, isLoading: cars.isLoading || docs.isLoading };
}

export function useDocuments(relatedType: string, relatedId: string | undefined) {
  return useQuery({
    queryKey: ["documents", relatedType, relatedId],
    queryFn: () =>
      apiFetch<DocumentItem[]>("/documents", { query: { relatedType, relatedId } }),
    enabled: Boolean(relatedId),
  });
}
export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      relatedType: string;
      relatedId: string;
      file: File;
      setAsCover?: boolean;
      isCarPhoto?: boolean;
    }) => {
      const fd = new FormData();
      fd.append("relatedType", input.relatedType);
      fd.append("relatedId", input.relatedId);
      fd.append("file", input.file);
      if (input.setAsCover) fd.append("setAsCover", "true");
      if (input.isCarPhoto) fd.append("isCarPhoto", "true");
      return apiUpload<DocumentItem>("/documents", fd);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["documents"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
    },
  });
}
export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/documents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["documents"] });
      void qc.invalidateQueries({ queryKey: ["cars"] });
    },
  });
}
export function useUpdateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: string;
      displayName?: string | null;
      notes?: string | null;
      rotation?: number;
    }) => {
      const body: Record<string, unknown> = {};
      if (input.displayName !== undefined) body.displayName = input.displayName;
      if (input.notes !== undefined) body.notes = input.notes;
      if (input.rotation !== undefined) body.rotation = input.rotation;
      return apiFetch<DocumentItem>(`/documents/${input.id}`, {
        method: "PATCH",
        body,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["documents"] });
    },
  });
}

// --- Import -----------------------------------------------------------------
export interface ImportResult {
  created: number;
  total: number;
  errors: string[];
}
export function useImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind: "cars" | "drivers" | "payments" | "expenses"; text: string }) =>
      apiFetch<ImportResult>(`/import/${input.kind}`, {
        method: "POST",
        body: { text: input.text },
      }),
    onSuccess: () => {
      void qc.invalidateQueries();
    },
  });
}

// --- Fleet members (investor / viewer) ------------------------------------
export function useFleetMembers(enabled = true) {
  return useQuery({
    queryKey: ["fleet-members"],
    queryFn: () => apiFetch<FleetMember[]>("/fleet-members"),
    enabled,
  });
}

export function useSaveFleetMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { telegramUserId: string; name?: string }) =>
      apiFetch<FleetMember>("/fleet-members", { method: "POST", body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["fleet-members"] }),
  });
}

export function useUpdateFleetMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; status: FleetMember["status"] }) =>
      apiFetch<FleetMember>(`/fleet-members/${input.id}`, {
        method: "PATCH",
        body: { status: input.status },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["fleet-members"] }),
  });
}

export function useDeleteFleetMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/fleet-members/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["fleet-members"] }),
  });
}

export function useRequestFleetAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ownerTelegramId: string) =>
      apiFetch("/fleet-access/request", { method: "POST", body: { ownerTelegramId } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useRegisterAsOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch("/auth/register-owner", { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

// --- Admin ------------------------------------------------------------------
export function useOwners(enabled: boolean) {
  return useQuery({
    queryKey: ["owners"],
    queryFn: () => apiFetch<OwnerRow[]>("/admin/owners"),
    enabled,
  });
}
export function useActivateOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/owners/${id}/activate`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["owners"] }),
  });
}
export function useSuspendOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/owners/${id}/suspend`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["owners"] }),
  });
}
