import Link from "next/link";
import { redirect } from "next/navigation";
import { Users } from "lucide-react";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { avatarUrl } from "@/lib/clients";
import { fDate } from "@/lib/dates";
import { GOALS } from "@/lib/labels";
import { parseAnswers } from "@/lib/onboarding";
import { Avatar, ButtonLink, Card, EmptyState, PageHeader, Tag } from "@/components/ui";

export const metadata = { title: "Meus Alunos" };

const LINKS = [["formulario", "Formulários e equipamentos"], ["treinos", "Treinos"], ["evolucao", "Evolução"], ["historico", "Histórico"], ["financeiro", "Financeiro"]] as const;

export default async function MyStudents() {
  const user = await requireStaff();
  if (user.role !== "TRAINER") redirect("/admin/novos-clientes");
  const students = await db.student.findMany({
    where: { trainerId: user.id, confirmationStatus: "CONFIRMED" },
    orderBy: { user: { name: "asc" } },
    include: { user: true, forms: true, subscriptions: { where: { status: "ACTIVE" }, take: 1, include: { plan: true } } },
  });

  return (
    <>
      <PageHeader eyebrow="Sua responsabilidade" title="Meus Alunos" description={`${students.length} aluno${students.length === 1 ? "" : "s"} sob seu acompanhamento.`} />
      {students.length === 0 ? (
        <EmptyState icon={Users} title="Nenhum aluno vinculado a você" description="Confirme um cliente em Novos Clientes para ele aparecer aqui." action={<ButtonLink href="/admin/novos-clientes">Ver novos clientes</ButtonLink>} />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {students.map((s) => {
            const plan = s.subscriptions[0]?.plan?.name ?? parseAnswers(s.forms.find((f) => f.formKey === "PERSONAL")?.answers).plan;
            const hasForm = s.forms.some((f) => f.status === "COMPLETED");
            return (
              <li key={s.id}>
                <Card className="h-full p-4">
                  <Link href={`/admin/alunos/${s.id}`} className="flex items-center gap-3 rounded-lg hover:text-brand-text">
                    <Avatar name={s.user.name} size={48} src={avatarUrl(s.user)} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold [overflow-wrap:anywhere]">{s.user.name}</span>
                      <span className="block text-sm text-muted">{GOALS[s.goal]} · {typeof plan === "string" ? plan : "sem plano"}</span>
                      <span className="block text-xs text-subtle tnum">{s.confirmedAt ? `Confirmado em ${fDate(s.confirmedAt)}` : `Aluno desde ${fDate(s.startDate)}`}</span>
                    </span>
                    {s.status === "INACTIVE" && <Tag>Inativo</Tag>}
                  </Link>
                  <nav aria-label={`Atalhos de ${s.user.name}`} className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                    {LINKS.filter(([k]) => k !== "formulario" || hasForm).map(([k, l]) => (
                      <ButtonLink key={k} href={`/admin/alunos/${s.id}?tab=${k}`} variant="secondary" size="sm" className="h-11">{l}</ButtonLink>
                    ))}
                  </nav>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
