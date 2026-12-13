"use server";

import { hashPassword } from "@/lib/password";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff, staffFor } from "@/lib/auth";
import { announceNewClient } from "@/lib/clients";
import { clampNum, oneOf, passwordError } from "@/lib/security";
import { logActivity } from "@/lib/activity";
import { addMonths, dateOnly, today } from "@/lib/dates";
import { GOALS, METHODS, str, toCents } from "@/lib/labels";
import { isUniqueViolation } from "@/lib/db-errors";

const GOAL_KEYS = Object.keys(GOALS);
const METHOD_KEYS = Object.keys(METHODS);
import { reference } from "@/lib/finance";

export async function createStudent(_: { error?: string } | undefined, fd: FormData) {
  const actor = await requireStaff();
  const name = str(fd.get("name"))?.slice(0, 120);
  const email = str(fd.get("email"))?.toLowerCase().slice(0, 254);
  const password = String(fd.get("password") ?? "");
  if (!name || !email) return { error: "Nome e e-mail são obrigatórios." };
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "Informe um e-mail válido." };
  const pe = passwordError(password);
  if (pe) return { error: pe };
  if (await db.user.findUnique({ where: { email } })) return { error: "Já existe um usuário com este e-mail." };

  const startDate = str(fd.get("startDate")) ? dateOnly(String(fd.get("startDate"))) : today();
  const amountCents = clampNum(toCents(fd.get("amount")), 0, 10_000_000) ?? 0;
  const firstDue = str(fd.get("firstDueDate")) ? dateOnly(String(fd.get("firstDueDate"))) : addMonths(startDate, 1);
  const planId = str(fd.get("planId"));

  const passwordHash = await hashPassword(password);
  const student = await db.student.create({
    data: {
      goal: oneOf(fd.get("goal"), GOAL_KEYS, "HIPERTROFIA"),
      goalOther: str(fd.get("goalOther"))?.slice(0, 120) ?? null,
      birthDate: str(fd.get("birthDate")) ? dateOnly(String(fd.get("birthDate"))) : null,
      startDate,
      status: "INACTIVE",
      confirmationStatus: "PENDING",
      info: str(fd.get("info"))?.slice(0, 2000) ?? null,
      user: { create: { name, email, phone: str(fd.get("phone"))?.slice(0, 30) ?? null, role: "STUDENT", passwordHash } },
    },
  }).catch((e) => (isUniqueViolation(e) ? null : Promise.reject(e)));
  if (!student) return { error: "Já existe um usuário com este e-mail." };

  if (amountCents > 0) {
    const sub = await db.subscription.create({
      data: {
        studentId: student.id,
        planId,
        amountCents,
        startDate,
        firstDueDate: firstDue,
        nextDueDate: firstDue,
        paymentMethod: oneOf(fd.get("method"), METHOD_KEYS, "PIX"),
        notes: str(fd.get("financeNotes")),
      },
    });
    await db.invoice.create({
      data: { subscriptionId: sub.id, studentId: student.id, amountCents, dueDate: firstDue, reference: reference(firstDue) },
    });
  }

  await logActivity({ actorId: actor.id, action: "student.create", entityType: "student", entityId: student.id, studentId: student.id, description: `Aluno ${name} cadastrado por ${actor.name}.` });
  await announceNewClient(student.id);
  redirect(actor.role === "ADMIN" ? `/admin/alunos/${student.id}` : "/admin/novos-clientes");
}

export async function updateStudent(studentId: string, fd: FormData) {
  const actor = await staffFor(studentId);
  const name = str(fd.get("name"))?.slice(0, 120);
  const current = await db.student.findUnique({ where: { id: studentId }, select: { confirmationStatus: true } });
  if (!actor || !name || !current) return;
  const s = await db.student.update({
    where: { id: studentId },
    data: {
      goal: oneOf(fd.get("goal"), GOAL_KEYS, "HIPERTROFIA"),
      goalOther: str(fd.get("goalOther"))?.slice(0, 120) ?? null,
      birthDate: str(fd.get("birthDate")) ? dateOnly(String(fd.get("birthDate"))) : null,
      startDate: str(fd.get("startDate")) ? dateOnly(String(fd.get("startDate"))) : undefined,
      info: str(fd.get("info"))?.slice(0, 2000) ?? null,
      // Cliente pendente só é ativado pela confirmação.
      status: current.confirmationStatus === "PENDING" ? undefined : oneOf(fd.get("status"), ["ACTIVE", "INACTIVE"] as const, "ACTIVE"),
      user: { update: { name, phone: str(fd.get("phone"))?.slice(0, 30) ?? null } },
    },
    include: { user: true },
  });
  await logActivity({ actorId: actor.id, action: "student.update", entityType: "student", entityId: studentId, studentId, description: `Perfil de ${s.user.name} atualizado por ${actor.name}.` });
  revalidatePath(`/admin/alunos/${studentId}`);
}

export async function addNote(studentId: string, fd: FormData) {
  const actor = await staffFor(studentId);
  const body = str(fd.get("body"))?.slice(0, 4000);
  if (!actor || !body) return;
  await db.note.create({ data: { studentId, authorId: actor.id, body } });
  await logActivity({ actorId: actor.id, action: "note.create", entityType: "note", studentId, description: `Observação adicionada por ${actor.name}.` });
  revalidatePath(`/admin/alunos/${studentId}`);
}
