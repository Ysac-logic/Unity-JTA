"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Atualiza as telas da equipe quando a central de clientes muda (SSE). */
export function LiveSync({ rev }: { rev: string }) {
  const router = useRouter();
  const last = useRef(rev);
  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout>;
    const connect = () => {
      es = new EventSource("/api/clientes/stream");
      es.onmessage = (e) => {
        if (e.data === last.current) return;
        last.current = e.data;
        router.refresh();
      };
      es.onerror = () => {
        if (es?.readyState === EventSource.CLOSED) retry = setTimeout(connect, 10_000);
      };
    };
    connect();
    return () => {
      clearTimeout(retry);
      es?.close();
    };
  }, [router]);
  return null;
}

/** Para o cliente aguardando confirmação: reconsulta periodicamente enquanto a aba está visível. */
export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
