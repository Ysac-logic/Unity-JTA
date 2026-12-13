"use server";

import { verifyPassword } from "@/lib/password";
import { redirect } from "next/navigation";
import { clientIp } from "@/lib/request";
import { db } from "@/lib/db";
import { createSession, destroySession } from "@/lib/auth";
import { isStaffRole } from "@/lib/session-token";
import { DUMMY_HASH } from "@/lib/security";
import { hit, isBlocked, reset } from "@/lib/rate-limit";
import { logActivity } from "@/lib/activity";

const WINDOW = 15 * 60_000;
const MAX_PER_ACCOUNT = 5;
const MAX_PER_IP = 30;

export async function login(_: { error?: string } | undefined, fd: FormData) {
  const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(fd.get("password") ?? "").slice(0, 200);
  if (!email || !password) return { error: "Informe e-mail e senha." };

  const ip = await clientIp();
  const accKey = `login:acc:${email}`;
  const ipKey = `login:ip:${ip}`;
  if (isBlocked(accKey, MAX_PER_ACCOUNT) || isBlocked(ipKey, MAX_PER_IP)) {
    return { error: "Muitas tentativas. Aguarde alguns minutos e tente novamente." };
  }

  const user = await db.user.findUnique({ where: { email } });
  // Sempre executa o bcrypt (hash falso se o usuário não existe) para não revelar contas pelo tempo de resposta.
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.active || !valid) {
    hit(accKey, MAX_PER_ACCOUNT, WINDOW);
    hit(ipKey, MAX_PER_IP, WINDOW);
    if (user) await logActivity({ actorId: user.id, action: "auth.fail", entityType: "user", entityId: user.id, description: "Tentativa de login recusada." });
    return { error: "E-mail ou senha incorretos. Confira os dados e tente novamente." };
  }

  reset(accKey);
  await createSession(user);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await logActivity({ actorId: user.id, action: "auth.login", entityType: "user", entityId: user.id, description: "Login realizado." });
  redirect(isStaffRole(user.role) ? "/admin" : "/aluno");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
