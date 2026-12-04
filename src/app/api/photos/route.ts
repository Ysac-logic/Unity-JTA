import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { canAccessStudent, getCurrentUser, isStaffRole } from "@/lib/auth";
import { savePhotoFile, STORED_PHOTO_MIME } from "@/lib/photos";
import { logActivity } from "@/lib/activity";
import { notifyStaff } from "@/lib/notify";
import { dateOnly, fDate, today } from "@/lib/dates";
import { ANGLES } from "@/lib/labels";
import { hit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  // CSRF: exige que a requisição venha do próprio site.
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > 14 * 1024 * 1024) return NextResponse.json({ error: "A foto deve ter no máximo 12 MB." }, { status: 413 });
  if (!hit(`upload:${user.id}`, 30, 60 * 60_000).ok) return NextResponse.json({ error: "Muitos envios. Tente novamente mais tarde." }, { status: 429 });

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Requisição inválida." }, { status: 400 });
  }
  const studentId = String(fd.get("studentId") ?? user.student?.id ?? "");
  if (!studentId || !(await canAccessStudent(user, studentId))) return NextResponse.json({ error: "Acesso negado." }, { status: 403 });

  const angle = String(fd.get("angle") ?? "");
  if (!ANGLES[angle]) return NextResponse.json({ error: "Escolha o ângulo da foto." }, { status: 400 });
  const takenAt = fd.get("takenAt") ? dateOnly(String(fd.get("takenAt"))) : today();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Selecione uma foto." }, { status: 400 });

  try {
    const filePath = await savePhotoFile(studentId, file);
    const photo = await db.progressPhoto.create({ data: { studentId, angle, takenAt, filePath, mimeType: STORED_PHOTO_MIME, uploadedById: user.id } });
    await logActivity({ actorId: user.id, action: "photo.upload", entityType: "photo", entityId: photo.id, studentId, description: `Foto de evolução (${ANGLES[angle]}, ${fDate(takenAt)}) enviada por ${user.name}.` });
    if (!isStaffRole(user.role)) {
      await notifyStaff({ type: "EVOLUTION", title: `${user.name.split(" ")[0]} enviou uma nova foto de evolução.`, body: `${ANGLES[angle]} · ${fDate(takenAt)}`, link: `/admin/alunos/${studentId}?tab=evolucao` });
    }
    return NextResponse.json({ id: photo.id });
  } catch (e) {
    // Só repassa mensagens de validação conhecidas (lançadas por savePhotoFile); o resto é genérico.
    const known = e instanceof Error && /^(Formato|A foto|Não foi possível|Aluno inválido)/.test(e.message);
    return NextResponse.json({ error: known ? (e as Error).message : "Falha no envio." }, { status: 400 });
  }
}
