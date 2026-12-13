import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Health check do Railway: confirma que o processo responde e que o banco aceita consultas.
 * Não expõe versão, variáveis nem detalhes de erro. */
export async function GET() {
  try {
    await Promise.race([db.$queryRaw`SELECT 1`, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]);
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
