"use server";

import { hashPassword, verifyPassword } from "@/lib/password";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { canAccessStudent, createSession, requireAdmin, requireStaff, requireUser, revokeSessions } from "@/lib/auth";
import { passwordError } from "@/lib/security";
import { logActivity } from "@/lib/activity";
import { hit } from "@/lib/rate-limit";
import { ROLES, str, toCents } from "@/lib/labels";
import { isUniqueViolation } from "@/lib/db-errors";

export async function createStaff(_: { error?: string; ok?: boolean } | undefined, fd: FormData) {
  const admin = await requireAdmin();
  const name = str(fd.get("name"))?.slice(0, 120);
  const email = str(fd.get("email"))?.toLowerCase().slice(0, 254);
  const password = String(fd.get("password") ?? "");
  const role = fd.get("role") === "ADMIN" ? "ADMIN" : "TRAINER";
  if (!name || !email) return { error: "Nome e e-mail são obrigatórios." };
  const pe = passwordError(password);
  if (pe) return { error: pe };
  if (await db.user.findUnique({ where: { email } })) return { error: "Já existe um usuário com este e-mail." };
  const passwordHash = await hashPassword(password);
  const u = await db.user
    .create({ data: { name, email, role, phone: str(fd.get("phone"))?.slice(0, 30) ?? null, passwordHash } })
    .catch((e) => (isUniqueViolation(e) ? null : Promise.reject(e)));
  if (!u) return { error: "Já existe um usuário com este e-mail." };
  await logActivity({ actorId: admin.id, action: "user.create", entityType: "user", entityId: u.id, description: `${ROLES[role]} ${name} cadastrado por ${admin.name}.` });
  revalidatePath("/admin/configuracoes");
  return { ok: true };
}

export async function toggleUser(id: string) {
  const admin = await requireAdmin();
  if (id === admin.id) return;
  const u = await db.user.findUniqueOrThrow({ where: { id } });
  await db.user.update({ where: { id }, data: { active: !u.active } });
  if (u.active) await revokeSessions(id);
  await logActivity({ actorId: admin.id, action: "user.toggle", entityType: "user", entityId: id, description: `Acesso de ${u.name} ${u.active ? "desativado" : "reativado"} por ${admin.name}.` });
  revalidatePath("/admin/configuracoes");
}

export async function savePlan(fd: FormData) {
  const actor = await requireStaff();
  const id = str(fd.get("id"));
  const name = str(fd.get("name"));
  const priceCents = toCents(fd.get("price"));
  if (!name || priceCents <= 0) return;
  if (priceCents > 10_000_000) return;
  const data = { name: name.slice(0, 120), priceCents, intervalMonths: Math.min(24, Math.max(1, Math.round(Number(fd.get("intervalMonths") ?? 1)) || 1)), description: str(fd.get("description"))?.slice(0, 500) ?? null };
  const p = id ? await db.plan.update({ where: { id }, data }) : await db.plan.create({ data });
  await logActivity({ actorId: actor.id, action: id ? "plan.update" : "plan.create", entityType: "plan", entityId: p.id, description: `Plano "${name}" ${id ? "editado" : "criado"} por ${actor.name}.` });
  revalidatePath("/admin/configuracoes");
}

export async function changePassword(_: { error?: string; ok?: boolean } | undefined, fd: FormData) {
  const user = await requireUser();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  const rl = hit(`chpwd:${user.id}`, 5, 15 * 60_000);
  if (!rl.ok) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  if (!(await verifyPassword(current, user.passwordHash))) return { error: "Senha atual incorreta." };
  const pe = passwordError(next);
  if (pe) return { error: pe };
  const tv = await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next), tokenVersion: { increment: 1 } }, select: { tokenVersion: true } });
  // Derruba as demais sessões, mas mantém esta ativa com o novo token.
  await createSession({ id: user.id, role: user.role, name: user.name, tokenVersion: tv.tokenVersion });
  await logActivity({ actorId: user.id, action: "auth.password", entityType: "user", entityId: user.id, description: "Senha alterada pelo próprio usuário." });
  return { ok: true };
}

export async function updateOwnProfile(fd: FormData) {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { phone: str(fd.get("phone"))?.slice(0, 30) ?? null, name: str(fd.get("name"))?.slice(0, 120) ?? user.name } });
  revalidatePath("/aluno/perfil");
  revalidatePath("/admin/configuracoes");
}

export async function resetUserPassword(userId: string, fd: FormData) {
  const actor = await requireStaff();
  const target = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { student: { select: { id: true } } } });
  if (target.role !== "STUDENT" && actor.role !== "ADMIN") return;
  if (target.student && !(await canAccessStudent(actor, target.student.id))) return;
  const pwd = String(fd.get("password") ?? "");
  if (passwordError(pwd)) return;
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(pwd) } });
  await revokeSessions(userId);
  await logActivity({ actorId: actor.id, action: "user.password", entityType: "user", entityId: userId, description: `Senha de ${target.name} redefinida por ${actor.name}.` });
}
