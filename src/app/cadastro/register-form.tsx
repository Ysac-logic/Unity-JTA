"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { registerStudent } from "@/app/actions/users";
import { Button, Field, Input } from "@/components/ui";
import { CpfInput } from "@/components/cpf-input";

export function RegisterForm() {
  const [state, action, pending] = useActionState(registerStudent, undefined);
  return (
    <form action={action} className="mt-8 space-y-4" noValidate>
      <Field label="Nome completo" required><Input name="name" autoComplete="name" required /></Field>
      <Field label="E-mail" required><Input name="email" type="email" autoComplete="email" inputMode="email" required /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="CPF" required><CpfInput required /></Field>
        <Field label="Telefone"><Input name="phone" type="tel" autoComplete="tel" /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Senha" required hint="Mínimo de 8 caracteres, com letras e números."><Input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
        <Field label="Confirmar senha" required><Input name="confirm" type="password" autoComplete="new-password" required /></Field>
      </div>      <label className="flex items-start gap-3 text-sm text-muted">
        <input type="checkbox" name="consent" required className="mt-1 size-5 shrink-0 accent-[var(--color-brand)]" />
        <span>Li e concordo com a <Link href="/privacidade" target="_blank" className="font-semibold text-brand-text underline">Política de Privacidade</Link> e os <Link href="/termos" target="_blank" className="font-semibold text-brand-text underline">Termos de Uso</Link>, inclusive o tratamento do meu CPF e dos dados de treino e evolução.</span>
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-text">{state.error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending && <Loader2 aria-hidden className="size-5 animate-spin" />}
        {pending ? "Criando conta" : "Se cadastrar"}
      </Button>
    </form>
  );
}
