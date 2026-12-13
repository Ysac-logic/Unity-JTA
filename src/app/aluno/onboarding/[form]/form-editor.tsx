"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { saveFormAction } from "@/app/actions/clients";
import { formatCpf, onlyDigits } from "@/lib/cpf";
import { isMinor, isVisible, type Answers, type FieldDef, type FormDef } from "@/lib/onboarding";
import { Button, Card, Field, Input, Select, Textarea, cx } from "@/components/ui";
import { EquipmentArt } from "@/components/equipment-art";

export function FormEditor({ def, initial, completed, cpfLocked, email }: { def: FormDef; initial: Answers; completed: boolean; cpfLocked: boolean; email: string }) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const latest = useRef(answers);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const summary = useRef<HTMLDivElement>(null);
  latest.current = answers;

  const autosave = useCallback(async () => {
    const snapshot = latest.current;
    try {
      const r = await saveFormAction(def.key, snapshot, false);
      if (!r.ok) return setSaved(r.error ?? "Não foi possível salvar o rascunho.");
      if (latest.current === snapshot) setDirty(false);
      setSaved(`Rascunho salvo às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.`);
    } catch {
      setSaved("Sem conexão. O rascunho ainda não foi salvo.");
    }
  }, [def.key]);

  useEffect(() => {
    if (!dirty || completed || busy) return;
    timer.current = setTimeout(autosave, 1200);
    return () => clearTimeout(timer.current);
  }, [answers, dirty, completed, busy, autosave]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (formError) summary.current?.focus();
  }, [formError, errors]);

  const set = (id: string, v: string | string[]) => {
    setAnswers((a) => ({ ...a, [id]: v }));
    setDirty(true);
    setErrors((e) => (e[id] ? Object.fromEntries(Object.entries(e).filter(([k]) => k !== id)) : e));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    clearTimeout(timer.current);
    setBusy(true);
    setFormError("");
    try {
      const r = await saveFormAction(def.key, latest.current, true);
      if (r.ok) {
        setDirty(false);
        router.push("/aluno/onboarding?salvo=1");
        router.refresh();
        return;
      }
      setErrors(r.errors ?? {});
      setFormError(r.error ?? "Não foi possível salvar.");
    } catch {
      setFormError("Sem conexão. Tente novamente.");
    }
    setBusy(false);
  }

  const labelOf = (id: string) => def.sections.flatMap((s) => s.fields).find((f) => f.id === id)?.label ?? id;

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {formError && (
        <div ref={summary} tabIndex={-1} role="alert" className="rounded-xl border border-brand/50 bg-brand-soft p-4">
          <p className="font-semibold">{formError}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {Object.entries(errors).map(([id, msg]) => (
              <li key={id}><a href={`#f-${id}`} className="underline">{labelOf(id)}: {msg}</a></li>
            ))}
          </ul>
        </div>
      )}
      {def.sections.map((sec) => {
        if (sec.minorOnly && !isMinor(answers)) return null;
        return (
          <Card key={sec.title} className="p-4">
            <h2 className="font-display text-xl">{sec.title}</h2>
            {sec.description && <p className="text-sm text-muted">{sec.description}</p>}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {sec.title === "Contato" && <Field label="E-mail" hint="Para alterar, fale com a equipe." className="sm:col-span-2"><Input value={email} readOnly className="text-muted" /></Field>}
              {sec.fields.filter((f) => isVisible(f, answers)).map((f) => (
                <Control key={f.id} f={f} value={answers[f.id]} error={errors[f.id]} locked={f.id === "cpf" && cpfLocked} onChange={(v) => set(f.id, v)} />
              ))}
            </div>
          </Card>
        );
      })}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button type="submit" size="lg" disabled={busy} className="sm:w-auto">
          {busy && <Loader2 aria-hidden className="size-5 animate-spin" />}
          {completed ? "Salvar alterações" : "Concluir formulário"}
        </Button>
        {!completed && <Button type="button" variant="ghost" onClick={autosave} disabled={busy}>Salvar rascunho</Button>}
        <p aria-live="polite" className="text-sm text-subtle">{saved}</p>
      </div>
    </form>
  );
}

function Control({ f, value, error, locked, onChange }: { f: FieldDef; value: string | string[] | undefined; error?: string; locked: boolean; onChange: (v: string | string[]) => void }) {
  const id = `f-${f.id}`;
  const describedBy = error ? `${id}-err` : undefined;
  const span = f.wide || f.type === "multi" ? "sm:col-span-2" : "";
  const message = error && <p id={`${id}-err`} className="mt-1 text-sm text-brand-text">{error}</p>;

  if (f.type === "multi" || f.type === "radio") {
    const multi = f.type === "multi";
    const list = Array.isArray(value) ? value : [];
    const art = f.options!.some((o) => o.art);
    const toggle = (v: string) => {
      if (!multi) return onChange(v);
      if (list.includes(v)) return onChange(list.filter((x) => x !== v));
      onChange(v === "nenhum" ? [v] : [...list.filter((x) => x !== "nenhum"), v]);
    };
    return (
      <fieldset id={id} className={span} aria-describedby={describedBy}>
        <legend className="mb-2 text-sm font-medium">{f.label}{f.required && <span className="text-brand-text"> *</span>}</legend>
        <div className={art ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "flex flex-wrap gap-2"}>
          {f.options!.map((o) => {
            const on = multi ? list.includes(o.v) : value === o.v;
            return (
              <label key={o.v} className={cx("relative flex cursor-pointer items-center gap-2 rounded-xl border transition-colors focus-within:outline-2 focus-within:outline-brand-text", art ? "flex-col justify-center p-3 text-center" : "min-h-11 px-4", on ? "border-brand-text bg-brand-soft" : "border-line-strong bg-surface-2 hover:border-brand-text/60")}>
                <input type={multi ? "checkbox" : "radio"} name={f.id} value={o.v} checked={on} onChange={() => toggle(o.v)} className="sr-only" />
                {art && <EquipmentArt option={o} />}
                <span className="text-sm font-semibold leading-tight">{o.l}</span>
                {on && <Check aria-hidden className={cx("size-4 text-ok", art && "absolute right-2 top-2 z-10 size-5 rounded-full bg-surface p-0.5")} />}
              </label>
            );
          })}
        </div>
        {message}
      </fieldset>
    );
  }

  const v = typeof value === "string" ? value : "";
  const common = { id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, required: f.required, autoComplete: f.autoComplete };
  const label = f.unit ? `${f.label} (${f.unit})` : f.label;
  return (
    <div className={span}>
      <Field label={label} required={f.required} hint={locked ? "Vinculado à sua conta." : f.hint}>
        {f.type === "select" ? (
          <Select {...common} value={v} onChange={(e) => onChange(e.target.value)}>
            <option value="">Selecione</option>
            {f.options!.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
          </Select>
        ) : f.type === "textarea" ? (
          <Textarea {...common} value={v} maxLength={2000} onChange={(e) => onChange(e.target.value)} />
        ) : f.type === "cpf" ? (
          <Input {...common} inputMode="numeric" value={formatCpf(v)} readOnly={locked} className={locked ? "text-muted" : undefined} onChange={(e) => onChange(onlyDigits(e.target.value).slice(0, 11))} />
        ) : (
          <Input
            {...common}
            type={f.type === "date" ? "date" : f.type === "tel" ? "tel" : "text"}
            inputMode={f.type === "number" ? "decimal" : f.type === "cep" ? "numeric" : undefined}
            maxLength={f.type === "cep" ? 9 : (f.max && f.type === "text" ? f.max : 160)}
            value={v}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </Field>
      {message}
    </div>
  );
}
