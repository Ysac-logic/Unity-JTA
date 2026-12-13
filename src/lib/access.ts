// Regras de acesso da equipe aos clientes (puras, usadas no servidor e nos testes).
import type { Prisma } from "@prisma/client";

export type Viewer = { id: string; role: string };
export type Care = { confirmationStatus: string; trainerId: string | null };

/** ADMIN gerencia todos. TRAINER só confirmados que são seus ou ainda sem responsável. */
export function staffCanManage(viewer: Viewer, student: Care) {
  if (viewer.role === "ADMIN") return true;
  if (viewer.role !== "TRAINER" || student.confirmationStatus !== "CONFIRMED") return false;
  return student.trainerId === null || student.trainerId === viewer.id;
}

/** Filtro Prisma para listagens de acompanhamento (clientes pendentes ficam em "Novos Clientes"). */
export function studentScope(viewer: Viewer): Prisma.StudentWhereInput {
  if (viewer.role === "ADMIN") return { confirmationStatus: "CONFIRMED" };
  if (viewer.role === "TRAINER") return { confirmationStatus: "CONFIRMED", OR: [{ trainerId: null }, { trainerId: viewer.id }] };
  return { id: "__none__" };
}

/** Histórico visível: ADMIN vê tudo. TRAINER vê o que envolve seus alunos e eventos gerais da equipe,
 * mas não eventos de conta (auth.* / user.*: logins, falhas de login, senhas, exclusões) de outras pessoas. */
export function activityScope(viewer: Viewer): Prisma.ActivityLogWhereInput {
  if (viewer.role === "ADMIN") return {};
  return {
    OR: [
      { student: studentScope(viewer) },
      { studentId: null, actorId: viewer.id },
      { studentId: null, NOT: [{ action: { startsWith: "auth." } }, { action: { startsWith: "user." } }] },
    ],
  };
}

/** Notificações visíveis para um membro da equipe: caixa compartilhada + as endereçadas a ele. */
export const staffInbox = (userId: string): Prisma.NotificationWhereInput => ({ OR: [{ audience: "STAFF" }, { audience: "USER", userId }] });

export function maskCpf(cpf: string | null | undefined) {
  const d = (cpf ?? "").replace(/\D/g, "");
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : d ? "***" : "";
}

export function maskPhone(phone: string | null | undefined) {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 4 ? `•••• ${d.slice(-4)}` : "";
}
