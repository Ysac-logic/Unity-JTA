// Popula um banco DESCARTÁVEL com dados sintéticos para teste de carga (nenhum dado pessoal real).
// Uso: LOAD_DATABASE_URL=postgresql://.../luj_load node tests/load/seed-load.mjs [alunos=600]
// Recusa rodar se a URL não terminar em "_load" (proteção contra apagar um banco real).
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const url = process.env.LOAD_DATABASE_URL ?? "";
if (!/_load(\?|$)/.test(url)) throw new Error("Defina LOAD_DATABASE_URL apontando para um banco cujo nome termina em _load.");
if (process.env.NODE_ENV === "production") throw new Error("Nunca rode em produção.");

const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const db = new PrismaClient({ datasources: { db: { url } } });

const N = Number(process.argv[2] ?? 600);
const PASSWORD = "Carga2026x";
const DAY = 86_400_000;
const id = () => randomUUID().replace(/-/g, "").slice(0, 25);
const noon = (d) => new Date(`${d.toISOString().slice(0, 10)}T12:00:00.000Z`);
const chunk = async (model, rows, size = 2000) => {
  for (let i = 0; i < rows.length; i += size) await db[model].createMany({ data: rows.slice(i, i + size) });
};

async function main() {
  const tables = ["SetLog", "WorkoutSession", "WorkoutExercise", "Workout", "Payment", "Invoice", "Subscription", "Plan", "Notification", "ActivityLog", "FormResponse", "TrainerAssignment", "Measurement", "ProgressPhoto", "Note", "Message", "Student", "TemplateExercise", "WorkoutTemplate", "Exercise", "IntegrationLog", "Setting", "User"];
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} CASCADE`);

  const hash = await bcrypt.hash(PASSWORD, 12);
  const now = Date.now();
  const admin = { id: id(), name: "Admin Carga", email: "admin@load.test", passwordHash: hash, role: "ADMIN" };
  const trainers = Array.from({ length: 4 }, (_, i) => ({ id: id(), name: `Personal ${i + 1}`, email: `personal${i + 1}@load.test`, passwordHash: hash, role: "TRAINER" }));
  const users = [admin, ...trainers];
  const students = [];
  for (let i = 0; i < N; i++) {
    const uid = id();
    users.push({ id: uid, name: `Aluno Sintetico ${i + 1}`, email: `aluno${i + 1}@load.test`, passwordHash: hash, role: "STUDENT" });
    students.push({ id: id(), userId: uid, status: "ACTIVE", confirmationStatus: "CONFIRMED", onboardingStatus: "COMPLETED", onboardingProgress: 100, trainerId: i % 5 === 4 ? null : trainers[i % 4].id, startDate: new Date(now - 200 * DAY) });
  }
  await chunk("user", users);
  await chunk("student", students);
  await db.setting.create({ data: { key: "clients.rev", value: "0" } });

  const exercises = Array.from({ length: 60 }, (_, i) => ({ id: id(), name: `Exercicio ${i + 1}`, muscleGroup: ["Peito", "Costas", "Pernas", "Ombros"][i % 4] }));
  await chunk("exercise", exercises);
  const plan = { id: id(), name: "Mensal", priceCents: 19900 };
  await db.plan.create({ data: plan });

  const workouts = [], items = [], sessions = [], sets = [], subs = [], invoices = [];
  for (const s of students) {
    const ws = ["A", "B", "C"].map((label, k) => ({ id: id(), studentId: s.id, name: `Treino ${label}`, label, position: k, dayOfWeek: null }));
    workouts.push(...ws);
    for (const w of ws) for (let j = 0; j < 6; j++) items.push({ id: id(), workoutId: w.id, exerciseId: exercises[(j * 7 + w.position) % 60].id, position: j, sets: 3, reps: "10", loadKg: 20 + j * 5 });
    for (let k = 0; k < 30; k++) {
      const w = ws[k % 3];
      const finishedAt = new Date(now - (k * 2 + 1) * DAY);
      const sid = id();
      sessions.push({ id: sid, studentId: s.id, workoutId: w.id, workoutName: w.name, startedAt: new Date(finishedAt.getTime() - 3600_000), finishedAt, durationSec: 3600, totalExercises: 6, completedExercises: 6, completionPct: 100 });
      for (let j = 0; j < 6; j++) for (let n = 1; n <= 3; n++) sets.push({ id: id(), sessionId: sid, exerciseId: exercises[(j * 7 + w.position) % 60].id, exerciseName: `Exercicio`, setNumber: n, reps: 10, loadKg: 20 + j * 5 + (30 - k) * 0.5 });
    }
    const due = noon(new Date(now + ((students.indexOf(s) % 40) - 10) * DAY));
    const sub = { id: id(), studentId: s.id, planId: plan.id, amountCents: 19900, startDate: new Date(now - 200 * DAY), firstDueDate: due, nextDueDate: due };
    subs.push(sub);
    invoices.push({ id: id(), subscriptionId: sub.id, studentId: s.id, reference: due.toISOString().slice(0, 7), amountCents: 19900, dueDate: due });
  }
  await chunk("workout", workouts);
  await chunk("workoutExercise", items);
  await chunk("workoutSession", sessions);
  await chunk("setLog", sets, 5000);
  await chunk("subscription", subs);
  await chunk("invoice", invoices);

  const out = { password: PASSWORD, admin: admin.email, adminId: admin.id, trainers: trainers.map((t) => ({ id: t.id, email: t.email })), students: students.map((s, i) => ({ id: s.id, userId: s.userId, email: `aluno${i + 1}@load.test`, workoutId: workouts[i * 3].id, exerciseIds: items.filter((it) => it.workoutId === workouts[i * 3].id).map((it) => it.exerciseId), trainerId: s.trainerId })) };
  writeFileSync(new URL("./fixtures.json", import.meta.url), JSON.stringify(out));
  console.log({ users: users.length, students: students.length, sessions: sessions.length, sets: sets.length, invoices: invoices.length });
}

main().finally(() => db.$disconnect());
