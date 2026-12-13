import "server-only";
import { currentRev } from "./clients";

// Um único leitor por instância para a revisão da central de clientes, compartilhado por todas as conexões SSE.
// Antes: cada aba aberta da equipe consultava o banco a cada 1,5 s (N abas = N consultas). Agora: 1 consulta por
// intervalo, e só enquanto houver alguém conectado (sem processo rodando à toa, menos CPU/consultas no Railway).
type Listener = (rev: string) => void;

const TICK_MS = 1500;
const listeners = new Set<Listener>();
let timer: ReturnType<typeof setTimeout> | null = null;
let last: string | null = null;

async function tick() {
  timer = null;
  if (!listeners.size) return;
  try {
    const rev = await currentRev();
    if (rev !== last) {
      last = rev;
      for (const l of listeners) l(rev);
    }
  } catch {
    // Falha transitória do banco: tenta de novo no próximo ciclo.
  }
  if (listeners.size && !timer) timer = setTimeout(tick, TICK_MS);
}

/** Inscreve um ouvinte; recebe a revisão atual logo de início e a cada mudança. Retorna a função de saída. */
export function watchRev(fn: Listener) {
  listeners.add(fn);
  if (last !== null) fn(last);
  if (!timer) timer = setTimeout(tick, 0);
  return () => {
    listeners.delete(fn);
    if (!listeners.size && timer) {
      clearTimeout(timer);
      timer = null;
      last = null;
    }
  };
}

// Desligamento gracioso: no SIGTERM (deploy/reinício no Railway) o Next para de aceitar conexões e espera as
// abertas terminarem; conexões SSE durariam até 5 min. Fechamos todas para o processo encerrar logo (o navegador reconecta).
const closers = new Set<() => void>();
let hooked = false;
export function closeOnShutdown(fn: () => void) {
  closers.add(fn);
  if (!hooked) {
    hooked = true;
    process.once("SIGTERM", () => {
      for (const c of [...closers]) c();
    });
  }
  return () => void closers.delete(fn);
}
