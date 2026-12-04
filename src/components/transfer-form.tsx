"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { transferClientAction } from "@/app/actions/clients";
import { Button, Field, Select } from "./ui";

export function TransferForm({ studentId, currentId, trainers }: { studentId: string; currentId: string | null; trainers: { id: string; name: string }[] }) {
  const [to, setTo] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  const verb = currentId ? "Transferir" : "Atribuir";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const name = trainers.find((t) => t.id === to)?.name;
    if (!to || !window.confirm(`${verb} este cliente para ${name}?`)) return;
    start(async () => {
      const r = await transferClientAction(studentId, to, currentId);
      setMessage(r.ok ? { ok: true, text: `Responsável: ${r.trainerName}.` } : { ok: false, text: r.error });
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={`${verb} para`}>
        <Select value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="">Selecione o personal</option>
          {trainers.filter((t) => t.id !== currentId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
      </Field>
      <Button type="submit" variant="secondary" disabled={busy || !to}>{busy ? "Salvando" : verb}</Button>
      {message && <p role="status" className={message.ok ? "text-sm text-ok" : "text-sm text-brand-text"}>{message.text}</p>}
    </form>
  );
}
