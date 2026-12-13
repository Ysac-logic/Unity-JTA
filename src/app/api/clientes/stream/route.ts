import { db } from "@/lib/db";
import { getCurrentUser, isStaffRole } from "@/lib/auth";
import { closeOnShutdown, watchRev } from "@/lib/rev-watcher";

export const dynamic = "force-dynamic";

const CHECK_MS = 20_000; // revalida a conta (ativa / sessão não revogada) e envia ping
const MAX_MS = 5 * 60_000; // ~5 min; o EventSource reconecta e reautentica

/** Server-Sent Events: avisa a equipe quando a central de clientes muda. Não trafega dados pessoais.
 * A leitura do banco é compartilhada entre todas as conexões (src/lib/rev-watcher.ts). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !isStaffRole(user.role)) return new Response("Não autorizado.", { status: user ? 403 : 401 });

  const enc = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          close();
        }
      };
      const unwatch = watchRev((rev) => send(`data: ${rev}\n\n`));
      const check = setInterval(async () => {
        const u = await db.user.findUnique({ where: { id: user.id }, select: { active: true, tokenVersion: true } }).catch(() => null);
        if (!u?.active || u.tokenVersion !== user.tokenVersion) return close();
        send(": ping\n\n");
      }, CHECK_MS);
      const limit = setTimeout(() => close(), MAX_MS);
      const offShutdown = closeOnShutdown(() => close());
      function close() {
        if (closed) return;
        closed = true;
        unwatch();
        offShutdown();
        clearInterval(check);
        clearTimeout(limit);
        try {
          controller.close();
        } catch {}
      }
      cleanup = close;
      req.signal.addEventListener("abort", close);
      send("retry: 2000\n\n");
    },
    cancel: () => cleanup(),
  });

  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-store, no-transform", "X-Accel-Buffering": "no" } });
}
