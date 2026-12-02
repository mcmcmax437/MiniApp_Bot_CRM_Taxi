import type {
  CarStatus,
  DriverStatus,
  RentPeriod,
  AgreementStatus,
  RentalCompany,
  PaymentMethod,
  PaymentBank,
  PaymentType,
  ExpenseCategory,
  FineStatus,
  DocumentRelatedType,
  OwnerStatus,
  MaintenanceIntervalKind,
  MileageSource,
  ReminderSettings,
  TireSeason,
} from "@taxi/shared";

export interface Car {
  id: string;
  plate: string;
  vin?: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  status: CarStatus;
  insuranceExpiry: string | null;
  inspectionExpiry: string | null;
  notes: string | null;
  coverDocumentId?: string | null;
  currentMileage?: number | null;
  mileageUpdatedAt?: string | null;
  purchasePrice?: number | null;
  purchaseDate?: string | null;
  salePrice?: number | null;
  saleDate?: string | null;
  saleNote?: string | null;
  purchaseParts?: Array<{
    id: string;
    amount: number;
    currency: string;
    fleetAmount: number;
    note?: string | null;
    method?: PaymentMethod | null;
    bank?: PaymentBank;
    sortOrder?: number;
  }>;
  tireBrand?: string | null;
  tireSize?: string | null;
  tireSeason?: TireSeason | null;
  tireInstalledAt?: string | null;
  tireNotes?: string | null;
  tireFrontBrand?: string | null;
  tireFrontSize?: string | null;
  tireFrontSeason?: TireSeason | null;
  tireFrontInstalledAt?: string | null;
  tireFrontNotes?: string | null;
  tireRearBrand?: string | null;
  tireRearSize?: string | null;
  tireRearSeason?: TireSeason | null;
  tireRearInstalledAt?: string | null;
  tireRearNotes?: string | null;
  trackerLogin?: string | null;
  trackerPassword?: string | null;
  trackerUrl?: string | null;
  trackerSimNumber?: string | null;
  trackerNotes?: string | null;
  agreements?: Array<{
    id?: string;
    driverId?: string | null;
    temporaryDriverName?: string | null;
    driver?: { id: string; fullName: string; phone?: string | null };
  }>;
}

export interface TrackerLocation {
  deviceName: string | null;
  latitude: number;
  longitude: number;
  speed: number | null;
  course: number | null;
  fixTime: string | null;
  status: string | null;
  online: boolean;
  hasFix: boolean;
  cached: boolean;
}

export interface FleetTrackerCar {
  id: string;
  plate: string;
  make: string | null;
  model: string | null;
  latitude: number;
  longitude: number;
  speed: number | null;
  course: number | null;
  fixTime: string | null;
  online: boolean;
  status: string | null;
  cached: boolean;
}

export interface FleetTrackerMissing {
  id: string;
  plate: string;
  make: string | null;
  model: string | null;
  error: string;
}

export interface FleetTrackerLocations {
  located: FleetTrackerCar[];
  missing: FleetTrackerMissing[];
}

export interface FleetTrackerProgressCar {
  id: string;
  plate: string;
  make: string | null;
  model: string | null;
  status?: "pending" | "located" | "missing";
  error?: string;
}

export interface FleetTrackerProgress {
  done: number;
  total: number;
  plate?: string;
  cars: FleetTrackerProgressCar[];
}

export interface Driver {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string | null;
  telegramUsername: string | null;
  pesel: string | null;
  passportNumber: string | null;
  addressCity: string | null;
  addressPostalCode?: string | null;
  addressStreet: string | null;
  addressHouse: string | null;
  addressFlat: string | null;
  fatherName: string | null;
  motherName: string | null;
  status: DriverStatus;
  notes: string | null;
  createdAt?: string;
  agreements?: Agreement[];
}

export interface MaintenanceRule {
  id: string;
  carId: string;
  name: string;
  presetKey?: string | null;
  description: string | null;
  intervalKind: MaintenanceIntervalKind;
  intervalValue: number;
  yearlyMonth: number | null;
  isMandatory: boolean;
  isActive: boolean;
  lastCompletedAt: string | null;
  lastCompletedMileage: number | null;
  nextDueDate: string | null;
  nextDueMileage: number | null;
}

export interface MaintenanceRecord {
  id: string;
  carId: string;
  ruleId: string | null;
  title: string;
  presetKey?: string | null;
  completedAt: string;
  mileageAt: number | null;
  cost: number | null;
  notes: string | null;
}

export interface CarDocument {
  id: string;
  carId: string;
  title: string;
  expiryDate: string | null;
  notes: string | null;
}

export interface MileageLog {
  id: string;
  carId: string;
  driverId: string | null;
  odometer: number;
  recordedAt: string;
  source: MileageSource;
  note: string | null;
}

export interface Agreement {
  id: string;
  carId: string;
  driverId: string | null;
  temporaryDriverName: string | null;
  rentAmount: number;
  depositAmount: number;
  period: RentPeriod;
  paysCash?: boolean;
  company?: RentalCompany | null;
  startDate: string;
  endDate: string | null;
  status: AgreementStatus;
  notes: string | null;
  car?: { id: string; plate: string };
  driver?: { id: string; fullName: string };
}

export interface Payment {
  id: string;
  driverId: string | null;
  carId: string | null;
  amount: number;
  // Optional one-off discount applied to this payment (see Payment.discountAmount
  // in the Prisma schema). Default 0 on the server; legacy DISCOUNT-type rows
  // continue to carry their discount via the dedicated `type = DISCOUNT`
  // semantics so the balance breakdown can render both kinds.
  discountAmount: number;
  date: string;
  method: PaymentMethod;
  /** Which bank received a bank transfer. NONE when cash or unset. */
  bank?: PaymentBank;
  type: PaymentType;
  note: string | null;
  receivedByPartner: boolean;
  partnerSettled: boolean;
  createdAt?: string;
  driver?: { id: string; fullName: string };
  car?: { id: string; plate: string } | null;
}

export interface Expense {
  id: string;
  carId: string | null;
  category: ExpenseCategory;
  amount: number;
  date: string;
  note: string | null;
  tag: string | null;
  paidByPartner: boolean;
  partnerSettled: boolean;
  paidByFather: boolean;
  /** How the expense was paid. Null on older expenses (unknown). */
  method?: PaymentMethod | null;
  bank?: PaymentBank;
  createdAt?: string;
  car?: { id: string; plate: string } | null;
  /** Every car this expense belongs to. Empty means it is not tied to a car. */
  cars?: { id: string; plate: string }[];
}

export interface Fine {
  id: string;
  carId: string | null;
  driverId: string | null;
  amount: number;
  date: string;
  status: FineStatus;
  description: string | null;
  driver?: { id: string; fullName: string } | null;
  car?: { id: string; plate: string } | null;
}

export interface Shift {
  id: string;
  carId: string;
  driverId: string;
  date: string;
  mileageStart: number | null;
  mileageEnd: number | null;
  income: number | null;
  note: string | null;
  driver?: { id: string; fullName: string };
  car?: { id: string; plate: string };
}

export interface DocumentItem {
  id: string;
  relatedType: DocumentRelatedType;
  relatedId: string;
  fileName: string;
  filePath: string;
  mimeType: string | null;
  isCarPhoto: boolean;
  displayName: string | null;
  notes: string | null;
  rotation?: number;
  uploadedAt: string;
}

export interface OwnerRow {
  id: string;
  telegramUserId: string;
  name: string | null;
  username: string | null;
  status: OwnerStatus;
  locale: string;
  subscriptionExpiresAt: string | null;
  createdAt: string;
  cars: number;
  drivers: number;
}

export interface FleetMember {
  id: string;
  fleetOwnerId: string;
  telegramUserId: string;
  name: string | null;
  username: string | null;
  status: OwnerStatus;
  createdAt: string;
  updatedAt: string;
}
