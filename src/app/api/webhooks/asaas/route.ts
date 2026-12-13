import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { checkWebhookToken } from "@/lib/asaas";
import { logIntegration } from "@/lib/integration-log";
import { registerPayment } from "@/lib/finance";
import { dateOnly } from "@/lib/dates";
import { notifyUser } from "@/lib/notify";
import { brl } from "@/lib/labels";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { PIX: "PIX", BOLETO: "OUTRO", CREDIT_CARD: "CARTAO", DEBIT_CARD: "CARTAO", UNDEFINED: "OUTRO" };

export async function POST(req: Request) {
  const t0 = Date.now();
  if (!checkWebhookToken(req.headers.get("asaas-access-token"))) {
    await logIntegration({ service: "ASAAS", direction: "IN", event: "webhook.rejeitado", status: "ERROR", httpStatus: 401, durationMs: Date.now() - t0, error: "Token do webhook inválido ou ausente." });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: { event?: string; payment?: { id?: string; value?: number; paymentDate?: string; billingType?: string } };
  try {
    body = await req.json();
  } catch {
    await logIntegration({ service: "ASAAS", direction: "IN", event: "webhook.invalido", status: "ERROR", httpStatus: 400, error: "JSON inválido." });
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const event = String(body.event ?? "desconhecido").slice(0, 60);
  const pay = body.payment;
  try {
    if ((event === "PAYMENT_RECEIVED" || event === "PAYMENT_CONFIRMED") && pay?.id) {
      const inv = await db.invoice.findFirst({ where: { gatewayChargeId: pay.id }, include: { student: true } });
      if (inv && inv.status === "OPEN") {
        // Valida o payload antes de gravar (valor/data malformados viravam erro 500 e reenvios em loop).
        const paidAt = typeof pay.paymentDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(pay.paymentDate) ? dateOnly(pay.paymentDate) : dateOnly(new Date());
        const amountCents = typeof pay.value === "number" && Number.isFinite(pay.value) && pay.value > 0 && pay.value < 100_000 ? Math.round(pay.value * 100) : inv.amountCents;
        const res = await registerPayment({ invoiceId: inv.id, amountCents, paidAt, method: METHOD[pay.billingType ?? ""] ?? "OUTRO", notes: "Confirmado via Asaas", recordedById: null, gatewayRef: pay.id });
        if (res.created) await notifyUser(inv.student.userId, { type: "FINANCE", title: "Pagamento confirmado.", body: brl(amountCents), link: "/aluno/financeiro" });
      }
    }
    await logIntegration({ service: "ASAAS", direction: "IN", event, status: "OK", httpStatus: 200, durationMs: Date.now() - t0, summary: { event, payment: pay?.id } });
    return NextResponse.json({ received: true });
  } catch (e) {
    await logIntegration({ service: "ASAAS", direction: "IN", event, status: "ERROR", httpStatus: 500, durationMs: Date.now() - t0, summary: { event, payment: pay?.id }, error: e instanceof Error ? e.message : "Erro" });
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
