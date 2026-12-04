import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/ui";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Cadastro" };

export default function RegisterPage() {
  return (
    <main className="sys relative isolate flex min-h-dvh flex-col justify-center px-5 py-12">
      <div className="mx-auto w-full max-w-sm card-glow rounded-[var(--radius-card)] border border-line p-6 sm:p-8">
        <Link href="/" aria-label="Página inicial" className="mb-8 flex justify-center"><Brand /></Link>
        <h1 className="font-display text-3xl">Criar conta</h1>
        <p className="mt-2 text-muted">Ao se cadastrar, você já entra e preenche os formulários.</p>
        <RegisterForm />
        <p className="mt-6 text-center text-sm text-muted">
          Já tem conta? <Link href="/login" className="font-semibold text-brand-text hover:underline">Entrar</Link>
        </p>
      </div>
    </main>
  );
}
