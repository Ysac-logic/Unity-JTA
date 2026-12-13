import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { staffCanManage } from "./access";
import { SESSION_COOKIE, SESSION_MAX_AGE, signSession, verifySession, isStaffRole, type Role } from "./session-token";

export async function createSession(user: { id: string; role: string; name: string; tokenVersion: number }) {
  const token = await signSession({ uid: user.id, role: user.role as Role, name: user.name, tv: user.tokenVersion });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

/** Revoga todas as sessões do usuário (troca de senha, desativação). Retorna a nova versão. */
export async function revokeSessions(userId: string) {
  const u = await db.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } }, select: { tokenVersion: true } });
  return u.tokenVersion;
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getSession() {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value);
}

/** Memoizado por requisição (React cache): layout + página + componentes fazem 1 consulta ao banco, não várias.
 * Server actions que alteram a sessão (troca de senha) rodam em requisição própria, então não leem valor velho. */
export const getCurrentUser = cache(async () => {
  const s = await getSession();
  if (!s) return null;
  const user = await db.user.findUnique({ where: { id: s.uid }, include: { student: true } });
  return user && user.active && user.tokenVersion === s.tv ? user : null;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?expirada=1");
  return user;
}

export async function requireStaff() {
  const user = await requireUser();
  if (!isStaffRole(user.role)) redirect("/aluno");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/admin");
  return user;
}

/** Cliente ainda não confirmado só acessa o onboarding (allowPending). */
export async function requireStudent({ allowPending = false } = {}) {
  const user = await requireUser();
  if (user.role !== "STUDENT" || !user.student) redirect("/admin");
  if (!allowPending && user.student.confirmationStatus === "PENDING") redirect("/aluno/onboarding");
  return { user, student: user.student };
}

/** Aluno acessa a si mesmo; equipe segue a regra de responsabilidade (src/lib/access.ts). */
export async function canAccessStudent(user: { id: string; role: string; student?: { id: string } | null }, studentId: string) {
  if (isStaffRole(user.role)) {
    const s = await db.student.findUnique({ where: { id: studentId }, select: { confirmationStatus: true, trainerId: true } });
    return !!s && staffCanManage(user, s);
  }
  return user.role === "STUDENT" && user.student?.id === studentId;
}

/** Equipe com permissão sobre o aluno, ou null. */
export async function staffFor(studentId: string) {
  const actor = await requireStaff();
  return (await canAccessStudent(actor, studentId)) ? actor : null;
}

export { isStaffRole };
