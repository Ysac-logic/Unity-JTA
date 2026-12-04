import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { activePlanNames, formDraft } from "@/lib/clients";
import { formKeyFromSlug, getForm } from "@/lib/onboarding";
import { PageHeader } from "@/components/ui";
import { FormEditor } from "./form-editor";

export const metadata = { title: "Formulário" };

export default async function FormPage({ params }: { params: Promise<{ form: string }> }) {
  const { user, student } = await requireStudent({ allowPending: true });
  const key = formKeyFromSlug((await params).form);
  if (!key) notFound();
  const [{ answers, record, cpfLocked }, plans] = await Promise.all([formDraft(student.id, key), activePlanNames()]);
  if (typeof answers.plan === "string" && !plans.includes(answers.plan) && answers.plan !== "Ainda não definido") plans.push(answers.plan);
  const def = getForm(key, plans);
  return (
    <div className="pb-8">
      <Link href="/aluno/onboarding" className="mb-4 inline-flex h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-fg">
        <ArrowLeft aria-hidden className="size-4" /> Onboarding
      </Link>
      <PageHeader eyebrow="Formulário" title={def.title} description="Campos com * são obrigatórios." />
      <FormEditor def={def} initial={answers} completed={record?.status === "COMPLETED"} cpfLocked={cpfLocked} email={user.email} />
    </div>
  );
}
