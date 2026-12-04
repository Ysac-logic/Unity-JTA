"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { Loader2, UserCheck } from "lucide-react";
import { confirmClientAction } from "@/app/actions/clients";
import { Button, Field, Select, cx } from "@/components/ui";

type Props = {
  studentId: string;
  name: string;
  pending: boolean;
  ready: boolean;
  trainerName: string | null;
  isAdmin: boolean;
  trainers: { id: string; name: string }[];
  className?: string;
};

/** Fica montado mesmo após a confirmação para avisar quem ainda está com a janela aberta. */
export function ConfirmClient({ studentId, name, pending, ready, trainerName, isAdmin, trainers, className }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const titleId = useId();
  const hintId = useId();
  const [open, setOpen] = useState(false);
  const [trainerId, setTrainerId] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, start] = useTransition();

  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);

  const takenElsewhere = open && !pending && !busy && !done;

  function submit() {
    setError("");
    start(async () => {
      const r = await confirmClientAction(studentId, isAdmin ? trainerId : undefined);
      if (r.ok) {
        setDone(true);
        setOpen(false);
      } else setError(r.error);
      router.refresh();
    });
  }

  return (
    <div className={cx("flex flex-col gap-1", className)}>
      {pending && (
        <>
          <Button type="button" size="sm" className="h-11" disabled={!ready} aria-describedby={ready ? undefined : hintId} onClick={() => { setError(""); setDone(false); setOpen(true); }}>
            <UserCheck aria-hidden className="size-4" /> Confirmar cliente
          </Button>
          {!ready && <p id={hintId} className="text-xs text-subtle">Disponível após os dois formulários.</p>}
        </>
      )}
      {/* No body: a reordenação ao vivo da lista não tira a janela do modo modal. */}
      {open && createPortal(
        <dialog ref={ref} aria-labelledby={titleId} onClose={() => setOpen(false)} className="sys m-auto w-[min(28rem,calc(100vw-2rem))] rounded-[var(--radius-card)] border border-line-strong bg-surface p-6 text-left text-fg backdrop:bg-black/75">
          <h2 id={titleId} className="font-display text-2xl leading-tight">Confirmar {name}</h2>
          {takenElsewhere ? (
            <p role="alert" className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
              Este cliente já possui um responsável{trainerName ? `: ${trainerName}` : ""}.
            </p>
          ) : (
            <>
              <p className="mt-3 text-[15px] text-muted">
                {isAdmin ? "Escolha o personal que assumirá o acompanhamento deste cliente." : "Você está prestes a assumir a responsabilidade pelo acompanhamento deste cliente. Deseja continuar?"}
              </p>
              {isAdmin && (
                <Field label="Personal responsável" required className="mt-4">
                  <Select value={trainerId} onChange={(e) => setTrainerId(e.target.value)} required>
                    <option value="">Selecione</option>
                    {trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                </Field>
              )}
              {error && <p role="alert" className="mt-3 rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-text">{error}</p>}
            </>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>{takenElsewhere ? "Fechar" : "Cancelar"}</Button>
            {!takenElsewhere && (
              <Button type="button" onClick={submit} disabled={busy || (isAdmin && !trainerId)}>
                {busy && <Loader2 aria-hidden className="size-4 animate-spin" />}
                {busy ? "Confirmando" : "Sim, confirmar"}
              </Button>
            )}
          </div>
        </dialog>,
        document.body,
      )}
    </div>
  );
}
