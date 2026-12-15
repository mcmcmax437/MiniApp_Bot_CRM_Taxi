import type { FastifyInstance } from "fastify";
import { prisma } from "../prisma.js";
import { fineCreateSchema, fineUpdateSchema } from "@taxi/shared";
import { assertOwnRefs, ownerId, parse, toDates } from "./helpers.js";
import { actorOf, auditData, recordAudit } from "../services/audit.js";

export async function finesRoutes(app: FastifyInstance): Promise<void> {
  app.get("/fines", async (req) => {
    const { driverId, carId, status } = req.query as {
      driverId?: string;
      carId?: string;
      status?: string;
    };
    return prisma.fine.findMany({
      where: {
        ownerId: ownerId(req),
        ...(driverId ? { driverId } : {}),
        ...(carId ? { carId } : {}),
        ...(status ? { status: status as "UNPAID" | "PAID" } : {}),
      },
      orderBy: { date: "desc" },
      include: {
        driver: { select: { id: true, fullName: true } },
        car: { select: { id: true, plate: true } },
      },
    });
  });

  app.post("/fines", async (req, reply) => {
    const body = parse(fineCreateSchema, req.body, reply);
    if (!body) return;
    const oid = ownerId(req);
    if (!(await assertOwnRefs(oid, body, reply))) return;
    const data = toDates(body, ["date"]);
    const created = await prisma.fine.create({ data: { ...data, ownerId: oid } });
    await recordAudit(req, oid, { entity: "fine", entityId: created.id, action: "CREATE", after: created });
    return created;
  });

  app.patch("/fines/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = parse(fineUpdateSchema, req.body, reply);
    if (!body) return;
    const existing = await prisma.fine.findFirst({ where: { id, ownerId: ownerId(req) } });
    if (!existing) return reply.code(404).send({ error: "not_found" });
    if (!(await assertOwnRefs(ownerId(req), body, reply))) return;
    const data = toDates(body, ["date"]);
    const updated = await prisma.fine.update({ where: { id }, data });
    await recordAudit(req, ownerId(req), {
      entity: "fine",
      entityId: id,
      action: "UPDATE",
      before: existing,
      after: updated,
    });
    return updated;
  });

  app.delete("/fines/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await prisma.fine.findFirst({ where: { id, ownerId: ownerId(req) } });
    if (!existing) return reply.code(404).send({ error: "not_found" });
    await prisma.$transaction([
      prisma.auditLog.create({
        data: auditData(ownerId(req), actorOf(req), {
          entity: "fine",
          entityId: id,
          action: "DELETE",
          before: existing,
        }),
      }),
      prisma.fine.delete({ where: { id } }),
    ]);
    return { ok: true };
  });
}
