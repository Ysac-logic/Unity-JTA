import "server-only";
import { headers } from "next/headers";
import { ipFromHeaders } from "./client-ip";

/** IP do cliente para rate limit e auditoria (regra em src/lib/client-ip.ts). */
export async function clientIp() {
  return ipFromHeaders(await headers());
}
