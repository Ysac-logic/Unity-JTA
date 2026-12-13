"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { canAccessStudent, requireStaff, staffFor } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { notifyUser } from "@/lib/notify";
import { str } from "@/lib/labels";

export type WorkoutItemInput = { exerciseId: string; sets: number; reps: string; loadKg: number | null; restSeconds: number; notes: string | null };

function cleanItems(items: WorkoutItemInput[]) {
  return items.map((it, i) => ({
    exerciseId: String(it?.exerciseId ?? ""),
    position: i,
    sets: Math.min(50, Math.max(1, Math.round(it.sets) || 1)),
    reps: String(it.reps || "10").slice(0, 20),
    loadKg: it.loadKg == null || !Number.isFinite(Number(it.loadKg)) ? null : Math.min(2000, Math.max(0, Number(it.loadKg))),
    restSeconds: Math.min(3600, Math.max(0, Math.round(it.restSeconds) || 0)),
    notes: it.notes ? String(it.notes).slice(0, 500) : null,
  }));
}

export async function saveWorkout(_: { error?: string } | undefined, fd: FormData) {
  const actor = await requireStaff();
  const id = str(fd.get("id"));
  const studentId = String(fd.get("studentId") ?? "");
  const name = str(fd.get("name"))?.slice(0, 120);
  const day = str(fd.get("dayOfWeek"));
  let items: WorkoutItemInput[] = [];
  try {
    items = JSON.parse(String(fd.get("items") ?? "[]"));
  } catch {
    return { error: "Não foi possível ler a lista de exercícios." };
  }
  if (!studentId) return { error: "Selecione o aluno." };
  if (!(await canAccessStudent(actor, studentId))) return { error: "Você não é o responsável por este aluno." };
  if (id && !(await db.workout.findFirst({ where: { id, studentId }, select: { id: true } }))) return { error: "Treino não encontrado para este aluno." };
  if (!name) return { error: "Dê um nome ao treino." };
  if (!Array.isArray(items) || items.length === 0) return { error: "Adicione pelo menos um exercício." };
  if (items.length > 80) return { error: "Máximo de 80 exercícios por treino." };

  const data = {
    name,
    label: str(fd.get("label"))?.slice(0, 3) ?? null,
    dayOfWeek: day == null || !Number.isInteger(Number(day)) || Number(day) < 0 || Number(day) > 6 ? null : Number(day),
    notes: str(fd.get("notes"))?.slice(0, 2000) ?? null,
    updatedById: actor.id,
  };
  const rows = cleanItems(items);
  // IDs vindos do cliente: confere que todos existem (antes, um ID inválido virava erro 500 de chave estrangeira).
  const ids = [...new Set(rows.map((r) => String(r.exerciseId)))];
  if ((await db.exercise.count({ where: { id: { in: ids } } })) !== ids.length) return { error: "Há exercícios inválidos na lista." };

  const student = await db.student.findUniqueOrThrow({ where: { id: studentId }, include: { user: true } });
  let workoutId = id;
  if (id) {
    await db.$transaction([
      db.workoutExercise.deleteMany({ where: { workoutId: id } }),
      db.workout.update({ where: { id }, data: { ...data, items: { create: rows } } }),
    ]);
    await notifyUser(student.userId, { type: "WORKOUT", title: `Seu treino foi atualizado por ${actor.name.split(" ")[0]}.`, body: name, link: `/aluno/treinos/${id}` });
    await logActivity({ actorId: actor.id, action: "workout.update", entityType: "workout", entityId: id, studentId, description: `Treino "${name}" de ${student.user.name} atualizado por ${actor.name}.` });
  } else {
    const count = await db.workout.count({ where: { studentId } });
    const w = await db.workout.create({ data: { ...data, studentId, position: count, createdById: actor.id, items: { create: rows } } });
    workoutId = w.id;
    await notifyUser(student.userId, { type: "WORKOUT", title: "Seu novo treino foi disponibilizado.", body: name, link: `/aluno/treinos/${w.id}` });
    await logActivity({ actorId: actor.id, action: "workout.create", entityType: "workout", entityId: w.id, studentId, description: `Treino "${name}" criado para ${student.user.name} por ${actor.name}.` });
  }
  revalidatePath("/aluno", "layout");
  redirect(`/admin/alunos/${studentId}?tab=treinos&saved=${workoutId}`);
}

export async function deleteWorkout(id: string) {
  const actor = await staffForWorkout(id);
  if (!actor) return;
  const w = await db.workout.delete({ where: { id }, include: { student: { include: { user: true } } } });
  await logActivity({ actorId: actor.id, action: "workout.delete", entityType: "workout", entityId: id, studentId: w.studentId, description: `Treino "${w.name}" de ${w.student.user.name} excluído por ${actor.name}.` });
  revalidatePath(`/admin/alunos/${w.studentId}`);
}

export async function toggleWorkout(id: string) {
  const actor = await staffForWorkout(id);
  if (!actor) return;
  const w = await db.workout.findUniqueOrThrow({ where: { id }, include: { student: { include: { user: true } } } });
  await db.workout.update({ where: { id }, data: { active: !w.active, updatedById: actor.id } });
  await logActivity({ actorId: actor.id, action: "workout.toggle", entityType: "workout", entityId: id, studentId: w.studentId, description: `Treino "${w.name}" de ${w.student.user.name} ${w.active ? "arquivado" : "reativado"} por ${actor.name}.` });
  revalidatePath(`/admin/alunos/${w.studentId}`);
}

async function staffForWorkout(id: string) {
  const w = await db.workout.findUnique({ where: { id }, select: { studentId: true } });
  return w ? staffFor(w.studentId) : null;
}

export type TemplateDTO = { id: string; name: string; label: string | null; notes: string | null; author: string | null; canDelete: boolean; items: WorkoutItemInput[] };

/** Modelos compartilhados pela equipe (sem vínculo aluno → personal). */
export async function saveTemplate(input: { name: string; label?: string | null; notes?: string | null; items: WorkoutItemInput[] }): Promise<{ error: string } | { template: TemplateDTO }> {
  const actor = await requireStaff();
  const name = String(input.name ?? "").trim().slice(0, 120);
  if (!name) return { error: "Dê um nome ao modelo." };
  if (!Array.isArray(input.items) || input.items.length === 0) return { error: "Adicione pelo menos um exercício antes de criar o modelo." };
  if (input.items.length > 80) return { error: "Máximo de 80 exercícios por modelo." };
  const rows = cleanItems(input.items);
  const ids = [...new Set(rows.map((r) => r.exerciseId))];
  if ((await db.exercise.count({ where: { id: { in: ids } } })) !== ids.length) return { error: "Há exercícios inválidos na lista." };

  const t = await db.workoutTemplate.create({
    data: { name, label: input.label?.trim().slice(0, 3) || null, notes: input.notes?.trim().slice(0, 1000) || null, createdById: actor.id, items: { create: rows } },
    include: { items: { orderBy: { position: "asc" } } },
  });
  await logActivity({ actorId: actor.id, action: "template.create", entityType: "template", entityId: t.id, description: `Modelo de treino "${name}" criado por ${actor.name}.` });
  return { template: toDTO(t, actor.name, true) };
}

export async function deleteTemplate(id: string) {
  const actor = await requireStaff();
  const t = await db.workoutTemplate.findUnique({ where: { id } });
  if (!t) return { ok: true };
  if (t.createdById !== actor.id && actor.role !== "ADMIN") return { error: "Só quem criou o modelo (ou o administrador) pode excluí-lo." };
  await db.workoutTemplate.delete({ where: { id } });
  await logActivity({ actorId: actor.id, action: "template.delete", entityType: "template", entityId: id, description: `Modelo de treino "${t.name}" excluído por ${actor.name}.` });
  return { ok: true };
}

function toDTO(t: { id: string; name: string; label: string | null; notes: string | null; items: { exerciseId: string; sets: number; reps: string; loadKg: number | null; restSeconds: number; notes: string | null }[] }, author: string | null, canDelete: boolean): TemplateDTO {
  return { id: t.id, name: t.name, label: t.label, notes: t.notes, author, canDelete, items: t.items.map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: i.reps, loadKg: i.loadKg, restSeconds: i.restSeconds, notes: i.notes })) };
}
