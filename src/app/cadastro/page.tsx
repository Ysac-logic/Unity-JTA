import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/ui";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Cadastro" };

const STEPS = [
  { title: "Crie sua conta", text: "Leva menos de um minuto." },
  { title: "Preencha os formulários", text: "Seu personal conhece seu histórico, objetivos e rotina." },
  { title: "Receba seu treino", text: "Registre suas cargas e acompanhe sua evolução." },
];

export default function RegisterPage() {
  return (
    <main className="sys relative isolate grid min-h-dvh overflow-hidden lg:grid-cols-[1fr_1.1fr]">
      <section className="relative z-10 hidden overflow-hidden p-12 lg:flex lg:flex-col lg:justify-between">
        <Link href="/" aria-label="Página inicial"><Brand /></Link>
        <div>
          <p className="title !text-[clamp(3rem,2rem+3.5vw,5rem)]">
            Comece
            <br />
            sua
            <br />
            <span className="italic text-brand-text">evolução.</span>
          </p>
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.3em] text-muted">Treino · Evolução · Juntos</p>
          <ol className="mt-10 max-w-md space-y-6">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <span aria-hidden className="tnum grid size-9 shrink-0 place-items-center rounded-full border border-line font-semibold text-brand-text">{i + 1}</span>
                <div>
                  <p className="font-semibold text-fg">{s.title}</p>
                  <p className="mt-1 text-sm text-muted">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <p className="text-sm font-medium text-muted">© {new Date().getFullYear()} LOW UNITY JTA</p>
      </section>

      <section className="relative z-10 flex flex-col justify-center px-5 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm sm:max-w-lg card-glow rounded-[var(--radius-card)] border border-line p-6 sm:p-8">
          <Link href="/" aria-label="Página inicial" className="mb-8 flex justify-center lg:hidden"><Brand /></Link>
          <h1 className="font-display text-3xl">Criar conta</h1>
          <p className="mt-2 text-muted">Ao se cadastrar, você já entra e preenche os formulários.</p>
          <RegisterForm />
          <p className="mt-6 text-center text-sm text-muted">
            Já tem conta? <Link href="/login" className="font-semibold text-brand-text hover:underline">Entrar</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
