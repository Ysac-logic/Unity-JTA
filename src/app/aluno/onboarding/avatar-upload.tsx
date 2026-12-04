"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { Avatar, Card, btn, cx } from "@/components/ui";

export function AvatarUpload({ name, src }: { name: string; src: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(file: File) {
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.set("file", file);
    try {
      const r = await fetch("/api/avatar", { method: "POST", body: fd });
      if (!r.ok) setError((await r.json().catch(() => null))?.error ?? "Falha no envio.");
      else router.refresh();
    } catch {
      setError("Sem conexão. Tente novamente.");
    }
    setBusy(false);
  }

  return (
    <Card className="flex flex-wrap items-center gap-4 p-4">
      <Avatar name={name} size={56} src={src} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Foto de perfil</p>
        <p className="text-sm text-muted">Opcional. JPG, PNG ou WEBP.</p>
      </div>
      <label className={cx(btn("secondary", "sm"), "h-11 focus-within:outline-2 focus-within:outline-brand-text")}>
        {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Camera aria-hidden className="size-4" />}
        {src ? "Trocar foto" : "Enviar foto"}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => e.target.files?.[0] && send(e.target.files[0])} />
      </label>
      {error && <p role="alert" className="w-full text-sm text-brand-text">{error}</p>}
    </Card>
  );
}
