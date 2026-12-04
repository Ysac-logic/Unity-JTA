"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { canAccessStudent, isStaffRole, requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { notifyStaff } from "@/lib/notify";
import { dateOnly, fDate, today } from "@/lib/dates";
import { MEASURES, str, toNum } from "@/lib/labels";
import { deletePhotoFile } from "@/lib/photos";
import { clampNum } from "@/lib/security";

export async function addMeasurement(studentId: string, fd: FormData) {
  const user = await requireUser();
  if (!(await canAccessStudent(user, studentId))) return;

  const values = Object.fromEntries(MEASURES.map((m) => [m.key, clampNum(toNum(fd.get(m.key)), 0, 1000)]));
  const customLabel = str(fd.get("customLabel"))?.slice(0, 60);
  const customValue = clampNum(toNum(fd.get("customValue")), -100000, 100000);
  const custom = customLabel && customValue != null ? JSON.stringify([{ label: customLabel, value: customValue, unit: str(fd.get("customUnit"))?.slice(0, 10) ?? "cm" }]) : null;
  if (Object.values(values).every((v) => v == null) && !custom) return;

  const date = str(fd.get("date")) ? dateOnly(String(fd.get("date"))) : today();
  await db.measurement.create({ data: { studentId, date, ...values, custom, notes: str(fd.get("notes"))?.slice(0, 1000) ?? null, recordedById: user.id } });

  const student = await db.student.findUniqueOrThrow({ where: { id: studentId }, include: { user: true } });
  await logActivity({ actorId: user.id, action: "measurement.create", entityType: "measurement", studentId, description: `Medidas de ${student.user.name} (${fDate(date)}) atualizadas por ${user.name}.` });
  if (!isStaffRole(user.role)) {
    await notifyStaff({ type: "EVOLUTION", title: `${user.name.split(" ")[0]} registrou novas medidas.`, link: `/admin/alunos/${studentId}?tab=evolucao` });
  }
  revalidatePath("/aluno/evolucao");
  revalidatePath(`/admin/alunos/${studentId}`);
}

export async function deletePhoto(photoId: string) {
  const user = await requireUser();
  const photo = await db.progressPhoto.findUnique({ where: { id: photoId } });
  if (!photo || !(await canAccessStudent(user, photo.studentId))) return; // mesma resposta p/ inexistente e sem permissão
  await db.progressPhoto.delete({ where: { id: photoId } });
  await deletePhotoFile(photo.filePath);
  await logActivity({ actorId: user.id, action: "photo.delete", entityType: "photo", entityId: photoId, studentId: photo.studentId, description: `Foto de evolução de ${fDate(photo.takenAt)} removida por ${user.name}.` });
  revalidatePath("/aluno/evolucao");
  revalidatePath(`/admin/alunos/${photo.studentId}`);
}
