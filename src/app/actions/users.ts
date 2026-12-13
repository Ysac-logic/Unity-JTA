"use server";

import { hashPassword } from "@/lib/password";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { createSession, requireAdmin, revokeSessions } from "@/lib/auth";
import { passwordError } from "@/lib/security";
import { hit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request";
import { logActivity } from "@/lib/activity";
import { deletePhotoFile } from "@/lib/photos";
import { str } from "@/lib/labels";
import { isValidCpf, onlyDigits } from "@/lib/cpf";
import { announceNewClient, bumpRev } from "@/lib/clients";
import { isUniqueViolation } from "@/lib/db-errors";

type State = { error?: string; ok?: boolean } | undefined;

function parse(fd: FormData) {
  return {
    name: str(fd.get("name"))?.slice(0, 120) ?? null,
    email: str(fd.get("email"))?.toLowerCase().slice(0, 254),
    phone: str(fd.get("phone"))?.slice(0, 30) ?? null,
    cpf: onlyDigits(String(fd.get("cpf") ?? "")) || null,
    password: String(fd.get("password") ?? ""),
  };
}

async function cpfError(cpf: string | null, selfId?: string, required = true) {
  if (!cpf) return required ? "Informe o CPF." : null;
  if (!isValidCpf(cpf)) return "CPF inválido.";
  const clash = await db.user.findUnique({ where: { cpf } });
  if (clash && clash.id !== selfId) return "Já existe um cadastro com este CPF.";
  return null;
}

/** Cadastro público: o cliente entra só para o onboarding; o acompanhamento começa após a confirmação. */
export async function registerStudent(_: State, fd: FormData): Promise<State> {
  const { name, email, phone, cpf, password } = parse(fd);
  const rl = hit(`register:${await clientIp()}`, 5, 60 * 60_000);
  if (!rl.ok) return { error: "Muitas tentativas de cadastro. Tente novamente mais tarde." };
  if (!name || !email) return { error: "Nome e e-mail são obrigatórios." };
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "Informe um e-mail válido." };
  if (!cpf) return { error: "Informe o CPF." };
  if (!isValidCpf(cpf)) return { error: "CPF inválido." };
  const pe = passwordError(password);
  if (pe) return { error: pe };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "As senhas não conferem." };
  if (fd.get("consent") !== "on") return { error: "É necessário aceitar a Política de Privacidade e os Termos de Uso." };
  // Com login automático é preciso avisar que a conta existe; o limite por IP acima contém sondagens.
  const exists = await db.user.findFirst({ where: { OR: [{ email }, { cpf }] }, select: { id: true } });
  if (exists) return { error: "Já existe uma conta com este e-mail ou CPF. Use a opção Entrar." };
  const passwordHash = await hashPassword(password);
  let created;
  try {
    created = await db.student.create({
      data: {
        status: "INACTIVE",
        confirmationStatus: "PENDING",
        user: { create: { name, email, phone, cpf, role: "STUDENT", lastLoginAt: new Date(), passwordHash } },
      },
      include: { user: true },
    });
  } catch (e) {
    // Dois envios simultâneos com o mesmo e-mail/CPF: a chave única do banco decide; o perdedor recebe a mesma mensagem.
    if (isUniqueViolation(e)) return { error: "Já existe uma conta com este e-mail ou CPF. Use a opção Entrar." };
    throw e;
  }
  await announceNewClient(created.id);
  await createSession(created.user);
  await logActivity({ actorId: created.userId, action: "auth.register", entityType: "user", entityId: created.userId, studentId: created.id, description: "Cadastro realizado com login automático." });
  redirect("/aluno/onboarding");
}

export async function createUser(_: State, fd: FormData): Promise<State> {
  const admin = await requireAdmin();
  const { name, email, phone, cpf, password } = parse(fd);
  if (!name || !email) return { error: "Nome e e-mail são obrigatórios." };
  const ce = await cpfError(cpf);
  if (ce) return { error: ce };
  const pe = passwordError(password);
  if (pe) return { error: pe };
  if (await db.user.findUnique({ where: { email } })) return { error: "Já existe um usuário com este e-mail." };
  const passwordHash = await hashPassword(password);
  const s = await db.student
    .create({ data: { status: "INACTIVE", confirmationStatus: "PENDING", user: { create: { name, email, phone, cpf, role: "STUDENT", passwordHash } } } })
    .catch((e) => (isUniqueViolation(e) ? null : Promise.reject(e)));
  if (!s) return { error: "Já existe um usuário com este e-mail ou CPF." };
  await announceNewClient(s.id);
  await logActivity({ actorId: admin.id, action: "user.create", entityType: "student", entityId: s.id, studentId: s.id, description: `Aluno ${name} cadastrado por ${admin.name}.` });
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

export async function updateUser(userId: string, fd: FormData) {
  const admin = await requireAdmin();
  const { name, email, phone, cpf, password } = parse(fd);
  const target = await db.user.findUnique({ where: { id: userId }, include: { student: true } });
  if (!target?.student || !name || !email) return;
  const clash = await db.user.findUnique({ where: { email } });
  if (clash && clash.id !== userId) return;
  if (await cpfError(cpf, userId, false)) return;
  const active = fd.get("active") === "on";
  const newPwd = password ? passwordError(password) : null;
  if (newPwd) return;
  const saved = await db.user
    .update({
      where: { id: userId },
      data: {
        name, email, phone, cpf, active,
        ...(password && { passwordHash: await hashPassword(password) }),
        student: { update: { status: active && target.student.confirmationStatus === "CONFIRMED" ? "ACTIVE" : "INACTIVE" } },
      },
    })
    .catch((e) => (isUniqueViolation(e) ? null : Promise.reject(e)));
  if (!saved) return;
  await bumpRev();
  if (password || !active) await revokeSessions(userId);
  await logActivity({ actorId: admin.id, action: "user.update", entityType: "student", entityId: target.student.id, studentId: target.student.id, description: `Usuário ${name} editado por ${admin.name}.` });
  revalidatePath("/admin/usuarios");
}

export async function approveUser(userId: string) {
  const admin = await requireAdmin();
  const target = await db.user.findUnique({ where: { id: userId }, include: { student: true } });
  if (!target?.student) return;
  await db.user.update({ where: { id: userId }, data: { active: true, ...(target.student.confirmationStatus === "CONFIRMED" && { student: { update: { status: "ACTIVE" } } }) } });
  await logActivity({ actorId: admin.id, action: "user.approve", entityType: "student", entityId: target.student.id, studentId: target.student.id, description: `Cadastro de ${target.name} aprovado por ${admin.name}.` });
  revalidatePath("/admin/usuarios");
}

export async function deleteUser(userId: string) {
  const admin = await requireAdmin();
  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target || target.role !== "STUDENT") return;
  const photos = await db.progressPhoto.findMany({ where: { student: { userId } }, select: { filePath: true } });
  await db.user.delete({ where: { id: userId } });
  await bumpRev();
  if (target.avatarPath) await deletePhotoFile(target.avatarPath);
  await Promise.all(photos.map((p) => deletePhotoFile(p.filePath))); // LGPD: remove também os arquivos de fotos
  await logActivity({ actorId: admin.id, action: "user.delete", entityType: "user", entityId: userId, description: `Usuário ${target.name} excluído por ${admin.name}.` });
  revalidatePath("/admin/usuarios");
  revalidatePath("/admin/alunos");
}
