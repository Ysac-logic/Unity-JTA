import "server-only";
import { timingSafeEqual } from "node:crypto";
import { logIntegration } from "./integration-log";

// Configuração somente por variáveis de ambiente (não editável pela UI):
//   ASAAS_API_KEY        chave da API (painel Asaas → Integrações)
//   ASAAS_ENV            "sandbox" (padrão) ou "production"
//   ASAAS_WEBHOOK_TOKEN  token definido ao criar o webhook no Asaas (>= 32 caracteres)
const BASES = { sandbox: "https://api-sandbox.asaas.com/v3", production: "https://api.asaas.com/v3" } as const;

export function asaasConfig() {
  const apiKey = process.env.ASAAS_API_KEY?.trim() || "";
  const webhookToken = process.env.ASAAS_WEBHOOK_TOKEN?.trim() || "";
  const env = process.env.ASAAS_ENV === "production" ? "production" : "sandbox";
  return {
    env,
    base: BASES[env],
    hasKey: !!apiKey,
    keyHint: apiKey ? `••••${apiKey.slice(-4)}` : null,
    hasWebhookToken: webhookToken.length >= 32,
    apiKey,
    webhookToken,
  } as const;
}

export function checkWebhookToken(received: string | null) {
  const { webhookToken } = asaasConfig();
  if (webhookToken.length < 32 || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(webhookToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Res<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(event: string, method: "GET" | "POST", path: string, body?: unknown): Promise<Res<T>> {
  const c = asaasConfig();
  if (!c.hasKey) {
    await logIntegration({ service: "ASAAS", direction: "OUT", event, status: "ERROR", error: "ASAAS_API_KEY não configurada." });
    return { ok: false, error: "Asaas não configurado (ASAAS_API_KEY)." };
  }
  const t0 = Date.now();
  try {
    const r = await fetch(`${c.base}${path}`, {
      method,
      headers: { "Content-Type": "application/json", access_token: c.apiKey, "User-Agent": "low-unity-jta" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const json = (await r.json().catch(() => null)) as (T & { errors?: { description?: string }[] }) | null;
    const ms = Date.now() - t0;
    if (!r.ok) {
      const msg = json?.errors?.map((e) => e.description).filter(Boolean).join("; ") || `HTTP ${r.status}`;
      await logIntegration({ service: "ASAAS", direction: "OUT", event, status: "ERROR", httpStatus: r.status, durationMs: ms, summary: { method, path }, error: msg });
      return { ok: false, error: msg };
    }
    await logIntegration({ service: "ASAAS", direction: "OUT", event, status: "OK", httpStatus: r.status, durationMs: ms, summary: { method, path } });
    return { ok: true, data: json as T };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Falha de rede";
    await logIntegration({ service: "ASAAS", direction: "OUT", event, status: "ERROR", durationMs: Date.now() - t0, summary: { method, path }, error: msg });
    return { ok: false, error: msg };
  }
}

export const asaasPing = () => call<{ balance: number }>("ping", "GET", "/finance/balance");

export const asaasCreateCustomer = (c: { name: string; email: string; cpfCnpj: string; mobilePhone?: string | null; externalReference: string }) =>
  call<{ id: string }>("customer.create", "POST", "/customers", { ...c, mobilePhone: c.mobilePhone || undefined });

export const asaasCreatePayment = (p: { customer: string; value: number; dueDate: string; description: string; externalReference: string }) =>
  call<{ id: string; invoiceUrl: string }>("payment.create", "POST", "/payments", { ...p, billingType: "UNDEFINED" });
