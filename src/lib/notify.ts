import { db } from "./db";

type N = { type: string; title: string; body?: string; link?: string; dedupeKey?: string };

async function create(data: N & { audience: string; userId?: string }) {
  // Com dedupeKey: um único INSERT ... ON CONFLICT DO NOTHING. Sem corrida (antes: SELECT + INSERT podia
  // violar a chave única com duas abas/requisições simultâneas e derrubar a página com erro 500).
  if (data.dedupeKey) await db.notification.createMany({ data: [data], skipDuplicates: true });
  else await db.notification.create({ data });
}

export const notifyUser = (userId: string, n: N) => create({ ...n, audience: "USER", userId });
export const notifyStaff = (n: N) => create({ ...n, audience: "STAFF" });
