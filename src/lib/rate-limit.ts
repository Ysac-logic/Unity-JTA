// Limitador em memória (janela fixa). Adequado a uma instância única; use Redis se escalar horizontalmente.

type Entry = { count: number; resetAt: number };
// Em globalThis: o Next pode carregar este módulo em mais de uma camada; um único Map evita limites "duplicados".
const g = globalThis as unknown as { __rateLimit?: Map<string, Entry> };
const store = (g.__rateLimit ??= new Map<string, Entry>());

export function hit(key: string, limit: number, windowMs: number, now = Date.now()) {
  if (store.size > 5000) for (const [k, e] of store) if (e.resetAt <= now) store.delete(k);
  const e = store.get(key);
  if (!e || e.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  e.count++;
  return { ok: e.count <= limit, retryAfterSec: Math.ceil((e.resetAt - now) / 1000) };
}

/** Consulta sem incrementar. */
export function isBlocked(key: string, limit: number, now = Date.now()) {
  const e = store.get(key);
  return !!e && e.resetAt > now && e.count >= limit;
}

export function reset(key: string) {
  store.delete(key);
}

export function clearAll() {
  store.clear();
}
