import { db } from "./db";
import { addDays, addMonths, diffDays, today, fDate } from "./dates";
import { brl } from "./labels";

import type { PayStatus } from "./pay-status";
export { PAY_STATUS, type PayStatus } from "./pay-status";

/** Janela (em dias) em que uma mensalidade em aberto passa a ser "A vencer". */
export const DUE_SOON_DAYS = 5;

export function invoiceStatus(inv: { status: string; dueDate: Date }, ref = today()): PayStatus {
  if (inv.status === "PAID") return "PAGO";
  if (inv.status === "CANCELED") return "CANCELADO";
  const d = diffDays(inv.dueDate, ref);
  if (d < 0) return "ATRASO";
  if (d <= DUE_SOON_DAYS) return "A_VENCER";
  return "PENDENTE";
}

export const reference = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** Intervalo mínimo entre varreduras globais (por instância). As ações que mudam o financeiro já gravam inline;
 * a varredura é só rede de segurança e alertas por data, então não precisa rodar a cada página aberta. */
const SYNC_EVERY_MS = 5 * 60_000;

/** Executa fn no máximo uma vez por intervalo; chamadas simultâneas compartilham a mesma execução.
 * Estado em globalThis para valer entre as camadas em que o Next empacota este módulo. */
type ThrottleState = { last: number; running: Promise<void> | null };
const tg = globalThis as unknown as { __throttle?: Map<string, ThrottleState> };
function throttled(key: string, fn: () => Promise<void>) {
  const states = (tg.__throttle ??= new Map());
  return (opts: { force?: boolean } = {}) => {
    const st = states.get(key) ?? { last: 0, running: null };
    states.set(key, st);
    if (st.running) return st.running;
    if (!opts.force && Date.now() - st.last < SYNC_EVERY_MS) return Promise.resolve();
    st.running = fn()
      .then(() => void (st.last = Date.now()))
      .finally(() => void (st.running = null));
    return st.running;
  };
}

/** Garante que toda assinatura ativa possua a mensalidade do próximo vencimento (1 SELECT + 1 INSERT em lote). */
export const syncInvoices = throttled("invoices", async () => {
  const subs = await db.subscription.findMany({ where: { status: "ACTIVE", student: { status: "ACTIVE" } }, select: { id: true, studentId: true, amountCents: true, nextDueDate: true } });
  if (!subs.length) return;
  await db.invoice.createMany({
    data: subs.map((s) => ({ subscriptionId: s.id, studentId: s.studentId, amountCents: s.amountCents, dueDate: s.nextDueDate, reference: reference(s.nextDueDate) })),
    skipDuplicates: true, // única (subscriptionId, dueDate): ON CONFLICT DO NOTHING
  });
});

/** Registra pagamento, quita a mensalidade e avança o ciclo mensal. */
export async function registerPayment(input: {
  invoiceId: string;
  amountCents: number;
  paidAt: Date;
  method: string;
  notes?: string | null;
  recordedById: string | null;
  gatewayRef?: string | null;
}) {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: input.invoiceId }, include: { subscription: { include: { plan: true } } } });
  const created = await db.$transaction(async (tx) => {
    // UPDATE condicional: só quem quita a mensalidade em aberto registra o pagamento. Evita pagamento duplicado
    // em duplo clique, abas simultâneas ou webhooks repetidos/simultâneos.
    const claim = await tx.invoice.updateMany({ where: { id: inv.id, status: "OPEN" }, data: { status: "PAID", paidAt: input.paidAt, method: input.method } });
    if (claim.count === 0) return false;
    await tx.payment.create({
      data: {
        invoiceId: inv.id,
        amountCents: input.amountCents,
        paidAt: input.paidAt,
        method: input.method,
        notes: input.notes,
        recordedById: input.recordedById,
        gatewayRef: input.gatewayRef,
      },
    });
    // Relê a assinatura dentro da transação (nextDueDate pode ter mudado desde a leitura acima).
    const sub = await tx.subscription.findUniqueOrThrow({ where: { id: inv.subscriptionId }, include: { plan: { select: { intervalMonths: true } } } });
    if (sub.status === "ACTIVE" && inv.dueDate.getTime() >= sub.nextDueDate.getTime()) {
      const next = addMonths(inv.dueDate, sub.plan?.intervalMonths ?? 1);
      await tx.subscription.update({ where: { id: sub.id }, data: { nextDueDate: next } });
      await tx.invoice.upsert({
        where: { subscriptionId_dueDate: { subscriptionId: sub.id, dueDate: next } },
        update: {},
        create: { subscriptionId: sub.id, studentId: sub.studentId, amountCents: sub.amountCents, dueDate: next, reference: reference(next) },
      });
    }
    return true;
  });
  return Object.assign(inv, { created });
}

/** Gera notificações financeiras (deduplicadas) para alunos e para a equipe: lê só o que vence amanhã ou está
 * em atraso e grava tudo em um INSERT ... ON CONFLICT DO NOTHING (dedupeKey é única). */
const runFinanceAlerts = throttled("alerts", async () => {
  await syncInvoices({ force: true });
  const ref = today();
  const open = await db.invoice.findMany({
    where: { status: "OPEN", subscription: { status: "ACTIVE" }, dueDate: { lt: addDays(ref, 2) } },
    select: { id: true, studentId: true, amountCents: true, dueDate: true, student: { select: { userId: true, user: { select: { name: true } } } } },
  });
  const rows: { audience: string; userId?: string; type: string; title: string; body?: string; link: string; dedupeKey: string }[] = [];
  for (const inv of open) {
    const d = diffDays(inv.dueDate, ref);
    const name = inv.student.user.name.split(" ")[0];
    const link = `/admin/alunos/${inv.studentId}?tab=financeiro`;
    if (d === 1) {
      rows.push({ audience: "USER", userId: inv.student.userId, type: "FINANCE", title: "Sua mensalidade vence amanhã.", body: `${brl(inv.amountCents)} · vencimento ${fDate(inv.dueDate)}`, link: "/aluno/financeiro", dedupeKey: `due1:${inv.id}` });
      rows.push({ audience: "STAFF", type: "FINANCE", title: `A mensalidade de ${name} vence amanhã.`, link, dedupeKey: `staff-due1:${inv.id}` });
    }
    if (d < 0) {
      rows.push({ audience: "USER", userId: inv.student.userId, type: "FINANCE", title: "Sua mensalidade está pendente.", body: `Vencida em ${fDate(inv.dueDate)}. Fale com a equipe se precisar.`, link: "/aluno/financeiro", dedupeKey: `late:${inv.id}` });
      rows.push({ audience: "STAFF", type: "FINANCE", title: `A mensalidade de ${name} está em atraso.`, link, dedupeKey: `staff-late:${inv.id}` });
    }
  }
  for (let i = 0; i < rows.length; i += 1000) await db.notification.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true });
});

export const syncFinanceAlerts = (opts: { force?: boolean } = {}) => runFinanceAlerts(opts);
