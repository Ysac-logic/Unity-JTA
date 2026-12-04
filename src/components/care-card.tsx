import { db } from "@/lib/db";
import { listTrainers } from "@/lib/clients";
import { fDateTime } from "@/lib/dates";
import { Card, SectionTitle } from "./ui";
import { TransferForm } from "./transfer-form";

const TYPE: Record<string, string> = { CONFIRM: "Confirmação", ASSIGN: "Atribuição", TRANSFER: "Transferência" };

/** Responsável, transferência (admin) e histórico de atribuições. */
export async function CareCard({ studentId, isAdmin }: { studentId: string; isAdmin: boolean }) {
  const [s, trainers] = await Promise.all([
    db.student.findUniqueOrThrow({
      where: { id: studentId },
      include: {
        trainer: { select: { name: true } },
        confirmedBy: { select: { name: true } },
        assignments: { orderBy: { createdAt: "desc" }, include: { fromTrainer: { select: { name: true } }, toTrainer: { select: { name: true } }, byUser: { select: { name: true } } } },
      },
    }),
    isAdmin ? listTrainers() : [],
  ]);
  return (
    <section>
      <SectionTitle>Acompanhamento</SectionTitle>
      <Card className="divide-y divide-line">
        <div className="p-4">
          <p className="text-sm text-muted">Personal responsável</p>
          <p className="font-semibold">{s.trainer?.name ?? "Sem responsável definido"}</p>
          {s.confirmedAt && <p className="mt-1 text-xs text-subtle tnum">Confirmado por {s.confirmedBy?.name ?? "usuário removido"} em {fDateTime(s.confirmedAt)}</p>}
        </div>
        {isAdmin && s.confirmationStatus === "CONFIRMED" && (
          <div className="p-4">
            <TransferForm key={s.trainerId ?? "none"} studentId={studentId} currentId={s.trainerId} trainers={trainers} />
          </div>
        )}
        {s.assignments.map((h) => (
          <div key={h.id} className="p-4">
            <p className="text-sm">
              <span className="font-semibold">{TYPE[h.type] ?? h.type}:</span> {h.fromTrainer && `${h.fromTrainer.name} → `}
              {h.toTrainer?.name ?? "usuário removido"}
            </p>
            <p className="text-xs text-subtle tnum">por {h.byUser?.name ?? "usuário removido"} · {fDateTime(h.createdAt)}</p>
          </div>
        ))}
      </Card>
    </section>
  );
}
