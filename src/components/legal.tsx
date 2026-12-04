import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/ui";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="sys relative isolate min-h-dvh px-5 py-12">
      <article className="mx-auto w-full max-w-2xl rounded-[var(--radius-card)] border border-line p-6 sm:p-10">
        <Link href="/" aria-label="Página inicial" className="mb-8 flex"><Brand /></Link>
        <h1 className="font-display text-3xl sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-muted">Última atualização: {updated}</p>
        <p role="note" className="mt-6 rounded-lg bg-brand-soft px-4 py-3 text-sm text-brand-text">
          Documento-base elaborado tecnicamente. Os campos entre [colchetes] precisam ser preenchidos pela LOW UNITY JTA e o texto deve ser revisado por assessoria jurídica antes da operação em produção.
        </p>
        <div className="mt-8 space-y-6 leading-relaxed text-fg [&_h2]:mb-2 [&_h2]:font-display [&_h2]:text-xl [&_li]:ml-5 [&_li]:list-disc [&_p]:text-muted [&_li]:text-muted">
          {children}
        </div>
        <p className="mt-10 text-sm"><Link href="/" className="font-semibold text-brand-text hover:underline">Voltar ao início</Link></p>
      </article>
    </main>
  );
}
