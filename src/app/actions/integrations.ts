"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { asaasCreateCustomer, asaasCreatePayment, asaasPing } from "@/lib/asaas";
import { fDate, today, ymd } from "@/lib/dates";

const back = (msg: string, ok: boolean) => redirect(`/admin/integracoes?${ok ? "ok" : "erro"}=${encodeURIComponent(msg)}`);

export async function testAsaas() {
  await requireAdmin();
  const r = await asaasPing();
  return r.ok ? back("Conexão com o Asaas OK.", true) : back(`Falha ao conectar: ${r.error}`, false);
}

/** Cria no Asaas a cobrança das mensalidades em aberto que ainda não têm uma. */
export async function generateAsaasCharges() {
  const admin = await requireAdmin();
  const invoices = await db.invoice.findMany({
    where: { status: "OPEN", gatewayChargeId: null, subscription: { status: "ACTIVE" } },
    orderBy: { dueDate: "asc" },
    take: 50,
    include: { subscription: true, student: { include: { user: true } } },
  });
  if (!invoices.length) return back("Nenhuma mensalidade em aberto sem cobrança.", true);

  let created = 0;
  const failures: string[] = [];
  for (const inv of invoices) {
    const u = inv.student.user;
    const name = u.name.split(" ")[0];
    // Reserva atômica: com duplo clique ou dois admins ao mesmo tempo, só uma execução cria a cobrança no Asaas
    // (evita cobrar o aluno em dobro). A marca é desfeita se a criação falhar.
    const claimMark = `PENDING:${randomUUID()}`;
    const claimed = await db.invoice.updateMany({ where: { id: inv.id, gatewayChargeId: null, status: "OPEN" }, data: { gatewayChargeId: claimMark } });
    if (claimed.count === 0) continue;
    const release = () => db.invoice.updateMany({ where: { id: inv.id, gatewayChargeId: claimMark }, data: { gatewayChargeId: null } });
    let customerId = inv.subscription.gatewayCustomerId;
    if (!customerId) {
      const cpf = u.cpf?.replace(/\D/g, "");
      if (!cpf) { failures.push(`${name}: sem CPF`); await release(); continue; }
      const c = await asaasCreateCustomer({ name: u.name, email: u.email, cpfCnpj: cpf, mobilePhone: u.phone?.replace(/\D/g, ""), externalReference: inv.studentId });
      if (!c.ok) { failures.push(`${name}: ${c.error}`); await release(); continue; }
      customerId = c.data.id;
      await db.subscription.update({ where: { id: inv.subscriptionId }, data: { gatewayProvider: "ASAAS", gatewayCustomerId: customerId } });
    }
    // O Asaas recusa vencimento no passado: mensalidades vencidas são cobradas a partir de hoje.
    const due = inv.dueDate < today() ? today() : inv.dueDate;
    const p = await asaasCreatePayment({ customer: customerId, value: inv.amountCents / 100, dueDate: ymd(due), description: `Mensalidade ${inv.reference} — LOW UNITY JTA`, externalReference: inv.id });
    if (!p.ok) { failures.push(`${name}: ${p.error}`); await release(); continue; }
    await db.invoice.updateMany({ where: { id: inv.id, gatewayChargeId: claimMark }, data: { gatewayChargeId: p.data.id, gatewayUrl: p.data.invoiceUrl } });
    created++;
  }
  await logActivity({ actorId: admin.id, action: "asaas.charges", entityType: "integration", description: `${admin.name} gerou ${created} cobrança(s) no Asaas em ${fDate(new Date())}.` });
  if (failures.length) return back(`${created} criada(s). Falhas: ${failures.slice(0, 3).join(" · ")}${failures.length > 3 ? ` (+${failures.length - 3})` : ""}`, created > 0);
  return back(`${created} cobrança(s) criada(s) no Asaas.`, true);
}
