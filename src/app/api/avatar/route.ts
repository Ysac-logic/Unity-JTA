import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { deletePhotoFile, savePhotoFile } from "@/lib/photos";
import { bumpRev } from "@/lib/clients";
import { hit } from "@/lib/rate-limit";

/** Foto de perfil enviada pelo próprio cliente. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user?.student) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > 14 * 1024 * 1024) return NextResponse.json({ error: "A foto deve ter no máximo 12 MB." }, { status: 413 });
  if (!hit(`avatar:${user.id}`, 10, 60 * 60_000).ok) return NextResponse.json({ error: "Muitos envios. Tente novamente mais tarde." }, { status: 429 });

  const fd = await req.formData().catch(() => null);
  const file = fd?.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Selecione uma foto." }, { status: 400 });
  try {
    const avatarPath = await savePhotoFile(user.student.id, file);
    await db.user.update({ where: { id: user.id }, data: { avatarPath } });
    if (user.avatarPath) await deletePhotoFile(user.avatarPath);
    await bumpRev();
    return NextResponse.json({ ok: true });
  } catch (e) {
    const known = e instanceof Error && /^(Formato|A foto|Não foi possível|Aluno inválido)/.test(e.message);
    return NextResponse.json({ error: known ? (e as Error).message : "Falha no envio." }, { status: 400 });
  }
}
