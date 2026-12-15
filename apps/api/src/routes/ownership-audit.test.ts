import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const model = () => ({
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  });
  const client = {
    car: model(),
    driver: model(),
    payment: model(),
    fine: model(),
    expense: model(),
    expenseCar: model(),
    auditLog: model(),
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(client) : Promise.all(arg as unknown[]),
  );
  return client;
});

vi.mock("../prisma.js", () => ({ prisma: db }));
vi.mock("../services/car-sale.js", () => ({
  restoreMisfiledSalePayments: vi.fn(),
  syncSoldCarFromSalePayments: vi.fn(),
}));

const { paymentsRoutes } = await import("./payments.js");
const { finesRoutes } = await import("./fines.js");
const { expensesRoutes } = await import("./expenses.js");
const { auditRoutes } = await import("./audit.js");

const OWNER = "ckowner0000000000000000001";
const CAR = "ckcar00000000000000000001";
const DRIVER = "ckdriver000000000000000001";
const OTHER = "ckother0000000000000000001";

/** Only CAR and DRIVER belong to OWNER's fleet. */
function fleetLookups() {
  db.car.findFirst.mockImplementation(async ({ where }: { where: { id: string; ownerId: string } }) =>
    where.id === CAR && where.ownerId === OWNER ? { id: CAR } : null,
  );
  db.car.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
    where.id.in.filter((id) => id === CAR).map((id) => ({ id })),
  );
  db.driver.findFirst.mockImplementation(
    async ({ where }: { where: { id: string; ownerId: string } }) =>
      where.id === DRIVER && where.ownerId === OWNER ? { id: DRIVER } : null,
  );
}

let app: FastifyInstance;

beforeEach(async () => {
  for (const m of Object.values(db)) {
    if (typeof m === "object") for (const fn of Object.values(m)) (fn as ReturnType<typeof vi.fn>).mockReset();
  }
  fleetLookups();
  db.auditLog.create.mockResolvedValue({});
  app = Fastify();
  app.addHook("preHandler", async (req) => {
    req.owner = { id: OWNER, telegramUserId: 42n, name: "Owner" } as never;
    req.telegramUser = { id: 77n, name: "Admin", username: null };
  });
  await app.register(paymentsRoutes);
  await app.register(finesRoutes);
  await app.register(expensesRoutes);
  await app.register(auditRoutes);
});

afterEach(async () => {
  await app.close();
});

const payment = { amount: 100, date: "2026-12-01" };
const fine = { amount: 50, date: "2026-12-01" };

describe("ownership checks", () => {
  it("rejects a payment for a car of another fleet", async () => {
    const res = await app.inject({ method: "POST", url: "/payments", payload: { ...payment, carId: OTHER } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "invalid_car" });
    expect(db.payment.create).not.toHaveBeenCalled();
  });

  it("rejects a payment edit that moves it to another fleet's car", async () => {
    db.payment.findFirst.mockResolvedValue({ id: "p1", ownerId: OWNER, type: "RENT", method: "BANK" });
    const res = await app.inject({ method: "PATCH", url: "/payments/p1", payload: { carId: OTHER } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "invalid_car" });
    expect(db.payment.update).not.toHaveBeenCalled();
  });

  it("creates a payment on own car and driver and audits it", async () => {
    db.payment.create.mockResolvedValue({ id: "p1", carId: CAR, driverId: DRIVER });
    const res = await app.inject({
      method: "POST",
      url: "/payments",
      payload: { ...payment, carId: CAR, driverId: DRIVER },
    });
    expect(res.statusCode).toBe(200);
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ownerId: OWNER,
        entity: "payment",
        entityId: "p1",
        action: "CREATE",
        actorTelegramId: 77n,
        actorName: "Admin",
      }),
    });
  });

  it("rejects a fine for a car or driver of another fleet", async () => {
    const car = await app.inject({ method: "POST", url: "/fines", payload: { ...fine, carId: OTHER } });
    expect(car.statusCode).toBe(400);
    expect(car.json()).toEqual({ error: "invalid_car" });
    const driver = await app.inject({ method: "POST", url: "/fines", payload: { ...fine, driverId: OTHER } });
    expect(driver.statusCode).toBe(400);
    expect(driver.json()).toEqual({ error: "invalid_driver" });
    expect(db.fine.create).not.toHaveBeenCalled();
  });

  it("rejects a fine edit with another fleet's driver", async () => {
    db.fine.findFirst.mockResolvedValue({ id: "f1", ownerId: OWNER });
    const res = await app.inject({ method: "PATCH", url: "/fines/f1", payload: { driverId: OTHER } });
    expect(res.statusCode).toBe(400);
    expect(db.fine.update).not.toHaveBeenCalled();
  });

  it("creates a fine on own car and driver", async () => {
    db.fine.create.mockResolvedValue({ id: "f1" });
    const res = await app.inject({
      method: "POST",
      url: "/fines",
      payload: { ...fine, carId: CAR, driverId: DRIVER },
    });
    expect(res.statusCode).toBe(200);
    expect(db.fine.create).toHaveBeenCalled();
  });
});

describe("delete keeps a restorable copy", () => {
  it("writes the full payment to the audit log in the same transaction", async () => {
    const existing = { id: "p1", ownerId: OWNER, amount: 100, type: "RENT", carId: CAR };
    db.payment.findFirst.mockResolvedValue(existing);
    const res = await app.inject({ method: "DELETE", url: "/payments/p1" });
    expect(res.statusCode).toBe(200);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entity: "payment", action: "DELETE", before: existing }),
    });
    expect(db.payment.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
  });

  it("keeps the linked car ids of a deleted expense", async () => {
    db.expense.findFirst.mockResolvedValue({ id: "e1", ownerId: OWNER, carLinks: [{ carId: CAR }] });
    await app.inject({ method: "DELETE", url: "/expenses/e1" });
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entity: "expense", before: { id: "e1", ownerId: OWNER, carIds: [CAR] } }),
    });
  });

  it("restores a deleted fine with the same id and drops a driver that is gone", async () => {
    db.auditLog.findFirst.mockResolvedValue({
      id: "a1",
      ownerId: OWNER,
      entity: "fine",
      entityId: "f1",
      action: "DELETE",
      restoredAt: null,
      before: {
        id: "f1",
        carId: CAR,
        driverId: OTHER,
        amount: 50,
        date: "2026-12-01T12:00:00.000Z",
        status: "UNPAID",
        description: "speeding",
        createdAt: "2026-12-01T13:00:00.000Z",
      },
    });
    db.fine.findUnique.mockResolvedValue(null);
    const res = await app.inject({ method: "POST", url: "/audit/a1/restore" });
    expect(res.statusCode).toBe(200);
    expect(db.fine.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ id: "f1", ownerId: OWNER, carId: CAR, driverId: null, amount: 50 }),
    });
    expect(db.auditLog.update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { restoredAt: expect.any(Date) },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "RESTORE", entityId: "f1" }),
    });
  });

  it("does not restore twice or restore another fleet's entry", async () => {
    db.auditLog.findFirst.mockResolvedValueOnce({ id: "a1", action: "DELETE", restoredAt: new Date(), before: {} });
    expect((await app.inject({ method: "POST", url: "/audit/a1/restore" })).statusCode).toBe(409);
    db.auditLog.findFirst.mockResolvedValueOnce(null);
    expect((await app.inject({ method: "POST", url: "/audit/a2/restore" })).statusCode).toBe(404);
    expect(db.fine.create).not.toHaveBeenCalled();
  });
});
