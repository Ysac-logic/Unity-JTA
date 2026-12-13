import { PrismaClient } from "@prisma/client";

/** Pool explícito: sem connection_limit o Prisma usa (nº de CPUs × 2 + 1), e no Railway os.cpus() pode reportar
 * os núcleos do host, abrindo dezenas de conexões e esgotando o max_connections do Postgres.
 * DB_POOL_SIZE (padrão 10) ou connection_limit/pool_timeout já presentes na DATABASE_URL prevalecem. */
function datasourceUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (!u.searchParams.has("connection_limit")) u.searchParams.set("connection_limit", String(Number(process.env.DB_POOL_SIZE) || 10));
    if (!u.searchParams.has("pool_timeout")) u.searchParams.set("pool_timeout", "15");
    return u.toString();
  } catch {
    return raw;
  }
}

// Sempre em globalThis (também em produção): o Next empacota este módulo em mais de uma camada (páginas RSC e
// server actions), o que criava 2 clientes e 2 pools (20 conexões). Assim todas as camadas compartilham um só.
const g = globalThis as unknown as { prisma?: PrismaClient };
export const db = (g.prisma ??= new PrismaClient({ datasourceUrl: datasourceUrl() }));
