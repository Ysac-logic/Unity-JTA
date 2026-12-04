import "server-only";
import { db } from "./db";
import type { TemplateDTO } from "@/app/actions/workouts";

export async function listTemplates(user: { id: string; role: string }): Promise<TemplateDTO[]> {
  const rows = await db.workoutTemplate.findMany({
    orderBy: { updatedAt: "desc" },
    include: { items: { orderBy: { position: "asc" } }, createdBy: { select: { name: true } } },
  });
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    label: t.label,
    notes: t.notes,
    author: t.createdBy?.name ?? null,
    canDelete: t.createdById === user.id || user.role === "ADMIN",
    items: t.items.map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: i.reps, loadKg: i.loadKg, restSeconds: i.restSeconds, notes: i.notes })),
  }));
}
