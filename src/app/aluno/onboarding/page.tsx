import Link from "next/link";
import { CheckCircle2, ChevronRight, CircleDashed, Clock, PencilLine, UserCheck } from "lucide-react";
import { db } from "@/lib/db";
import { requireStudent } from "@/lib/auth";
import { avatarUrl } from "@/lib/clients";
import { fDateTime } from "@/lib/dates";
import { FORM_KEYS, FORM_STATUS, formStatus, getForm } from "@/lib/onboarding";
import { Card, PageHeader, Progress, cx } from "@/components/ui";
import { AutoRefresh } from "@/components/live-sync";
import { AvatarUpload } from "./avatar-upload";

export const metadata = { title: "Onboarding" };

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ salvo?: string }> }) {
  const { user, student } = await requireStudent({ allowPending: true });
  const { salvo } = await searchParams;
  const [forms, trainer] = await Promise.all([
    db.formResponse.findMany({ where: { studentId: student.id } }),
    student.trainerId ? db.user.findUnique({ where: { id: student.trainerId }, select: { name: true } }) : null,
  ]);
  const pending = student.confirmationStatus === "PENDING";
  const complete = student.onboardingStatus === "COMPLETED";

  return (
    <div className="space-y-6 pb-6">
      <PageHeader eyebrow="Seu cadastro" title={complete ? "Formulários respondidos" : `Vamos começar, ${user.name.split(" ")[0]}`} description={pending ? "Preencha os dois formulários para um personal assumir o seu acompanhamento." : "Mantenha suas informações atualizadas."} />
      {salvo && <p role="status" className="rounded-lg bg-ok-soft px-3 py-2 text-sm text-ok">Respostas salvas.</p>}

      <Card className="p-4">
        <div className="mb-2 flex items-baseline justify-between">
          <p className="font-semibold">Progresso</p>
          <p className="font-display text-2xl tnum">{student.onboardingProgress}%</p>
        </div>
        <Progress value={student.onboardingProgress} label="Progresso do onboarding" />
      </Card>

      {pending && complete && (
        <Card className="flex items-start gap-3 border-warn/40! bg-warn-soft! p-4">
          <Clock aria-hidden className="size-5 shrink-0 text-warn" />
          <p className="text-sm font-semibold">Tudo enviado. Aguardando um personal confirmar o seu cadastro.</p>
        </Card>
      )}
      {!pending && trainer && (
        <Card className="flex items-center gap-3 p-4">
          <UserCheck aria-hidden className="size-5 shrink-0 text-ok" />
          <p className="flex-1 text-sm font-semibold">{trainer.name} é o seu personal responsável.</p>
          <Link href="/aluno" className="inline-flex h-11 items-center text-sm font-semibold text-brand-text hover:underline">Ir para o início</Link>
        </Card>
      )}
      {pending && <AutoRefresh />}

      <ol className="space-y-3">
        {FORM_KEYS.map((key, i) => {
          const def = getForm(key);
          const st = formStatus(forms, key);
          const rec = forms.find((f) => f.formKey === key);
          const Icon = st === "COMPLETED" ? CheckCircle2 : st === "IN_PROGRESS" ? PencilLine : CircleDashed;
          return (
            <li key={key}>
              <Link href={`/aluno/onboarding/${def.slug}`} className="flex items-center gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-4 transition-colors hover:border-brand-text/60">
                <Icon aria-hidden className={cx("size-6 shrink-0", st === "COMPLETED" ? "text-ok" : st === "IN_PROGRESS" ? "text-warn" : "text-subtle")} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{i + 1}. {def.title}</span>
                  <span className="block text-sm text-muted">{def.description}</span>
                  <span className="mt-1 block text-xs text-subtle tnum">{FORM_STATUS[st]}{rec && ` · atualizado em ${fDateTime(rec.updatedAt)}`}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-subtle" />
              </Link>
            </li>
          );
        })}
      </ol>

      <AvatarUpload name={user.name} src={avatarUrl(user)} />
    </div>
  );
}
