// Fluxo real contra um schema PostgreSQL temporário (TEST_DATABASE_URL); o banco principal não é tocado.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { staffCanManage, studentScope, maskCpf, maskPhone } from "../src/lib/access";
import { getForm, summarize, validate, sanitize, type Answers } from "../src/lib/onboarding";

const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Defina TEST_DATABASE_URL (PostgreSQL de teste) para rodar estes testes.");
const schema = `test_${randomBytes(4).toString("hex")}`;
const testUrl = new URL(base);
testUrl.searchParams.set("schema", schema);
const url = testUrl.toString();
process.env.DATABASE_URL = url;

let db: PrismaClient;
let C: typeof import("../src/lib/clients");
type A = { id: string; role: string; name: string };
let admin: A, t1: A, t2: A;
let sid = "";

const PERSONAL: Answers = {
  fullName: "Cliente Teste", birthDate: "1995-04-10", gender: "Feminino", goal: "FORCA", phone: "(11) 91234-5678",
  cpf: "52998224725", cep: "01001-000", street: "Praça da Sé", number: "1", district: "Sé", city: "São Paulo", state: "SP",
  plan: "Mensal Teste", duration: "Trimestral",
};
const EQUIPMENT: Answers = {
  place: ["Casa"], chest: ["peck-deck"], cardio: ["esteira", "bicicleta"], dumbbells: "Sim", dumbbellMax: "30", benches: ["banco-reto"],
  bars: ["barra-w"], plates: "Sim", platesTotal: "80", hasOther: "Sim", other: "Mochila com peso", daysPerWeek: "4", notes: "Treino à noite",
};

async function newClient(email: string, name: string) {
  const s = await db.student.create({ data: { status: "INACTIVE", confirmationStatus: "PENDING", user: { create: { name, email, role: "STUDENT", passwordHash: "x" } } } });
  await C.announceNewClient(s.id);
  return s.id;
}

before(async () => {
  execSync("npx prisma db push --skip-generate", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  db = (await import("../src/lib/db")).db;
  C = await import("../src/lib/clients");
  const staff = async (name: string, role: string) => db.user.create({ data: { name, role, email: `${name}@t.dev`, passwordHash: "x" } });
  [admin, t1, t2] = [await staff("admin", "ADMIN"), await staff("t1", "TRAINER"), await staff("t2", "TRAINER")];
  await db.plan.create({ data: { name: "Mensal Teste", priceCents: 100 } });
});

after(async () => {
  await db?.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db?.$disconnect();
});

test("1-3: cadastro aparece na central, no topo, como pendente, e muda a revisão", async () => {
  await db.student.create({ data: { user: { create: { name: "Antigo", email: "old@t.dev", role: "STUDENT", passwordHash: "x" } } } });
  const rev = await C.currentRev();
  sid = await newClient("c1@t.dev", "Cliente Teste");
  assert.notEqual(await C.currentRev(), rev);
  const rows = await C.listClients(t1);
  assert.equal(rows[0].id, sid);
  assert.equal(rows[0].pending, true);
  assert.equal(rows[0].onboarding, "NOT_STARTED");
  assert.equal(await C.pendingCount(), 1);
  assert.equal(await db.notification.count({ where: { audience: "STAFF", dedupeKey: `client-new:${sid}` } }), 1);
});

test("7: confirmação bloqueada com onboarding incompleto", async () => {
  const r = await C.confirmClient(t1, sid);
  assert.ok(!r.ok && r.code === "INCOMPLETE");
});

test("4: rascunho e progresso; conclusão inválida é recusada", async () => {
  const draft = await C.saveForm(sid, "PERSONAL", { gender: "Feminino", cep: "01001000" }, false);
  assert.equal(draft.status, "IN_PROGRESS");
  assert.ok(draft.progress! > 0 && draft.progress! < 50);
  const bad = await C.saveForm(sid, "PERSONAL", { ...PERSONAL, cep: "1" }, true);
  assert.ok(!bad.ok && bad.errors?.cep);
  assert.equal((await db.student.findUniqueOrThrow({ where: { id: sid } })).onboardingStatus, "IN_PROGRESS");
});

test("5-6: formulários concluídos guardam todas as respostas; CPF fica só na conta", async () => {
  assert.ok((await C.saveForm(sid, "PERSONAL", PERSONAL, true)).ok);
  let row = (await C.listClients(t1))[0];
  assert.equal(row.forms.PERSONAL, "COMPLETED");
  assert.equal(row.progress, 50);
  assert.ok((await C.saveForm(sid, "EQUIPMENT", { ...EQUIPMENT, hacked: "x", chest: ["peck-deck", "invalido"] }, true)).ok);
  row = (await C.listClients(t1))[0];
  assert.equal(row.onboarding, "COMPLETED");
  assert.equal(row.progress, 100);
  assert.equal(row.plan, "Mensal Teste");
  assert.ok(!JSON.stringify(row).includes("52998224725"));
  const s = await db.student.findUniqueOrThrow({ where: { id: sid }, include: { user: true, forms: true } });
  assert.equal(s.confirmationStatus, "PENDING");
  assert.ok(s.onboardingCompletedAt);
  assert.equal(s.user.cpf, "52998224725");
  assert.equal(s.user.phone, "(11) 91234-5678");
  const eq = JSON.parse(s.forms.find((f) => f.formKey === "EQUIPMENT")!.answers);
  assert.deepEqual(eq.chest, ["peck-deck"]);
  assert.deepEqual(eq.cardio, ["esteira", "bicicleta"]);
  assert.equal(eq.other, "Mochila com peso");
  assert.equal(eq.hacked, undefined);
  assert.equal(JSON.parse(s.forms.find((f) => f.formKey === "PERSONAL")!.answers).cpf, undefined);
  const keys = (await db.notification.findMany({ where: { dedupeKey: { startsWith: "client-" } } })).map((n) => n.dedupeKey);
  assert.ok(keys.includes(`client-form:${sid}:PERSONAL`) && keys.includes(`client-form:${sid}:EQUIPMENT`) && keys.includes(`client-onboarded:${sid}`));
});

test("formulário concluído não volta a incompleto", async () => {
  const r = await C.saveForm(sid, "PERSONAL", { ...PERSONAL, street: "" }, false);
  assert.ok(!r.ok && r.errors?.street);
  assert.equal((await db.student.findUniqueOrThrow({ where: { id: sid } })).onboardingStatus, "COMPLETED");
});

test("12: duas confirmações simultâneas geram um único responsável", async () => {
  const results = await Promise.all([C.confirmClient(t1, sid), C.confirmClient(t2, sid)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  const lost = results.find((r) => !r.ok)!;
  assert.ok(!lost.ok && lost.code === "TAKEN" && lost.trainerName);
  assert.equal(await db.trainerAssignment.count({ where: { studentId: sid } }), 1);
});

test("8-10: confirmação vincula, registra autoria, notifica, é idempotente e entra em Meus Alunos", async () => {
  const s = await db.student.findUniqueOrThrow({ where: { id: sid } });
  const winner = s.trainerId === t1.id ? t1 : t2;
  assert.equal(s.confirmationStatus, "CONFIRMED");
  assert.equal(s.confirmedById, winner.id);
  assert.equal(s.status, "ACTIVE");
  assert.ok(s.confirmedAt);
  const before = await db.notification.count();
  const again = await C.confirmClient(winner, sid);
  assert.ok(again.ok && again.already);
  assert.equal(await db.notification.count(), before);
  assert.equal(await db.notification.count({ where: { userId: s.userId, type: "CLIENT" } }), 1);
  assert.equal(await db.student.count({ where: { trainerId: winner.id, confirmationStatus: "CONFIRMED" } }), 1);
});

test("13: somente o admin transfere, com histórico e proteção contra dados desatualizados", async () => {
  const cur = (await db.student.findUniqueOrThrow({ where: { id: sid } })).trainerId!;
  const [from, to] = cur === t1.id ? [t1, t2] : [t2, t1];
  const denied = await C.transferClient(to, sid, to.id, from.id);
  assert.ok(!denied.ok && denied.code === "FORBIDDEN");
  assert.ok((await C.transferClient(admin, sid, to.id, from.id)).ok);
  const repeat = await C.transferClient(admin, sid, to.id, from.id);
  assert.ok(repeat.ok && repeat.already);
  const stale = await C.transferClient(admin, sid, from.id, null);
  assert.ok(!stale.ok && stale.code === "TAKEN");
  const hist = await db.trainerAssignment.findMany({ where: { studentId: sid }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(hist.map((h) => h.type), ["CONFIRM", "TRANSFER"]);
  assert.equal(await db.activityLog.count({ where: { action: "client.transfer", studentId: sid } }), 1);
});

test("14: permissões no backend", async () => {
  const other = await newClient("c2@t.dev", "Segundo");
  const student = await C.confirmClient({ id: "x", role: "STUDENT", name: "x" }, other);
  assert.ok(!student.ok && student.code === "FORBIDDEN");
  const forOther = await C.confirmClient(t1, other, t2.id);
  assert.ok(!forOther.ok && forOther.code === "FORBIDDEN");
  const noTrainer = await C.confirmClient(admin, other);
  assert.ok(!noTrainer.ok && noTrainer.code === "INVALID");
  await C.saveForm(other, "PERSONAL", { ...PERSONAL, cpf: "11144477735" }, true);
  await C.saveForm(other, "EQUIPMENT", EQUIPMENT, true);
  const toAdmin = await C.confirmClient(admin, other, admin.id);
  assert.ok(!toAdmin.ok && toAdmin.code === "INVALID");
  assert.ok((await C.confirmClient(admin, other, t1.id)).ok);

  const s = await db.student.findUniqueOrThrow({ where: { id: other } });
  assert.equal(staffCanManage(t1, s), true);
  assert.equal(staffCanManage(t2, s), false);
  assert.equal(staffCanManage(admin, s), true);
  assert.equal(staffCanManage(t2, { confirmationStatus: "PENDING", trainerId: null }), false);
  assert.equal(staffCanManage(t2, { confirmationStatus: "CONFIRMED", trainerId: null }), true);
  assert.equal(await db.student.count({ where: { id: other, AND: [studentScope(t2)] } }), 0);
  assert.equal(await db.student.count({ where: { id: other, AND: [studentScope(t1)] } }), 1);
  const row = (await C.listClients(t2)).find((r) => r.id === other)!;
  assert.equal(row.canManage, false);
  assert.equal(row.phone, "•••• 5678");
  assert.equal((await C.listClients({ id: "x", role: "STUDENT" })).length, 0);
});

test("15: dados persistem em nova conexão", async () => {
  const fresh = new PrismaClient({ datasources: { db: { url } } });
  const s = await fresh.student.findUniqueOrThrow({ where: { id: sid }, include: { forms: true, assignments: true } });
  assert.equal(s.forms.filter((f) => f.status === "COMPLETED").length, 2);
  assert.equal(s.assignments.length, 2);
  await fresh.$disconnect();
});

test("regras puras: responsável legal para menores, sanitização e máscaras", () => {
  const def = getForm("PERSONAL", ["Mensal Teste"]);
  const minor = validate(def, { ...PERSONAL, birthDate: `${new Date().getUTCFullYear() - 15}-01-01` });
  assert.ok(minor.guardianName && minor.guardianCpf);
  assert.deepEqual(validate(def, PERSONAL), {});
  assert.equal(sanitize(def, { state: "XX", fullName: "a".repeat(999) }).state, undefined);
  assert.deepEqual(sanitize(getForm("EQUIPMENT"), { bars: ["barra-w", "nenhum"] }).bars, ["nenhum"]);
  assert.equal(summarize([]).status, "NOT_STARTED");
  assert.equal(maskCpf("52998224725"), "***.982.247-**");
  assert.equal(maskPhone("(11) 91234-5678"), "•••• 5678");
});
