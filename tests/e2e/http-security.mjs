// Testes E2E de segurança via HTTP contra o app rodando LOCALMENTE (next start) sobre o banco de carga sintético.
// Uso: AUTH_SECRET=... BASE=http://localhost:3100 node tests/e2e/http-security.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { SignJWT } = require("jose");
const BASE = process.env.BASE ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) throw new Error("Somente localhost.");
const KEY = new TextEncoder().encode(process.env.AUTH_SECRET ?? "dev-secret-low-unity-jta");
const fx = JSON.parse(readFileSync(new URL("../load/fixtures.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(new URL("../../.next/server/server-reference-manifest.json", import.meta.url), "utf8")).node;
const actionId = (name) => Object.entries(manifest).find(([, v]) => v.exportedName === name)?.[0];

const tok = (uid, role, { key = KEY, tv = 0 } = {}) => new SignJWT({ uid, role, name: "x", tv }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(key);
const get = (path, cookie, headers = {}) => fetch(BASE + path, { redirect: "manual", headers: { ...(cookie && { cookie: `luj_session=${cookie}` }), ...headers } });

const [sA, sB] = [fx.students[0], fx.students[1]];
const t1 = fx.trainers[0];
const otherTrainersStudent = fx.students.find((s) => s.trainerId && s.trainerId !== t1.id);

test("rotas privadas exigem sessão", async () => {
  for (const p of ["/aluno", "/admin", "/admin/usuarios"]) {
    const r = await get(p);
    assert.equal(r.status, 307, p);
    assert.match(r.headers.get("location") ?? "", /\/login/);
  }
  assert.equal((await get(`/api/usuarios/${sA.userId}/exportar`)).status, 401);
  assert.equal((await get("/api/photos/qualquer")).status, 401);
  assert.equal((await get("/api/clientes/stream")).status, 401);
});

test("JWT forjado (outra chave), versão revogada e alg=none são recusados", async () => {
  const forged = await tok(fx.adminId, "ADMIN", { key: new TextEncoder().encode("chave-errada-0123456789-abcdefghij") });
  assert.equal((await get("/admin", forged)).status, 307);
  const revoked = await tok(fx.adminId, "ADMIN", { tv: 99 });
  const r = await get("/admin", revoked);
  assert.equal(r.status, 307);
  const none = Buffer.from('{"alg":"none"}').toString("base64url") + "." + Buffer.from(JSON.stringify({ uid: fx.adminId, role: "ADMIN", tv: 0, exp: 9999999999 })).toString("base64url") + ".";
  assert.equal((await get("/admin", none)).status, 307);
});

test("escalonamento de papel: aluno não acessa área da equipe nem APIs de admin", async () => {
  const st = await tok(sA.userId, "STUDENT");
  const r = await get("/admin", st);
  assert.equal(r.status, 307);
  assert.doesNotMatch(r.headers.get("location") ?? "", /\/admin/);
  // Papel ADMIN no token mas usuário real é aluno: o banco prevalece.
  const lying = await tok(sA.userId, "ADMIN");
  const r2 = await get("/admin/usuarios", lying);
  assert.ok([307, 200].includes(r2.status));
  if (r2.status === 200) assert.doesNotMatch(await r2.text(), /Somente administrador/);
  assert.equal((await get(`/api/usuarios/${sB.userId}/exportar`, st)).status, 403);
  assert.equal((await get("/api/clientes/stream", st)).status, 403);
});

test("personal não exporta dados (somente admin) e não vê aluno de outro personal", async () => {
  const tr = await tok(t1.id, "TRAINER");
  assert.equal((await get(`/api/usuarios/${sA.userId}/exportar`, tr)).status, 403);
  const page = await (await get(`/admin/alunos/${otherTrainersStudent.id}`, tr)).text();
  assert.doesNotMatch(page, /Treino A/); // treinos do aluno não aparecem
});

test("IDOR: aluno não abre treino de outro aluno nem registra treino nele", async () => {
  const st = await tok(sA.userId, "STUDENT");
  assert.equal((await get(`/aluno/treinos/${sB.workoutId}`, st)).status, 404);
  const now = Date.now();
  const payload = { workoutId: sB.workoutId, startedAt: new Date(now - 3600_000).toISOString(), finishedAt: new Date(now).toISOString(), exercises: [] };
  const r = await fetch(`${BASE}/aluno/treinos/${sA.workoutId}/executar`, {
    method: "POST",
    headers: { "Next-Action": actionId("finishSession"), Accept: "text/x-component", Origin: BASE, cookie: `luj_session=${st}`, "content-type": "text/plain;charset=UTF-8" },
    body: JSON.stringify([payload]),
  });
  const text = await r.text();
  assert.doesNotMatch(text, /\n1:\{"id":"/); // nenhuma sessão criada
});

test("CSRF: server action com Origin de outro site é recusada", async () => {
  const st = await tok(sA.userId, "STUDENT");
  const r = await fetch(`${BASE}/aluno/treinos/${sA.workoutId}/executar`, {
    method: "POST",
    headers: { "Next-Action": actionId("finishSession"), Accept: "text/x-component", Origin: "https://evil.example", cookie: `luj_session=${st}`, "content-type": "text/plain;charset=UTF-8" },
    body: JSON.stringify([{ workoutId: sA.workoutId, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), exercises: [] }]),
  });
  assert.notEqual(r.status, 200);
});

test("upload com Origin externa é recusado", async () => {
  const st = await tok(sA.userId, "STUDENT");
  const fd = new FormData();
  fd.append("angle", "FRONT");
  const r = await fetch(`${BASE}/api/photos`, { method: "POST", body: fd, headers: { cookie: `luj_session=${st}`, Origin: "https://evil.example" } });
  assert.equal(r.status, 403);
});

test("cabeçalhos de segurança e health check", async () => {
  const r = await get("/login");
  for (const h of ["content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy"]) assert.ok(r.headers.get(h), h);
  assert.equal(r.headers.get("x-powered-by"), null);
  const priv = await get("/aluno", await tok(sA.userId, "STUDENT"));
  assert.match(priv.headers.get("cache-control") ?? "", /no-store/);
  const hc = await get("/api/health");
  assert.equal(hc.status, 200);
  assert.deepEqual(await hc.json(), { status: "ok" });
});

test("login: mensagem genérica para e-mail inexistente e senha errada (sem enumeração)", async () => {
  const call = async (email, password) => {
    const fd = new FormData();
    fd.append("_1_email", email);
    fd.append("_1_password", password);
    fd.append("0", '["$undefined","$K1"]');
    const r = await fetch(`${BASE}/login`, { method: "POST", body: fd, headers: { "Next-Action": actionId("login"), Accept: "text/x-component", Origin: BASE, "x-forwarded-for": `10.200.${Math.floor(Math.random() * 250)}.1` } });
    return (await r.text()).match(/"error":"([^"]+)"/)?.[1];
  };
  const a = await call("nao-existe@load.test", "Qualquer123");
  const b = await call(sA.email, "SenhaErrada123");
  assert.ok(a);
  assert.equal(a, b);
});
