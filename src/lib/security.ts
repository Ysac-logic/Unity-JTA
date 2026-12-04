// Utilidades de segurança puras (sem "server-only") para facilitar testes.

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // limite do bcrypt
export const BCRYPT_COST = 12;

/** Retorna mensagem de erro ou null se a senha é aceitável. */
export function passwordError(pwd: string): string | null {
  if (pwd.length < PASSWORD_MIN) return `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`;
  if (new TextEncoder().encode(pwd).length > PASSWORD_MAX) return `A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`;
  if (!/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) return "Use letras e números na senha.";
  return null;
}

/** Aceita apenas URLs http(s); bloqueia javascript:, data:, etc. */
export function safeHttpUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

export const clampInt = (v: unknown, min: number, max: number, fallback = min) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export const clampNum = (v: unknown, min: number, max: number): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

/** Valor de hash válido, usado para igualar o tempo de resposta quando o e-mail não existe. */
export const DUMMY_HASH = "$2a$12$YxOXWOQCCqSBNPiuCnsTQugfQVhKA5gax/VXwF7J0Dr0Lv6TT3vsq";
