"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleDashed, ClipboardCheck, Eye, PencilLine, Search, UserPlus, X } from "lucide-react";
import type { ClientRow } from "@/lib/clients";
import { FORM_STATUS, type FormStatus } from "@/lib/onboarding";
import { fDateTime } from "@/lib/dates";
import { Avatar, ButtonLink, Card, EmptyState, Input, Progress, Select, Tag, cx } from "@/components/ui";
import { ConfirmClient } from "./confirm-client";

const FILTERS = [
  ["all", "Todos"],
  ["pending", "Aguardando confirmação"],
  ["onboarding", "Onboarding pendente"],
  ["orphan", "Sem responsável"],
  ["confirmed", "Confirmados"],
] as const;
type Filter = (typeof FILTERS)[number][0];

const match: Record<Filter, (r: ClientRow) => boolean> = {
  all: () => true,
  pending: (r) => r.pending,
  onboarding: (r) => r.onboarding !== "COMPLETED" && r.pending,
  orphan: (r) => !r.trainerId,
  confirmed: (r) => !r.pending,
};

const STATUS_ICON = { NOT_STARTED: CircleDashed, IN_PROGRESS: PencilLine, COMPLETED: CheckCircle2 };
const STATUS_CLS: Record<FormStatus, string> = { NOT_STARTED: "text-subtle", IN_PROGRESS: "text-warn", COMPLETED: "text-ok" };

function FormLine({ label, status }: { label: string; status: FormStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <li className="flex items-center gap-2 text-sm">
      <Icon aria-hidden className={cx("size-4 shrink-0", STATUS_CLS[status])} />
      <span className="text-muted">{label}:</span>
      <span className="font-semibold">{FORM_STATUS[status]}</span>
    </li>
  );
}

export function ClientList({ rows, viewerId, isAdmin, trainers }: { rows: ClientRow[]; viewerId: string; isAdmin: boolean; trainers: { id: string; name: string }[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [trainer, setTrainer] = useState("");
  const [q, setQ] = useState("");
  const [notices, setNotices] = useState<{ id: string; text: string }[]>([]);
  const previous = useRef(new Map(rows.map((r) => [r.id, r])));

  // Compara com a versão anterior para avisar sobre mudanças feitas por outras pessoas.
  useEffect(() => {
    const fresh: { id: string; text: string }[] = [];
    for (const r of rows) {
      const old = previous.current.get(r.id);
      if (!old) fresh.push({ id: `new-${r.id}`, text: `Novo cliente: ${r.name}.` });
      else if (old.pending && !r.pending && r.confirmedById !== viewerId) fresh.push({ id: `ok-${r.id}`, text: `${r.name} já possui um responsável: ${r.trainerName ?? "não definido"}.` });
      else if (!old.pending && old.trainerId !== r.trainerId && r.trainerName) fresh.push({ id: `tr-${r.id}-${r.trainerId}`, text: `${r.name} agora é acompanhado por ${r.trainerName}.` });
    }
    previous.current = new Map(rows.map((r) => [r.id, r]));
    if (fresh.length) setNotices((n) => [...fresh, ...n.filter((x) => !fresh.some((f) => f.id === x.id))].slice(0, 3));
  }, [rows, viewerId]);

  const term = q.trim().toLocaleLowerCase("pt-BR");
  const visible = (r: ClientRow) => match[filter](r) && (!trainer || r.trainerId === trainer) && (!term || r.name.toLocaleLowerCase("pt-BR").includes(term));
  const shown = rows.filter(visible).length;

  return (
    <>
      <div aria-live="polite" className="space-y-2 empty:hidden [&:not(:empty)]:mb-4">
        {notices.map((n) => (
          <div key={n.id} className="flex items-center gap-3 rounded-xl border border-warn/40 bg-warn-soft py-1 pl-4 pr-1">
            <p className="flex-1 py-2 text-sm font-semibold">{n.text}</p>
            <button type="button" aria-label="Dispensar aviso" onClick={() => setNotices((l) => l.filter((x) => x.id !== n.id))} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-surface-2">
              <X aria-hidden className="size-4" />
            </button>
          </div>
        ))}
      </div>

      <div className="mb-3 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome" aria-label="Buscar clientes" className="pl-10" />
        </div>
        {isAdmin && (
          <Select value={trainer} onChange={(e) => setTrainer(e.target.value)} aria-label="Filtrar por personal responsável" className="sm:w-64">
            <option value="">Todos os personais</option>
            {trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        )}
      </div>
      <div role="group" aria-label="Filtrar por situação" className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map(([k, l]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={cx("inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-semibold", filter === k ? "border-brand bg-brand text-white" : "border-line bg-surface text-muted hover:text-fg")}>
            {l} <span className="tnum">{rows.filter(match[k]).length}</span>
          </button>
        ))}
      </div>

      {shown === 0 && <EmptyState icon={UserPlus} title="Nenhum cliente neste filtro" description="Novos cadastros aparecem aqui automaticamente." />}

      {/* Uma única lista com chave estável: a janela de confirmação não se perde quando a ordem muda. */}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} data-client={r.id} hidden={!visible(r)}>
            <Card className={cx("p-4 sm:p-5", r.pending && "border-brand! bg-[color-mix(in_srgb,var(--color-brand)_11%,var(--color-surface))]!")}>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_13rem] lg:gap-6">
                <div className="flex min-w-0 gap-3">
                  <Avatar name={r.name} size={48} src={r.avatar} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold [overflow-wrap:anywhere]">{r.name}</h2>
                      {r.pending && <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold tracking-[0.12em] text-white">NOVO</span>}
                    </div>
                    <dl className="mt-1 space-y-0.5 text-sm text-muted">
                      <div><dt className="inline">Cadastro: </dt><dd className="inline tnum">{fDateTime(new Date(r.createdAt))}</dd></div>
                      <div><dt className="inline">Telefone: </dt><dd className="inline tnum">{r.phone || "não informado"}</dd></div>
                      <div><dt className="inline">Plano: </dt><dd className="inline">{r.plan ?? "não informado"}</dd></div>
                    </dl>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <ul className="space-y-1">
                    <FormLine label="Dados pessoais" status={r.forms.PERSONAL} />
                    <FormLine label="Equipamentos" status={r.forms.EQUIPMENT} />
                  </ul>
                  <div className="flex items-center gap-3">
                    <Progress value={r.progress} label={`Onboarding de ${r.name}`} />
                    <span className="text-sm font-bold tnum">{r.progress}%</span>
                  </div>
                  {r.onboarding === "COMPLETED" && (
                    <p className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-3 py-1 text-xs font-bold tracking-wide text-ok">
                      <ClipboardCheck aria-hidden className="size-3.5" /> FORMULÁRIOS RESPONDIDOS
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag tone={r.pending ? "warn" : "ok"}>{r.pending ? "Aguardando confirmação" : "CONFIRMADO"}</Tag>
                  </div>
                  <p className="text-sm">
                    <span className="text-muted">Responsável: </span>
                    <span className="font-semibold">{r.trainerName ?? (r.pending ? "a definir" : "sem responsável")}</span>
                  </p>
                  {r.confirmedAt && <p className="text-xs text-subtle tnum">Confirmado em {fDateTime(new Date(r.confirmedAt))}</p>}
                  <ButtonLink href={`/admin/alunos/${r.id}`} variant="secondary" size="sm" className="h-11" aria-label={`Ver perfil de ${r.name}`}>
                    <Eye aria-hidden className="size-4" /> Ver perfil
                  </ButtonLink>
                  <ConfirmClient studentId={r.id} name={r.name} pending={r.pending} ready={r.onboarding === "COMPLETED"} trainerName={r.trainerName} isAdmin={isAdmin} trainers={trainers} />
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
