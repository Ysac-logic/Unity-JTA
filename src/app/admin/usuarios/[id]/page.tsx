import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, CircleDashed, AlertTriangle, Wallet, ExternalLink } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { invoiceStatus } from "@/lib/finance";
import { fDate, fDateTime } from "@/lib/dates";
import { brl, GOALS, METHODS } from "@/lib/labels";
import { Avatar, Card, EmptyState, SectionTitle, Stat, StatusBadge, Tag, btn } from "@/components/ui";

export const metadata = { title: "Usuário" };

type Event = { at: Date; label: string; detail?: string };

export default async function UserView({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const user = await db.user.findFirst({ where: { id, role: "STUDENT" }, include: { student: true } });
  if (!user) notFound();
  const sid = user.student?.id;

  const [accountLogs, staffLogs, sessions, measures, photos, msgs, invoices, payments, sessionCount] = await Promise.all([
    db.activityLog.findMany({ where: { actorId: user.id }, orderBy: { createdAt: "desc" }, take: 30 }),
    sid ? db.activityLog.findMany({ where: { studentId: sid, actorId: { not: user.id } }, orderBy: { createdAt: "desc" }, take: 15, include: { actor: { select: { name: true } } } }) : [],
    sid ? db.workoutSession.findMany({ where: { studentId: sid }, orderBy: { finishedAt: "desc" }, take: 15 }) : [],
    sid ? db.measurement.findMany({ where: { studentId: sid }, orderBy: { createdAt: "desc" }, take: 10 }) : [],
    sid ? db.progressPhoto.findMany({ where: { studentId: sid }, orderBy: { createdAt: "desc" }, take: 10 }) : [],
    db.message.findMany({ where: { senderId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
    sid ? db.invoice.findMany({ where: { studentId: sid }, orderBy: { dueDate: "desc" }, include: { payments: { orderBy: { paidAt: "desc" } } } }) : [],
    sid ? db.payment.findMany({ where: { invoice: { studentId: sid } }, orderBy: { paidAt: "desc" }, take: 20, include: { invoice: { select: { reference: true } } } }) : [],
    sid ? db.workoutSession.count({ where: { studentId: sid } }) : 0,
  ]);

  const rows = invoices.map((i) => ({ ...i, st: invoiceStatus(i) }));
  const paid = rows.filter((i) => i.st === "PAGO");
  const late = rows.filter((i) => i.st === "ATRASO");
  const open = rows.filter((i) => i.st === "PENDENTE" || i.st === "A_VENCER");
  const totalPaid = payments.reduce((s, p) => s + p.amountCents, 0);

  const studentEvents: Event[] = [
    ...sessions.map((s) => ({ at: s.finishedAt, label: `Treino concluído: ${s.workoutName}`, detail: `${s.completedExercises}/${s.totalExercises} exercícios · ${s.completionPct}%` })),
    ...measures.map((m) => ({ at: m.createdAt, label: "Medidas registradas", detail: m.weightKg ? `${m.weightKg} kg` : undefined })),
    ...photos.map((p) => ({ at: p.createdAt, label: "Foto de progresso enviada" })),
    ...msgs.map((m) => ({ at: m.createdAt, label: "Mensagem enviada à equipe", detail: m.body.length > 80 ? `${m.body.slice(0, 80)}…` : m.body })),
    ...staffLogs.map((l) => ({ at: l.createdAt, label: l.description })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 30);

  const lastSession = sessions[0]?.finishedAt;

  return (
    <>
      <Link href="/admin/usuarios" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-fg"><ArrowLeft aria-hidden className="size-4" /> Usuários</Link>

      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <Avatar name={user.name} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-3xl uppercase leading-none sys:normal-case">{user.name}</h1>
          <p className="mt-1 truncate text-sm text-muted">{user.email}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {user.active ? <Tag tone="ok">Acesso liberado</Tag> : <Tag tone="warn">Pendente / inativo</Tag>}
            {user.student && <Tag tone={user.student.status === "ACTIVE" ? "brand" : "default"}>Aluno {user.student.status === "ACTIVE" ? "ativo" : "inativo"}</Tag>}
          </div>
        </div>
        {sid && <Link href={`/admin/alunos/${sid}`} className={btn("secondary")}>Ficha do aluno <ExternalLink aria-hidden className="size-4" /></Link>}
        <a href={`/api/usuarios/${user.id}/exportar`} className={btn("ghost")}>Exportar dados (LGPD)</a>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Último acesso" value={<span className="text-lg">{user.lastLoginAt ? fDateTime(user.lastLoginAt) : "Nunca acessou"}</span>} />
        <Stat label="Cadastro" value={<span className="text-lg">{fDate(user.createdAt)}</span>} />
        <Stat label="Treinos concluídos" value={sessionCount} hint={lastSession ? `Último: ${fDate(lastSession)}` : "Nenhum ainda"} />
        <Stat label="Total pago" value={brl(totalPaid)} icon={Wallet} tone="ok" />
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="h-conta">
          <SectionTitle id="h-conta">Conta e aluno</SectionTitle>
          <Card className="p-4">
            <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
              {[
                ["Telefone", user.phone],
                ["CPF", user.cpf],
                ["Objetivo", user.student ? (user.student.goal === "OUTRO" && user.student.goalOther ? user.student.goalOther : GOALS[user.student.goal] ?? user.student.goal) : null],
                ["Início como aluno", user.student ? fDate(user.student.startDate) : null],
                ["Nascimento", user.student?.birthDate ? fDate(user.student.birthDate) : null],
              ].map(([k, v]) => (
                <div key={k as string}><dt className="text-xs font-semibold uppercase tracking-wider text-subtle">{k}</dt><dd className="mt-0.5 font-semibold">{v || "—"}</dd></div>
              ))}
            </dl>
            {!user.student && <p className="mt-3 text-sm text-muted">Este usuário ainda não possui ficha de aluno.</p>}
          </Card>
        </section>

        <section aria-labelledby="h-conta-log">
          <SectionTitle id="h-conta-log">Atividades da conta</SectionTitle>
          <Card className="divide-y divide-line">
            {accountLogs.length === 0 && <p className="p-6 text-center text-sm text-muted">Sem registros de conta.</p>}
            {accountLogs.map((l) => (
              <div key={l.id} className="p-3.5">
                <p className="text-sm">{l.description}</p>
                <p className="text-xs text-subtle tnum">{fDateTime(l.createdAt)}</p>
              </div>
            ))}
          </Card>
        </section>
      </div>

      <section aria-labelledby="h-fin" className="mt-8">
        <SectionTitle id="h-fin">Mensalidades</SectionTitle>
        <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Pagas" value={paid.length} icon={CheckCircle2} tone="ok" />
          <Stat label="Em aberto" value={open.length} icon={CircleDashed} />
          <Stat label="Em atraso" value={late.length} icon={AlertTriangle} tone={late.length ? "brand" : undefined} />
          <Stat label="A receber" value={brl(open.concat(late).reduce((s, i) => s + i.amountCents, 0))} icon={Wallet} />
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={Wallet} title="Sem mensalidades" description="O aluno ainda não possui assinatura." />
        ) : (
          <Card className="overflow-hidden">
            <div className="hidden grid-cols-[6rem_1fr_1fr_1fr_8rem] gap-4 border-b border-line px-4 py-3 text-xs font-semibold uppercase tracking-wider text-subtle sm:grid">
              <span>Referência</span><span>Valor</span><span>Vencimento</span><span>Pagamento</span><span>Status</span>
            </div>
            <ul className="divide-y divide-line">
              {rows.map((i) => (
                <li key={i.id} className="grid grid-cols-2 items-center gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[6rem_1fr_1fr_1fr_8rem]">
                  <span className="font-semibold tnum">{i.reference.slice(5)}/{i.reference.slice(0, 4)}</span>
                  <span className="text-right tnum sm:text-left">{brl(i.amountCents)}</span>
                  <span className="text-sm text-muted tnum">{fDate(i.dueDate)}</span>
                  <span className="text-sm text-muted tnum">
                    {i.paidAt ? `${fDate(i.paidAt)}${i.method ? ` · ${METHODS[i.method] ?? i.method}` : ""}` : i.gatewayUrl ? <a href={i.gatewayUrl} target="_blank" rel="noopener noreferrer" className="text-brand-text hover:underline">Link de cobrança</a> : "—"}
                  </span>
                  <span className="justify-self-end sm:justify-self-start"><StatusBadge status={i.st} /></span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {payments.length > 0 && (
          <Card className="mt-3 divide-y divide-line">
            {payments.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 p-3.5">
                <span className="min-w-0 flex-1 text-sm">Mensalidade {p.invoice.reference.slice(5)}/{p.invoice.reference.slice(0, 4)} · {METHODS[p.method] ?? p.method}{p.gatewayRef ? " · via Asaas" : ""}</span>
                <span className="text-xs text-subtle tnum">Pago em {fDate(p.paidAt)}</span>
                <span className="font-semibold text-ok tnum">{brl(p.amountCents)}</span>
              </div>
            ))}
          </Card>
        )}
      </section>

      <section aria-labelledby="h-aluno-log" className="mt-8">
        <SectionTitle id="h-aluno-log">Atividades como aluno</SectionTitle>
        <Card className="divide-y divide-line">
          {studentEvents.length === 0 && <p className="p-6 text-center text-sm text-muted">Sem atividades como aluno.</p>}
          {studentEvents.map((e, n) => (
            <div key={n} className="p-3.5">
              <p className="text-sm font-semibold">{e.label}</p>
              {e.detail && <p className="text-sm text-muted">{e.detail}</p>}
              <p className="text-xs text-subtle tnum">{fDateTime(e.at)}</p>
            </div>
          ))}
        </Card>
      </section>
    </>
  );
}
