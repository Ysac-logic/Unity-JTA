import "server-only";
import { headers } from "next/headers";

/** IP do cliente. Atrás de proxy confiável (ex.: Railway/Vercel), x-forwarded-for é definido pelo proxy. */
export async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}
