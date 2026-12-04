"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isStaffRole, requireUser } from "@/lib/auth";
import { staffInbox } from "@/lib/access";

export async function markAllRead() {
  const user = await requireUser();
  const where = isStaffRole(user.role) ? { ...staffInbox(user.id), readAt: null } : { userId: user.id, readAt: null };
  await db.notification.updateMany({ where, data: { readAt: new Date() } });
  revalidatePath(isStaffRole(user.role) ? "/admin" : "/aluno", "layout");
}
