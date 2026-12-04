import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser, isStaffRole } from "@/lib/auth";
import { readPhotoFile, STORED_PHOTO_MIME } from "@/lib/photos";

/** Foto de perfil: o próprio usuário e a equipe. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Não autenticado.", { status: 401 });
  const target = user.id === id || isStaffRole(user.role) ? await db.user.findUnique({ where: { id }, select: { avatarPath: true } }) : null;
  if (!target?.avatarPath) return new NextResponse("Não encontrado.", { status: 404 });
  try {
    const buf = await readPhotoFile(target.avatarPath);
    return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": STORED_PHOTO_MIME, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new NextResponse("Arquivo indisponível.", { status: 404 });
  }
}
