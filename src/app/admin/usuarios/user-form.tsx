"use client";

import { useActionState } from "react";
import { createUser } from "@/app/actions/users";
import { Button, Field, Input } from "@/components/ui";
import { CpfInput } from "@/components/cpf-input";

export function UserForm() {
  const [state, action, pending] = useActionState(createUser, undefined);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <Field label="Nome" required><Input name="name" required /></Field>
      <Field label="E-mail" required><Input name="email" type="email" required /></Field>
      <Field label="CPF" required><CpfInput required /></Field>
      <Field label="Telefone"><Input name="phone" type="tel" /></Field>
      <Field label="Senha inicial" required><Input name="password" minLength={8} maxLength={72} required autoComplete="off" /></Field>
      {state?.error && <p role="alert" className="text-sm text-brand-text sm:col-span-2">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-ok sm:col-span-2">Usuário criado.</p>}
      <div className="sm:col-span-2"><Button type="submit" disabled={pending}>Criar usuário</Button></div>
    </form>
  );
}
