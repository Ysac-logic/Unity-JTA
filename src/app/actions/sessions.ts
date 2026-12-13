"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireStudent } from "@/lib/auth";
import { notifyStaff, notifyUser } from "@/lib/notify";
import { clampInt, clampNum } from "@/lib/security";
import { hit } from "@/lib/rate-limit";

export type SessionPayload = {
  workoutId: string;
  startedAt: string;
  finishedAt: string;
  exercises: { exerciseId: string; name: string; done: boolean; sets: { reps: number | null; loadKg: number | null; done: boolean }[] }[];
};

export async function finishSession(p: SessionPayload) {
  const { user, student } = await requireStudent();
  // Limita gravações (cada treino concluído gera sessão, séries e notificações): 30/hora é folgado para uso real.
  if (!hit(`session:${user.id}`, 30, 60 * 60_000).ok) throw new Error("Muitos treinos registrados em sequência. Aguarde alguns minutos.");
  const workout = await db.workout.findFirst({ where: { id: String(p?.workoutId ?? ""), studentId: student.id }, include: { items: { select: { exerciseId: true } } } });
  if (!workout) throw new Error("Treino não encontrado.");

  // Nunca confie no payload do cliente: limita tamanhos e só aceita exercícios que pertencem ao treino.
  const allowed = new Set(workout.items.map((i) => i.exerciseId));
  const exs = (Array.isArray(p.exercises) ? p.exercises : [])
    .filter((e) => allowed.has(e?.exerciseId))
    .slice(0, 80)
    .map((e) => ({
      exerciseId: e.exerciseId,
      name: String(e.name ?? "").slice(0, 120),
      done: !!e.done,
      sets: (Array.isArray(e.sets) ? e.sets : []).slice(0, 30).map((s) => ({ reps: clampNum(s?.reps, 0, 1000) == null ? null : clampInt(s.reps, 0, 1000), loadKg: clampNum(s?.loadKg, 0, 2000), done: !!s?.done })),
    }));
  const now = Date.now();
  const startedAt = new Date(p.startedAt);
  const finishedAt = new Date(p.finishedAt);
  if (isNaN(startedAt.getTime()) || isNaN(finishedAt.getTime()) || finishedAt.getTime() > now + 5 * 60_000 || finishedAt < startedAt) throw new Error("Datas inválidas.");
  const total = exs.length;
  const completed = exs.filter((e) => e.done || e.sets.some((s) => s.done)).length;
  const pct = total ? Math.round((completed / total) * 100) : 0;

  const session = await db.workoutSession.create({
    data: {
      studentId: student.id,
      workoutId: workout.id,
      workoutName: workout.name,
      startedAt,
      finishedAt,
      durationSec: Math.min(86_400, Math.max(0, Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000))),
      totalExercises: total,
      completedExercises: completed,
      completionPct: pct,
      sets: {
        create: exs.flatMap((e) =>
          e.sets.map((s, i) => ({ exerciseId: e.exerciseId, exerciseName: e.name, setNumber: i + 1, reps: s.reps, loadKg: s.loadKg, completed: s.done })),
        ),
      },
    },
  });

  await notifyUser(user.id, { type: "SESSION", title: "Você completou seu treino!", body: `${workout.name} · ${pct}% concluído`, link: `/aluno/historico/${session.id}` });
  await notifyStaff({ type: "SESSION", title: `${user.name.split(" ")[0]} concluiu o treino ${workout.label ?? ""}`.trim() + ".", body: `${workout.name} · ${pct}%`, link: `/admin/alunos/${student.id}?tab=historico` });
  revalidatePath("/aluno", "layout");
  return { id: session.id };
}
