import type { AuditAction, Prisma } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { prisma } from "../prisma.js";

export type AuditEntity = "payment" | "fine" | "expense";

export const AUDIT_ENTITIES: readonly AuditEntity[] = ["payment", "fine", "expense"];

type Db = Prisma.TransactionClient | typeof prisma;

export type Actor = { telegramId: bigint | null; name: string | null };

/** The Telegram user who made the request (the owner on the dev bypass). */
export function actorOf(req: FastifyRequest): Actor {
  const tg = req.telegramUser;
  if (tg) return { telegramId: tg.id, name: tg.name ?? tg.username ?? null };
  return { telegramId: req.owner?.telegramUserId ?? null, name: req.owner?.name ?? null };
}

/** Dates become ISO strings and BigInts strings, so the row fits a JSON column. */
export function snapshot(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === null || value === undefined) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, val) => (typeof val === "bigint" ? val.toString() : val)),
  ) as Prisma.InputJsonValue;
}

export function auditData(
  ownerId: string,
  actor: Actor,
  entry: { entity: AuditEntity; entityId: string; action: AuditAction; before?: unknown; after?: unknown },
): Prisma.AuditLogUncheckedCreateInput {
  return {
    ownerId,
    actorTelegramId: actor.telegramId,
    actorName: actor.name,
    entity: entry.entity,
    entityId: entry.entityId,
    action: entry.action,
    before: snapshot(entry.before),
    after: snapshot(entry.after),
  };
}

/**
 * Record a change. A failed audit write is logged, never surfaced: the change
 * itself already succeeded. Deletes do not use this, they write the audit row
 * in the same transaction as the delete so the snapshot cannot be lost.
 */
export async function recordAudit(
  req: FastifyRequest,
  ownerId: string,
  entry: { entity: AuditEntity; entityId: string; action: AuditAction; before?: unknown; after?: unknown },
): Promise<void> {
  try {
    await prisma.auditLog.create({ data: auditData(ownerId, actorOf(req), entry) });
  } catch (err) {
    req.log.error({ err, entity: entry.entity, entityId: entry.entityId }, "audit write failed");
  }
}

type Snapshot = Record<string, unknown>;

function date(value: unknown): Date {
  return new Date(String(value));
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Keep a reference only when it still points at a record of this fleet. */
async function ownCarId(db: Db, ownerId: string, id: unknown): Promise<string | null> {
  const carId = str(id);
  if (!carId) return null;
  const car = await db.car.findFirst({ where: { id: carId, ownerId }, select: { id: true } });
  return car ? carId : null;
}

async function ownDriverId(db: Db, ownerId: string, id: unknown): Promise<string | null> {
  const driverId = str(id);
  if (!driverId) return null;
  const driver = await db.driver.findFirst({ where: { id: driverId, ownerId }, select: { id: true } });
  return driver ? driverId : null;
}

export class RestoreError extends Error {
  constructor(public code: "not_found" | "not_restorable" | "already_exists") {
    super(code);
  }
}

/**
 * Bring a deleted payment, fine or expense back from its DELETE audit row,
 * with the same id. Car and driver links that no longer exist are dropped.
 */
export async function restoreDeleted(
  db: Db,
  ownerId: string,
  actor: Actor,
  auditId: string,
): Promise<{ entity: AuditEntity; entityId: string; carId: string | null; type: string | null }> {
  const log = await db.auditLog.findFirst({ where: { id: auditId, ownerId } });
  if (!log) throw new RestoreError("not_found");
  if (log.action !== "DELETE" || log.restoredAt || !log.before || typeof log.before !== "object") {
    throw new RestoreError("not_restorable");
  }
  const entity = log.entity as AuditEntity;
  if (!AUDIT_ENTITIES.includes(entity)) throw new RestoreError("not_restorable");
  const b = log.before as Snapshot;
  const id = log.entityId;
  let carId: string | null = null;
  let type: string | null = null;

  if (entity === "payment") {
    if (await db.payment.findUnique({ where: { id } })) throw new RestoreError("already_exists");
    carId = await ownCarId(db, ownerId, b.carId);
    type = str(b.type);
    await db.payment.create({
      data: {
        id,
        ownerId,
        driverId: await ownDriverId(db, ownerId, b.driverId),
        carId,
        amount: Number(b.amount),
        discountAmount: Number(b.discountAmount ?? 0),
        date: date(b.date),
        method: b.method as never,
        bank: b.bank as never,
        type: b.type as never,
        note: str(b.note),
        receivedByPartner: Boolean(b.receivedByPartner),
        partnerSettled: Boolean(b.partnerSettled),
        createdAt: date(b.createdAt),
      },
    });
  } else if (entity === "fine") {
    if (await db.fine.findUnique({ where: { id } })) throw new RestoreError("already_exists");
    carId = await ownCarId(db, ownerId, b.carId);
    await db.fine.create({
      data: {
        id,
        ownerId,
        carId,
        driverId: await ownDriverId(db, ownerId, b.driverId),
        amount: Number(b.amount),
        date: date(b.date),
        status: b.status as never,
        description: str(b.description),
        createdAt: date(b.createdAt),
      },
    });
  } else {
    if (await db.expense.findUnique({ where: { id } })) throw new RestoreError("already_exists");
    const wanted = Array.isArray(b.carIds) ? b.carIds.filter((v): v is string => typeof v === "string") : [];
    const cars = wanted.length
      ? await db.car.findMany({ where: { ownerId, id: { in: wanted } }, select: { id: true } })
      : [];
    const linked = wanted.filter((cid) => cars.some((c) => c.id === cid));
    carId = linked[0] ?? (await ownCarId(db, ownerId, b.carId));
    await db.expense.create({
      data: {
        id,
        ownerId,
        carId,
        category: b.category as never,
        amount: Number(b.amount),
        date: date(b.date),
        note: str(b.note),
        tag: str(b.tag),
        paidByPartner: Boolean(b.paidByPartner),
        partnerSettled: Boolean(b.partnerSettled),
        paidByFather: Boolean(b.paidByFather),
        method: (b.method ?? null) as never,
        bank: b.bank as never,
        createdAt: date(b.createdAt),
      },
    });
    if (linked.length) {
      await db.expenseCar.createMany({ data: linked.map((cid) => ({ expenseId: id, carId: cid })) });
    }
  }

  await db.auditLog.update({ where: { id: log.id }, data: { restoredAt: new Date() } });
  await db.auditLog.create({
    data: auditData(ownerId, actor, { entity, entityId: id, action: "RESTORE", after: b }),
  });
  return { entity, entityId: id, carId, type };
}
