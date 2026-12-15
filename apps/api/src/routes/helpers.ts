import type { FastifyReply, FastifyRequest } from "fastify";
import type { ZodSchema } from "zod";
import { prisma } from "../prisma.js";

export function parse<T>(schema: ZodSchema<T>, data: unknown, reply: FastifyReply): T | undefined {
  const result = schema.safeParse(data);
  if (!result.success) {
    reply.code(400).send({ error: "validation_error", issues: result.error.flatten() });
    return undefined;
  }
  return result.data;
}

export function ownerId(req: FastifyRequest): string {
  if (!req.owner) throw new Error("owner not attached to request");
  return req.owner.id;
}

/**
 * Check that the car and driver a record points at belong to this fleet.
 * Sends 400 invalid_car / invalid_driver and returns false when one does not.
 */
export async function assertOwnRefs(
  oid: string,
  refs: { carId?: string | null; driverId?: string | null },
  reply: FastifyReply,
): Promise<boolean> {
  if (refs.carId) {
    const car = await prisma.car.findFirst({ where: { id: refs.carId, ownerId: oid }, select: { id: true } });
    if (!car) {
      reply.code(400).send({ error: "invalid_car" });
      return false;
    }
  }
  if (refs.driverId) {
    const driver = await prisma.driver.findFirst({
      where: { id: refs.driverId, ownerId: oid },
      select: { id: true },
    });
    if (!driver) {
      reply.code(400).send({ error: "invalid_driver" });
      return false;
    }
  }
  return true;
}

/** Convert ISO date strings to Date objects for the given keys (if present). */
export function toDates<T extends Record<string, unknown>>(obj: T, keys: (keyof T)[]): T {
  const out: Record<string, unknown> = { ...obj };
  for (const key of keys) {
    const value = out[key as string];
    if (typeof value === "string") {
      // Date-only fields from the mini app (YYYY-MM-DD) — store as UTC noon to avoid TZ drift.
      out[key as string] = /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(`${value}T12:00:00.000Z`)
        : new Date(value);
    }
  }
  return out as T;
}

/** Serialize BigInt values (Prisma) to strings so JSON.stringify does not throw. */
export function jsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, val) => (typeof val === "bigint" ? val.toString() : val)),
  );
}
