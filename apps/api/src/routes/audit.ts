import type { FastifyInstance } from "fastify";
import { prisma } from "../prisma.js";
import { ownerId, jsonSafe } from "./helpers.js";
import {
  AUDIT_ENTITIES,
  RestoreError,
  actorOf,
  restoreDeleted,
  type AuditEntity,
} from "../services/audit.js";
import { syncSoldCarFromSalePayments } from "../services/car-sale.js";

export async function auditRoutes(app: FastifyInstance): Promise<void> {
  /** Change history of payments, fines and expenses, newest first. */
  app.get("/audit", async (req, reply) => {
    const { entity, entityId, action, limit } = req.query as {
      entity?: string;
      entityId?: string;
      action?: string;
      limit?: string;
    };
    if (entity && !AUDIT_ENTITIES.includes(entity as AuditEntity)) {
      return reply.code(400).send({ error: "invalid_entity" });
    }
    const take = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const rows = await prisma.auditLog.findMany({
      where: {
        ownerId: ownerId(req),
        ...(entity ? { entity } : {}),
        ...(entityId ? { entityId } : {}),
        ...(action ? { action: action as never } : {}),
      },
      orderBy: { createdAt: "desc" },
      take,
    });
    return jsonSafe(rows);
  });

  /** Bring back a deleted record from its DELETE entry. */
  app.post("/audit/:id/restore", async (req, reply) => {
    const { id } = req.params as { id: string };
    const oid = ownerId(req);
    try {
      const restored = await prisma.$transaction((tx) => restoreDeleted(tx, oid, actorOf(req), id));
      if (restored.entity === "payment" && restored.type === "SALE") {
        await syncSoldCarFromSalePayments(oid, restored.carId);
      }
      return { ok: true, entity: restored.entity, id: restored.entityId };
    } catch (err) {
      if (err instanceof RestoreError) {
        return reply.code(err.code === "not_found" ? 404 : 409).send({ error: err.code });
      }
      throw err;
    }
  });
}
