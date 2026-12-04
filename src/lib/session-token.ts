import { SignJWT, jwtVerify } from "jose";

export type Role = "ADMIN" | "TRAINER" | "STUDENT";
/** tv = tokenVersion do usuário; incrementar no banco revoga todas as sessões emitidas antes. */
export type SessionPayload = { uid: string; role: Role; name: string; tv: number };

export const SESSION_COOKIE = "luj_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

const DEV_SECRET = "dev-secret-low-unity-jta";

export function getSecret() {
  const s = process.env.AUTH_SECRET;
  if (process.env.NODE_ENV === "production") {
    if (!s || s.length < 32 || s === DEV_SECRET) throw new Error("AUTH_SECRET ausente ou fraco (mínimo de 32 caracteres) em produção.");
    return new TextEncoder().encode(s);
  }
  return new TextEncoder().encode(s || DEV_SECRET);
}

export async function signSession(p: SessionPayload) {
  return new SignJWT(p).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${SESSION_MAX_AGE}s`).sign(getSecret());
}

export async function verifySession(token?: string): Promise<SessionPayload | null> {
  if (!token) return null;
  const key = getSecret(); // em produção sem segredo forte, falha de forma explícita (não "aceita tudo")
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (typeof payload.uid !== "string" || typeof payload.tv !== "number") return null;
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

export const isStaffRole = (r?: string) => r === "ADMIN" || r === "TRAINER";
