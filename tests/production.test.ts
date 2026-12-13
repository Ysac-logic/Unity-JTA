// Regressões da auditoria de produção: concorrência, IP do cliente, escopo de auditoria e seed seguro.
// Banco: schema PostgreSQL temporário em TEST_DATABASE_URL (o banco principal não é tocado).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import "@prisma/client"; // carrega .env (TEST_DATABASE_URL), como em onboarding.test.ts
import type { PrismaClient } from "@prisma/client";
import { ipFromHeaders } from "../src/lib/client-ip";
import { activityScope } from "../src/lib/access";

const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Defina TEST_DATABASE_URL (PostgreSQL de teste) para rodar estes testes.");
const schema = `prod_${randomBytes(4).toString("hex")}`;
const testUrl = new URL(base);
testUrl.searchParams.set("schema", schema);
const url = testUrl.toString();
process.env.DATABASE_URL = url;

let db: PrismaClient;
let F: typeof import("../src/lib/finance");
let N: typeof import("../src/lib/notify");
let S: typeof import("../src/lib/stats");
let E: typeof import("../src/lib/db-errors");

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
const DAY = 86_400_000;
const noon = (d: Date) => new Date(`${d.toISOString().slice(0, 10)}T12:00:00.000Z`);

before(async () => {
  execSync("npx prisma db push --skip-generate", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  db = (await import("../src/lib/db")).db;
  F = await import("../src/lib/finance");
  N = await import("../src/lib/notify");
  S = await import("../src/lib/stats");
  E = await import("../src/lib/db-errors");
});

after(async () => {
  await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db.$disconnect();
});

async function student(email: string) {
  return db.student.create({ data: { status: "ACTIVE", confirmationStatus: "CONFIRMED", user: { create: { name: `Aluno ${email}`, email, role: "STUDENT", passwordHash: "x" } } } });
}

test("IP do cliente: ignora X-Forwarded-For forjado pelo cliente e usa o IP acrescentado pelo proxy", () => {
  assert.equal(ipFromHeaders(h({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" })), "203.0.113.9");
  assert.equal(ipFromHeaders(h({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1, 203.0.113.9" })), "198.51.100.7");
  assert.equal(ipFromHeaders(h({ "x-forwarded-for": "1.1.1.1, 10.0.0.2, 203.0.113.9" }), 2), "10.0.0.2");
  assert.equal(ipFromHeaders(h({ "x-forwarded-for": "<script>" })), "local");
  assert.equal(ipFromHeaders(h({})), "local");
});

test("auditoria: personal não vê eventos de conta (auth./user.) de outras pessoas", () => {
  assert.deepEqual(activityScope({ id: "a", role: "ADMIN" }), {});
  const json = JSON.stringify(activityScope({ id: "t1", role: "TRAINER" }));
  assert.match(json, /"startsWith":"auth\."/);
  assert.match(json, /"startsWith":"user\."/);
  assert.match(json, /"actorId":"t1"/);
});

test("pagamento: duplo clique / requisições simultâneas registram UM pagamento e avançam o ciclo uma vez", async () => {
  const s = await student("pay@t.dev");
  const due = noon(new Date(Date.now() + 3 * DAY));
  const sub = await db.subscription.create({ data: { studentId: s.id, amountCents: 10000, startDate: new Date(), firstDueDate: due, nextDueDate: due } });
  const inv = await db.invoice.create({ data: { subscriptionId: sub.id, studentId: s.id, amountCents: 10000, dueDate: due, reference: "x" } });
  const pay = () => F.registerPayment({ invoiceId: inv.id, amountCents: 10000, paidAt: new Date(), method: "PIX", recordedById: null });
  const res = await Promise.all(Array.from({ length: 6 }, pay));
  assert.equal(res.filter((r) => r.created).length, 1);
  assert.equal(await db.payment.count({ where: { invoiceId: inv.id } }), 1);
  const after = await db.subscription.findUniqueOrThrow({ where: { id: sub.id } });
  assert.ok(after.nextDueDate > due);
  assert.equal(await db.invoice.count({ where: { subscriptionId: sub.id } }), 2);
  // Webhook repetido depois do pagamento manual também é ignorado.
  const again = await F.registerPayment({ invoiceId: inv.id, amountCents: 10000, paidAt: new Date(), method: "PIX", recordedById: null, gatewayRef: "pay_1" });
  assert.equal(again.created, false);
});

test("notificação deduplicada: chamadas simultâneas não lançam erro e gravam uma única linha", async () => {
  const s = await student("notif@t.dev");
  await Promise.all(Array.from({ length: 10 }, () => N.notifyUser(s.userId, { type: "X", title: "t", dedupeKey: "k-dup" })));
  assert.equal(await db.notification.count({ where: { dedupeKey: "k-dup" } }), 1);
});

test("varredura financeira: simultânea, idempotente e cria mensalidade faltante e alertas", async () => {
  const s = await student("sync@t.dev");
  const late = noon(new Date(Date.now() - 5 * DAY));
  const sub = await db.subscription.create({ data: { studentId: s.id, amountCents: 5000, startDate: new Date(), firstDueDate: late, nextDueDate: late } });
  await Promise.all(Array.from({ length: 5 }, () => F.syncFinanceAlerts({ force: true })));
  await F.syncFinanceAlerts({ force: true });
  assert.equal(await db.invoice.count({ where: { subscriptionId: sub.id } }), 1);
  const inv = await db.invoice.findFirstOrThrow({ where: { subscriptionId: sub.id } });
  assert.equal(await db.notification.count({ where: { dedupeKey: `late:${inv.id}` } }), 1);
  assert.equal(await db.notification.count({ where: { dedupeKey: `staff-late:${inv.id}` } }), 1);
  // Sem force, chamadas dentro do intervalo não refazem a varredura (custo constante por página).
  const t0 = Date.now();
  await F.syncFinanceAlerts();
  assert.ok(Date.now() - t0 < 50);
});

test("último treino por aluno em uma consulta (DISTINCT ON)", async () => {
  const a = await student("last-a@t.dev");
  const b = await student("last-b@t.dev");
  const mk = (studentId: string, daysAgo: number, name: string) =>
    db.workoutSession.create({ data: { studentId, workoutName: name, startedAt: new Date(Date.now() - daysAgo * DAY - 3600_000), finishedAt: new Date(Date.now() - daysAgo * DAY), durationSec: 3600, totalExercises: 1, completedExercises: 1, completionPct: 100 } });
  await mk(a.id, 5, "velho");
  await mk(a.id, 1, "novo");
  const m = await S.lastSessions([a.id, b.id]);
  assert.equal(m.get(a.id)?.workoutName, "novo");
  assert.equal(m.has(b.id), false);
  const rows = await S.withLastSession([{ id: a.id }, { id: b.id }]);
  assert.equal(rows[0].sessions.length, 1);
  assert.equal(rows[1].sessions.length, 0);
});

test("cadastro simultâneo com o mesmo e-mail: o banco recusa o segundo (P2002 tratado)", async () => {
  const mk = () => db.user.create({ data: { name: "Dup", email: "dup@t.dev", role: "STUDENT", passwordHash: "x" } });
  const r = await Promise.allSettled([mk(), mk(), mk()]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  for (const x of r) if (x.status === "rejected") assert.ok(E.isUniqueViolation(x.reason));
});

test("seed de produção recusa criar admin com credenciais padrão", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "prisma/seed-prod.ts"], {
    env: { ...process.env, DATABASE_URL: url, NODE_ENV: "production", ADMIN_EMAIL: "", ADMIN_PASSWORD: "" },
    encoding: "utf8",
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /ADMIN_EMAIL/);
  const weak = spawnSync(process.execPath, ["--import", "tsx", "prisma/seed-prod.ts"], {
    env: { ...process.env, DATABASE_URL: url, NODE_ENV: "production", ADMIN_EMAIL: "dono@exemplo.com", ADMIN_PASSWORD: "admin1234" },
    encoding: "utf8",
  });
  assert.notEqual(weak.status, 0);
  assert.match(weak.stderr + weak.stdout, /ADMIN_PASSWORD/);
});
