import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";

export const dynamic = "force-dynamic";

/** LGPD art. 18 (acesso/portabilidade): exporta em JSON os dados de um aluno. Somente ADMIN; fica registrado.
 * Não inclui hash de senha nem arquivos de fotos (apenas metadados; os arquivos são entregues à parte, se pedido). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentUser();
  if (!actor || actor.role !== "ADMIN") return new Response("Não autorizado.", { status: actor ? 403 : 401 });
  const { id } = await params;
  const user = await db.user.findFirst({
    where: { id, role: "STUDENT" },
    select: { id: true, name: true, email: true, phone: true, cpf: true, active: true, lastLoginAt: true, createdAt: true, updatedAt: true },
  });
  if (!user) return new Response("Não encontrado.", { status: 404 });
  const student = await db.student.findUnique({
    where: { userId: id },
    include: {
      forms: true,
      workouts: { include: { items: { include: { exercise: { select: { name: true } } } } } },
      sessions: { include: { sets: true }, orderBy: { finishedAt: "asc" } },
      measurements: { orderBy: { date: "asc" } },
      photos: { select: { id: true, takenAt: true, angle: true, createdAt: true } },
      subscriptions: { include: { plan: { select: { name: true } } } },
      invoices: { include: { payments: { select: { amountCents: true, paidAt: true, method: true, createdAt: true } } } },
      notes: { select: { body: true, createdAt: true } },
      assignments: { select: { type: true, createdAt: true } },
    },
  });
  const [notifications, messages] = await Promise.all([
    db.notification.findMany({ where: { userId: id }, select: { type: true, title: true, body: true, readAt: true, createdAt: true } }),
    db.message.findMany({ where: { senderId: id }, select: { body: true, createdAt: true } }),
  ]);
  await logActivity({ actorId: actor.id, action: "lgpd.export", entityType: "user", entityId: id, studentId: student?.id, description: `Dados de ${user.name} exportados (LGPD) por ${actor.name}.` });
  const body = JSON.stringify({ exportedAt: new Date().toISOString(), user, student, notifications, messages }, null, 2);
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="dados-${id}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
