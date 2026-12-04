import "server-only";
import { db } from "./db";

export type LogInput = {
  service: string;
  direction: "OUT" | "IN";
  event: string;
  status: "OK" | "ERROR";
  httpStatus?: number | null;
  durationMs?: number | null;
  summary?: unknown;
  error?: string | null;
};

const SENSITIVE = /token|key|secret|password|senha|cpf|cnpj|card|authorization/i;

/** Resume um payload para o log: remove campos sensíveis e limita o tamanho. */
export function redact(v: unknown, depth = 0): unknown {
  if (v == null || typeof v !== "object") return typeof v === "string" && v.length > 200 ? `${v.slice(0, 200)}…` : v;
  if (depth > 3) return "[…]";
  if (Array.isArray(v)) return v.slice(0, 5).map((x) => redact(x, depth + 1));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SENSITIVE.test(k) ? "[oculto]" : redact(x, depth + 1)]));
}

function toSummary(v: unknown) {
  if (v == null) return null;
  const s = typeof v === "string" ? v : JSON.stringify(redact(v));
  return s.length > 1000 ? `${s.slice(0, 1000)}…` : s;
}

/** Nunca lança: falha de log não pode derrubar a operação principal. */
export async function logIntegration(i: LogInput) {
  try {
    await db.integrationLog.create({
      data: { service: i.service, direction: i.direction, event: i.event, status: i.status, httpStatus: i.httpStatus ?? null, durationMs: i.durationMs ?? null, summary: toSummary(i.summary), error: i.error?.slice(0, 500) ?? null },
    });
    if (Math.random() < 0.02) await db.integrationLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 90 * 864e5) } } });
  } catch (e) {
    console.error("[integration-log]", e);
  }
}
