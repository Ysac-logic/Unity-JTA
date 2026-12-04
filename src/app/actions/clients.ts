"use server";

import { revalidatePath } from "next/cache";
import { requireStaff, requireStudent } from "@/lib/auth";
import { confirmClient, saveForm, transferClient, type CareResult, type SaveResult } from "@/lib/clients";
import { hit } from "@/lib/rate-limit";
import type { FormKey } from "@/lib/onboarding";

export async function confirmClientAction(studentId: string, trainerId?: string): Promise<CareResult> {
  const actor = await requireStaff();
  const r = await confirmClient(actor, String(studentId), trainerId ? String(trainerId) : null);
  revalidatePath("/admin", "layout");
  return r;
}

export async function transferClientAction(studentId: string, toTrainerId: string, expectedFrom: string | null): Promise<CareResult> {
  const actor = await requireStaff();
  const r = await transferClient(actor, String(studentId), String(toTrainerId), expectedFrom ? String(expectedFrom) : null);
  revalidatePath("/admin", "layout");
  return r;
}

export async function saveFormAction(formKey: FormKey, answers: unknown, submit: boolean): Promise<SaveResult> {
  const { user, student } = await requireStudent({ allowPending: true });
  if (!hit(`form:${user.id}`, 600, 60 * 60_000).ok) return { ok: false, error: "Muitos salvamentos seguidos. Aguarde alguns minutos." };
  if (JSON.stringify(answers ?? {}).length > 30_000) return { ok: false, error: "Respostas longas demais." };
  const r = await saveForm(student.id, formKey, answers, submit === true);
  if (submit) revalidatePath("/aluno", "layout");
  return r;
}
