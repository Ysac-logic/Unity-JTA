// Teste de carga sem dependências externas (Node 22+). Somente para ambiente LOCAL/homologação.
// Pré-requisitos: banco descartável populado por seed-load.mjs e o app rodando em produção (next build && next start)
// com o MESMO AUTH_SECRET informado aqui.
// Uso: AUTH_SECRET=... BASE=http://localhost:3100 SERVER_PID=1234 LOAD_DATABASE_URL=... node tests/load/run-load.mjs 10,50,100 [segundos=20] [pensar_ms=1000-3000]
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";

const require = createRequire(import.meta.url);
const { SignJWT } = require("jose");

const BASE = process.env.BASE ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE) && process.env.ALLOW_REMOTE !== "1") throw new Error("Por segurança, só roda contra localhost (ALLOW_REMOTE=1 para homologação autorizada).");
const SECRET = new TextEncoder().encode(process.env.AUTH_SECRET ?? "dev-secret-low-unity-jta");
const LEVELS = (process.argv[2] ?? "10,50,100").split(",").map(Number);
const SECONDS = Number(process.argv[3] ?? 20);
const [THINK_MIN, THINK_MAX] = (process.argv[4] ?? "1000-3000").split("-").map(Number);
const fx = JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url), "utf8"));

// IDs das server actions a partir do build (.next).
const manifest = JSON.parse(readFileSync(new URL("../../.next/server/server-reference-manifest.json", import.meta.url), "utf8")).node;
const actionId = (file, name) => Object.entries(manifest).find(([, v]) => v.exportedName === name && v.filename.replace(/\\/g, "/").endsWith(file))?.[0];
const LOGIN = actionId("app/actions/auth.ts", "login");
const REGISTER = actionId("app/actions/users.ts", "registerStudent");
const FINISH = actionId("app/actions/sessions.ts", "finishSession");
if (!LOGIN || !REGISTER || !FINISH) throw new Error("Action IDs não encontrados; rode next build antes.");

const token = (u, role, name) => new SignJWT({ uid: u, role, name, tv: 0 }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("2h").sign(SECRET);
const cookies = {
  admin: await token(fx.adminId, "ADMIN", "Admin"),
  trainers: await Promise.all(fx.trainers.map((t) => token(t.id, "TRAINER", "Personal"))),
  students: await Promise.all(fx.students.map((s) => token(s.userId, "STUDENT", "Aluno"))),
};

let ipSeq = 0;
const fakeIp = () => `10.${(ipSeq >> 16) & 255}.${(ipSeq >> 8) & 255}.${ipSeq++ & 255}`;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function cpf() {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i);
    d.push(((s * 10) % 11) % 10);
  }
  return d.join("");
}

async function req(path, { cookie, method = "GET", headers = {}, body, ip } = {}) {
  const t0 = performance.now();
  const r = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: { ...(cookie && { cookie: `luj_session=${cookie}` }), "x-forwarded-for": ip ?? fakeIp(), ...headers },
    body,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await r.text();
  return { ms: performance.now() - t0, status: r.status, headers: r.headers, text };
}

const action = (path, id, body, cookie, ip) =>
  req(path, { method: "POST", cookie, ip, body, headers: { "Next-Action": id, Accept: "text/x-component", Origin: BASE } });

const studentIdx = () => Math.floor(Math.random() * fx.students.length);
const SCENARIOS = [
  { name: "aluno.home", w: 28, run: () => { const i = studentIdx(); return req("/aluno", { cookie: cookies.students[i] }); } },
  { name: "aluno.treino", w: 15, run: () => { const i = studentIdx(); return req(`/aluno/treinos/${fx.students[i].workoutId}`, { cookie: cookies.students[i] }); } },
  { name: "aluno.financeiro", w: 8, run: () => { const i = studentIdx(); return req("/aluno/financeiro", { cookie: cookies.students[i] }); } },
  {
    name: "aluno.registrarTreino", w: 10, run: () => {
      const i = studentIdx();
      const s = fx.students[i];
      const now = Date.now();
      const payload = { workoutId: s.workoutId, startedAt: new Date(now - 3600_000).toISOString(), finishedAt: new Date(now).toISOString(), exercises: s.exerciseIds.map((exerciseId) => ({ exerciseId, name: "Exercicio", done: true, sets: [1, 2, 3].map(() => ({ reps: 10, loadKg: 30, done: true })) })) };
      return action(`/aluno/treinos/${s.workoutId}/executar`, FINISH, JSON.stringify([payload]), cookies.students[i]).then((r) => ({ ...r, ok: r.status === 200 && /\n1:\{"id":"/.test(r.text) }));
    },
  },
  { name: "personal.painel", w: 8, run: () => req("/admin", { cookie: pick(cookies.trainers) }) },
  { name: "personal.alunos", w: 5, run: () => req("/admin/alunos", { cookie: pick(cookies.trainers) }) },
  { name: "personal.notificacoes", w: 4, run: () => req("/admin/notificacoes", { cookie: pick(cookies.trainers) }) },
  { name: "admin.financeiro", w: 3, run: () => req("/admin/financeiro", { cookie: cookies.admin }) },
  {
    name: "login", w: 12, run: () => {
      const fd = new FormData();
      fd.append("_1_email", pick(fx.students).email);
      fd.append("_1_password", fx.password);
      fd.append("0", '["$undefined","$K1"]'); // raiz por último, como o cliente React envia
      return action("/login", LOGIN, fd).then((r) => ({ ...r, ok: !!r.headers.get("x-action-redirect") }));
    },
  },
  {
    name: "cadastro", w: 4, run: () => {
      const n = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
      const fd = new FormData();
      for (const [k, v] of Object.entries({ name: `Carga ${n}`, email: `novo${n}@load.test`, cpf: cpf(), phone: "11999990000", password: "Carga2026x", confirm: "Carga2026x", consent: "on" })) fd.append(`_1_${k}`, v);
      fd.append("0", '["$undefined","$K1"]');
      return action("/cadastro", REGISTER, fd).then((r) => ({ ...r, ok: !!r.headers.get("x-action-redirect") }));
    },
  },
  { name: "health", w: 3, run: () => req(process.env.HEALTH_PATH ?? "/api/health") },
];
const TOTAL_W = SCENARIOS.reduce((s, x) => s + x.w, 0);
const choose = () => {
  let r = Math.random() * TOTAL_W;
  for (const s of SCENARIOS) if ((r -= s.w) < 0) return s;
  return SCENARIOS[0];
};

const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))] : 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sampler(pid) {
  if (!pid) return { stop: async () => ({}) };
  const ps = spawn("powershell", ["-NoProfile", "-Command", `while($true){ $p=Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if($p){ "$($p.CPU) $($p.WorkingSet64)" }; Start-Sleep -Milliseconds 1000 }`]);
  const rows = [];
  let buf = "";
  ps.stdout.on("data", (b) => {
    buf += String(b);
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const [cpu, ws] = line.trim().split(" ").map((x) => Number(x.replace(",", ".")));
      if (Number.isFinite(cpu) && Number.isFinite(ws)) rows.push({ t: Date.now(), cpu, ws });
    }
  });
  return {
    async stop() {
      ps.kill();
      if (rows.length < 2) return {};
      const a = rows[0], b = rows[rows.length - 1];
      const cpuPct = ((b.cpu - a.cpu) / ((b.t - a.t) / 1000)) * 100; // % de UM núcleo
      return { cpuAvgPctOfOneCore: Math.round(cpuPct), memPeakMB: Math.round(Math.max(...rows.map((r) => r.ws)) / 1048576), memEndMB: Math.round(b.ws / 1048576) };
    },
  };
}

async function dbConnections() {
  if (!process.env.LOAD_DATABASE_URL) return null;
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient({ datasources: { db: { url: process.env.LOAD_DATABASE_URL } } });
  let peak = 0;
  let stop = false;
  const loop = (async () => {
    while (!stop) {
      const r = await db.$queryRawUnsafe(`select count(*)::int as n from pg_stat_activity where datname = current_database()`).catch(() => [{ n: 0 }]);
      peak = Math.max(peak, r[0].n - 1);
      await sleep(1000);
    }
  })();
  return { async stop() { stop = true; await loop; await db.$disconnect(); return peak; } };
}

async function runLevel(vus) {
  const stats = new Map();
  const all = [];
  let errors = 0;
  const end = Date.now() + SECONDS * 1000;
  const cpu = sampler(Number(process.env.SERVER_PID) || 0);
  const conns = await dbConnections();
  const t0 = Date.now();
  const sampleErrors = new Map();
  await Promise.all(
    Array.from({ length: vus }, async (_, i) => {
      await sleep((i / vus) * Math.min(5000, SECONDS * 250)); // rampa
      while (Date.now() < end) {
        const sc = choose();
        let ok = false, ms = 0, status = 0, lastText = "";
        try {
          const r = await sc.run();
          ms = r.ms; status = r.status; lastText = r.text ?? "";
          ok = r.ok ?? (r.status >= 200 && r.status < 400 && !(r.status >= 300 && /\/login/.test(r.headers.get("location") ?? "")));
        } catch (e) {
          status = e.name === "TimeoutError" ? 599 : 598;
          lastText = String(e?.cause?.code ?? e?.message ?? e);
        }
        const s = stats.get(sc.name) ?? { n: 0, err: 0, lat: [] };
        s.n++; s.lat.push(ms);
        if (!ok) {
          s.err++; errors++;
          const k = `${sc.name}:${status}`;
          sampleErrors.set(k, (sampleErrors.get(k) ?? 0) + 1);
          if (!errorSamples[k] && lastText) errorSamples[k] = lastText.slice(0, 300);
        }
        stats.set(sc.name, s);
        all.push(ms);
        if (THINK_MAX > 0) await sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
      }
    }),
  );
  const elapsed = (Date.now() - t0) / 1000;
  const res = await cpu.stop();
  const peakConn = conns ? await conns.stop() : null;
  all.sort((a, b) => a - b);
  const per = Object.fromEntries([...stats].map(([k, s]) => { s.lat.sort((a, b) => a - b); return [k, { n: s.n, err: s.err, p50: Math.round(pct(s.lat, 50)), p95: Math.round(pct(s.lat, 95)), p99: Math.round(pct(s.lat, 99)) }]; }));
  return {
    vus, seconds: Math.round(elapsed), requests: all.length, rps: Math.round((all.length / elapsed) * 10) / 10,
    errorRatePct: Math.round((errors / Math.max(1, all.length)) * 10000) / 100,
    avg: Math.round(all.reduce((s, x) => s + x, 0) / Math.max(1, all.length)), p50: Math.round(pct(all, 50)), p95: Math.round(pct(all, 95)), p99: Math.round(pct(all, 99)), max: Math.round(all[all.length - 1] ?? 0),
    ...res, dbConnPeak: peakConn, errorsBy: Object.fromEntries(sampleErrors), per,
  };
}

const results = [];
const errorSamples = {};
for (const v of LEVELS) {
  const r = await runLevel(v);
  results.push(r);
  console.log(JSON.stringify({ vus: r.vus, rps: r.rps, err: r.errorRatePct, avg: r.avg, p95: r.p95, p99: r.p99, cpu: r.cpuAvgPctOfOneCore, mem: r.memPeakMB, conn: r.dbConnPeak, errorsBy: r.errorsBy }));
  await sleep(3000);
}
const out = process.env.OUT ?? new URL("./results.json", import.meta.url);
writeFileSync(out, JSON.stringify({ base: BASE, seconds: SECONDS, think: [THINK_MIN, THINK_MAX], at: new Date().toISOString(), results, errorSamples }, null, 2));
