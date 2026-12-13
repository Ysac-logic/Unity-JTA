import "server-only";
import { Worker } from "node:worker_threads";
import { availableParallelism } from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "./security";

// bcrypt (custo 12) leva ~350 ms de CPU. Rodando na thread principal do Node, cada login/cadastro congelava
// TODAS as outras requisições nesse intervalo. Aqui o cálculo vai para worker threads (mesmo algoritmo, mesmo custo,
// hashes compatíveis); a thread principal segue atendendo. Sem dependência nova: usa o próprio bcryptjs.

type Job = { resolve: (v: unknown) => void; reject: (e: Error) => void };
type Slot = { worker: Worker; jobs: Map<number, Job> };

const SRC = `
const { parentPort, workerData } = require("node:worker_threads");
const bcrypt = require(workerData.lib);
parentPort.on("message", ({ id, op, a, b }) => {
  try {
    parentPort.postMessage({ id, r: op === "hash" ? bcrypt.hashSync(a, b) : bcrypt.compareSync(a, b) });
  } catch (e) {
    parentPort.postMessage({ id, e: String((e && e.message) || e) });
  }
});`;

const SIZE = Math.max(1, Math.min(Number(process.env.PASSWORD_WORKERS) || 2, availableParallelism() - 1 || 1));
const g = globalThis as unknown as { __pwdPool?: Slot[] | null };
let seq = 0;

function pool(): Slot[] | null {
  if (g.__pwdPool !== undefined) return g.__pwdPool;
  try {
    // getBuiltinModule evita que o webpack tente analisar/empacotar o require (o worker carrega o bcryptjs do node_modules).
    const { createRequire } = process.getBuiltinModule("node:module") as typeof import("node:module");
    const lib = createRequire(path.join(process.cwd(), "package.json")).resolve("bcryptjs");
    g.__pwdPool = Array.from({ length: SIZE }, () => {
      const slot: Slot = { worker: new Worker(SRC, { eval: true, workerData: { lib } }), jobs: new Map() };
      slot.worker.unref(); // não segura o encerramento do processo (desligamento gracioso)
      slot.worker.on("message", ({ id, r, e }: { id: number; r?: unknown; e?: string }) => {
        const job = slot.jobs.get(id);
        slot.jobs.delete(id);
        if (e) job?.reject(new Error(e));
        else job?.resolve(r);
      });
      slot.worker.on("error", (err) => {
        for (const j of slot.jobs.values()) j.reject(err);
        slot.jobs.clear();
        g.__pwdPool = null; // desativa o pool; as próximas chamadas usam o fallback em processo
      });
      return slot;
    });
  } catch {
    g.__pwdPool = null;
  }
  return g.__pwdPool;
}

function run<T>(op: "hash" | "compare", a: string, b: string | number, fallback: () => Promise<T>): Promise<T> {
  const slots = pool();
  if (!slots) return fallback();
  const slot = slots.reduce((x, y) => (y.jobs.size < x.jobs.size ? y : x));
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    slot.jobs.set(id, { resolve: resolve as (v: unknown) => void, reject });
    slot.worker.postMessage({ id, op, a, b });
  });
}

export const hashPassword = (plain: string) => run<string>("hash", plain, BCRYPT_COST, () => bcrypt.hash(plain, BCRYPT_COST));
export const verifyPassword = (plain: string, hash: string) => run<boolean>("compare", plain, hash, () => bcrypt.compare(plain, hash));
