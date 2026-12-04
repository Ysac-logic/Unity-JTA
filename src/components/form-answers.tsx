import { Check, Minus, PencilLine, CircleDashed } from "lucide-react";
import { db } from "@/lib/db";
import { activePlanNames } from "@/lib/clients";
import { maskCpf } from "@/lib/access";
import { formatCpf } from "@/lib/cpf";
import { fDate, fDateTime, dateOnly } from "@/lib/dates";
import { FORM_KEYS, FORM_STATUS, formStatus, getForm, isMinor, isVisible, parseAnswers, type Answers, type FieldDef } from "@/lib/onboarding";
import { Card, SectionTitle, Tag, cx } from "./ui";
import { EquipmentArt } from "./equipment-art";

/** Respostas do onboarding. A página que usa este componente já deve ter validado o acesso. */
export async function FormAnswers({ studentId, fullCpf }: { studentId: string; fullCpf: boolean }) {
  const [s, plans] = await Promise.all([db.student.findUniqueOrThrow({ where: { id: studentId }, include: { user: true, forms: true } }), activePlanNames()]);
  const cpf = (v: string) => (fullCpf ? formatCpf(v) : maskCpf(v));

  return (
    <div className="space-y-10">
      {FORM_KEYS.map((key) => {
        const def = getForm(key, plans);
        const record = s.forms.find((f) => f.formKey === key);
        const status = formStatus(s.forms, key);
        if (!record || status !== "COMPLETED") {
          return (
            <section key={key}>
              <SectionTitle>{def.title}</SectionTitle>
              <Card className="flex items-center gap-3 p-4 text-sm text-muted">
                {status === "IN_PROGRESS" ? <PencilLine aria-hidden className="size-5 text-warn" /> : <CircleDashed aria-hidden className="size-5" />}
                {FORM_STATUS[status]}. As respostas aparecem quando o cliente concluir este formulário.
              </Card>
            </section>
          );
        }
        const a: Answers = parseAnswers(record.answers);
        if (key === "PERSONAL" && s.user.cpf) a.cpf = s.user.cpf;
        return (
          <section key={key} aria-label={def.title}>
            <SectionTitle>{def.title}</SectionTitle>
            <p className="mb-4 text-sm text-subtle tnum">Concluído em {fDateTime(record.completedAt)} · última atualização {fDateTime(record.updatedAt)}</p>
            <div className="space-y-4">
              {key === "PERSONAL" && (
                <Card className="p-4">
                  <h3 className="mb-3 font-semibold">Conta</h3>
                  <dl className="grid gap-3 sm:grid-cols-2"><Answer label="E-mail" value={s.user.email} /></dl>
                </Card>
              )}
              {def.sections.map((sec) => {
                if (sec.minorOnly && !isMinor(a)) return null;
                return (
                  <Card key={sec.title} className="p-4">
                    <h3 className="mb-3 font-semibold">{sec.title}</h3>
                    <dl className="grid gap-4 sm:grid-cols-2">
                      {sec.fields.filter((f) => isVisible(f, a)).map((f) => (f.type === "multi" ? <Choices key={f.id} field={f} value={a[f.id]} /> : <Answer key={f.id} label={f.label} value={display(f, a[f.id], cpf)} wide={f.wide} />))}
                    </dl>
                  </Card>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function display(f: FieldDef, v: string | string[] | undefined, cpf: (v: string) => string) {
  if (typeof v !== "string" || !v) return null;
  if (f.type === "cpf") return cpf(v);
  if (f.type === "date") return fDate(dateOnly(v));
  const label = f.options?.find((o) => o.v === v)?.l ?? v;
  return f.unit ? `${label} ${f.unit}` : label;
}

function Answer({ label, value, wide }: { label: string; value: string | null; wide?: boolean }) {
  return (
    <div className={cx("min-w-0", wide && "sm:col-span-2")}>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={cx("mt-0.5 whitespace-pre-line [overflow-wrap:anywhere]", value ? "font-semibold" : "text-subtle")}>{value ?? "Não informado"}</dd>
    </div>
  );
}

function Choices({ field, value }: { field: FieldDef; value: string | string[] | undefined }) {
  const chosen = new Set(Array.isArray(value) ? value : []);
  const options = field.options!;
  return (
    <div className="sm:col-span-2">
      <dt className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted">
        {field.label} <Tag tone={chosen.size ? "ok" : "default"}>{chosen.size} selecionado{chosen.size === 1 ? "" : "s"}</Tag>
      </dt>
      <dd>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {options.map((o) => {
            const on = chosen.has(o.v);
            return (
              <li key={o.v} data-selected={on} className={cx("flex flex-col items-center gap-2 rounded-xl border p-3 text-center", on ? "border-brand-text bg-brand-soft" : "border-dashed border-line text-subtle")}>
                <EquipmentArt option={o} className={cx("size-12", on ? "text-fg" : "opacity-60")} />
                <span className={cx("text-sm leading-tight", on && "font-semibold")}>{o.l}</span>
                <span className="flex items-center gap-1 text-xs">
                  {on ? <Check aria-hidden className="size-3.5 text-ok" /> : <Minus aria-hidden className="size-3.5" />}
                  {on ? "Selecionado" : "Não selecionado"}
                </span>
              </li>
            );
          })}
        </ul>
      </dd>
    </div>
  );
}
