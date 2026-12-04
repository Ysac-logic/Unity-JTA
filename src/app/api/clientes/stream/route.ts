import { db } from "@/lib/db";
import { getCurrentUser, isStaffRole } from "@/lib/auth";
import { currentRev } from "@/lib/clients";

export const dynamic = "force-dynamic";

const TICK = 1500;
const MAX_TICKS = 200; // ~5 min; o EventSource reconecta e reautentica

/** Server-Sent Events: avisa a equipe quando a central de clientes muda. Não trafega dados pessoais. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !isStaffRole(user.role)) return new Response("Não autorizado.", { status: user ? 403 : 401 });

  const enc = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const stop = () => {
    closed = true;
    clearTimeout(timer);
  };

  const stream = new ReadableStream({
    start(controller) {
      let last = "";
      let n = 0;
      const close = () => {
        if (closed) return;
        stop();
        try {
          controller.close();
        } catch {}
      };
      const tick = async () => {
        try {
          if (++n % 10 === 0) {
            const u = await db.user.findUnique({ where: { id: user.id }, select: { active: true, tokenVersion: true } });
            if (!u?.active || u.tokenVersion !== user.tokenVersion) return close();
          }
          const rev = await currentRev();
          if (closed) return;
          if (rev !== last) controller.enqueue(enc.encode(`data: ${rev}\n\n`));
          else if (n % 10 === 0) controller.enqueue(enc.encode(": ping\n\n"));
          last = rev;
        } catch {
          return close();
        }
        if (n >= MAX_TICKS) return close();
        timer = setTimeout(tick, TICK);
      };
      req.signal.addEventListener("abort", close);
      controller.enqueue(enc.encode("retry: 2000\n\n"));
      void tick();
    },
    cancel: stop,
  });

  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-store, no-transform", "X-Accel-Buffering": "no" } });
}
