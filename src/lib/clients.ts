// Regras de negócio de novos clientes: cadastro, formulários, confirmação e transferência.
// Não depende de cookies: quem chama (server actions) autentica; aqui valida-se a permissão do ator.
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { maskPhone, staffCanManage, type Viewer } from "./access";
import { dateOnly, ymd } from "./dates";
import { isValidCpf, onlyDigits } from "./cpf";
import { GOALS } from "./labels";
import { FORM_KEYS, draftProgress, fieldError, formStatus, getForm, parseAnswers, sanitize, stripHidden, summarize, validate, type Answers, type FormKey, type FormStatus } from "./onboarding";

type Tx = Prisma.TransactionClient;
export type Actor = Viewer & { name: string };

const REV_KEY = "clients.rev";

/** Marca que a central de clientes mudou; o stream em tempo real observa este valor. */
export async function bumpRev(tx: Tx = db) {
  const value = randomUUID();
  await tx.setting.upsert({ where: { key: REV_KEY }, update: { value }, create: { key: REV_KEY, value } });
}

export async function currentRev() {
  return (await db.setting.findUnique({ where: { key: REV_KEY } }))?.value ?? "0";
}

export const pendingCount = () => db.student.count({ where: { confirmationStatus: "PENDING" } });

export async function activePlanNames(tx: Tx = db) {
  return (await tx.plan.findMany({ where: { active: true }, orderBy: { priceCents: "asc" }, select: { name: true } })).map((p) => p.name);
}

export async function announceNewClient(studentId: string) {
  const s = await db.student.findUniqueOrThrow({ where: { id: studentId }, select: { user: { select: { name: true } } } });
  // Transação em lote (1 ida ao banco, sem segurar conexão entre comandos) e notificação idempotente.
  const value = randomUUID();
  await db.$transaction([
    db.setting.upsert({ where: { key: REV_KEY }, update: { value }, create: { key: REV_KEY, value } }),
    db.notification.createMany({ data: [{ audience: "STAFF", type: "CLIENT", title: `Novo cliente cadastrado: ${s.user.name}.`, link: "/admin/novos-clientes", dedupeKey: `client-new:${studentId}` }], skipDuplicates: true }),
  ]);
}

export type SaveResult = { ok: boolean; error?: string; errors?: Record<string, string>; status?: FormStatus; progress?: number };

/** Salva rascunho (submit=false) ou conclui um formulário. Só o próprio cliente chama. */
export async function saveForm(studentId: string, formKey: FormKey, raw: unknown, submit: boolean): Promise<SaveResult> {
  if (!FORM_KEYS.includes(formKey)) return { ok: false, error: "Formulário inválido." };
  return db.$transaction(async (tx) => {
    await bumpRev(tx); // primeira escrita: obtém o lock antes das leituras
    const s = await tx.student.findUnique({ where: { id: studentId }, include: { user: true, forms: true } });
    if (!s) return { ok: false, error: "Cadastro não encontrado." };
    const def = getForm(formKey, await activePlanNames(tx));
    const existing = s.forms.find((f) => f.formKey === formKey);
    const wasCompleted = existing?.status === "COMPLETED";
    // Um plano desativado depois da resposta continua aceito para não invalidar formulários antigos.
    const planField = def.sections.flatMap((x) => x.fields).find((f) => f.id === "plan");
    const oldPlan = parseAnswers(existing?.answers).plan;
    if (planField && typeof oldPlan === "string" && !planField.options!.some((o) => o.v === oldPlan)) planField.options!.push({ v: oldPlan, l: oldPlan });

    let answers: Answers = sanitize(def, raw);
    // CPF já presente na conta é imutável por aqui e nunca é duplicado nas respostas.
    const cpf = s.user.cpf ?? (typeof answers.cpf === "string" ? onlyDigits(answers.cpf) : "");
    const withCpf: Answers = formKey === "PERSONAL" ? { ...answers, ...(cpf && { cpf }) } : answers;
    const errors = validate(def, withCpf);

    if (formKey === "PERSONAL" && !s.user.cpf && cpf && isValidCpf(cpf) && (await tx.user.findFirst({ where: { cpf, id: { not: s.userId } }, select: { id: true } }))) {
      errors.cpf = "Não foi possível usar este CPF. Fale com a equipe.";
    }
    const invalid = Object.keys(errors).length > 0;
    if (wasCompleted && invalid) return { ok: false, errors, error: "Corrija os campos destacados para salvar." };

    const completed = wasCompleted || (submit && !invalid);
    if (completed) answers = stripHidden(def, withCpf);
    const cpfToAccount = formKey === "PERSONAL" && completed && !s.user.cpf && isValidCpf(cpf);
    if (formKey === "PERSONAL" && (s.user.cpf || cpfToAccount)) delete answers.cpf;
    const progress = completed ? 100 : draftProgress(def, withCpf);
    const now = new Date();

    const data = { status: completed ? "COMPLETED" : "IN_PROGRESS", answers: JSON.stringify(answers), progress, version: def.version, completedAt: completed ? (existing?.completedAt ?? now) : null };
    await tx.formResponse.upsert({ where: { studentId_formKey: { studentId, formKey } }, update: data, create: { studentId, formKey, ...data } });

    // O cadastro só é atualizado com formulário concluído, nunca com valores digitados pela metade.
    if (formKey === "PERSONAL" && completed) {
      const ok = (id: string) => {
        const f = def.sections.flatMap((x) => x.fields).find((x) => x.id === id)!;
        return typeof answers[id] === "string" && !fieldError(f, answers) ? (answers[id] as string) : null;
      };
      const name = ok("fullName");
      const phone = ok("phone");
      await tx.user.update({ where: { id: s.userId }, data: { ...(name && name.length >= 3 && { name: name.slice(0, 120) }), ...(phone && { phone: phone.slice(0, 30) }), ...(cpfToAccount && { cpf }) } });
      const birth = ok("birthDate");
      const goal = ok("goal");
      await tx.student.update({ where: { id: studentId }, data: { ...(birth && { birthDate: dateOnly(birth) }), ...(goal && GOALS[goal] && { goal, goalOther: goal === "OUTRO" ? (ok("goalOther")?.slice(0, 120) ?? null) : null }) } });
    }

    const forms = await tx.formResponse.findMany({ where: { studentId } });
    const sum = summarize(forms);
    const finished = sum.status === "COMPLETED" && !s.onboardingCompletedAt;
    await tx.student.update({ where: { id: studentId }, data: { onboardingStatus: sum.status, onboardingProgress: sum.progress, ...(finished && { onboardingCompletedAt: now }) } });

    if (completed && !wasCompleted) {
      const who = s.user.name;
      await tx.notification.create({ data: { audience: "STAFF", type: "CLIENT", title: `${who} concluiu o formulário "${def.title}".`, link: `/admin/alunos/${studentId}?tab=formulario`, dedupeKey: `client-form:${studentId}:${formKey}` } });
      await tx.activityLog.create({ data: { actorId: s.userId, action: "form.complete", entityType: "form", entityId: formKey, studentId, description: `${who} concluiu o formulário "${def.title}".` } });
    }
    if (finished) {
      await tx.notification.create({ data: { audience: "STAFF", type: "CLIENT", title: `${s.user.name} finalizou o onboarding.`, body: s.confirmationStatus === "PENDING" ? "Aguardando confirmação de um personal." : undefined, link: "/admin/novos-clientes", dedupeKey: `client-onboarded:${studentId}` } });
    }

    const result: SaveResult = { ok: !submit || !invalid, status: data.status as FormStatus, progress: sum.progress };
    if (submit && invalid) return { ...result, errors, error: "Faltam informações para concluir. O rascunho foi salvo." };
    return result;
  });
}

export type CareResult =
  | { ok: true; already?: boolean; trainerName: string }
  | { ok: false; code: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "INCOMPLETE" | "TAKEN"; error: string; trainerName?: string };

const activeTrainer = (tx: Tx, id: string) => tx.user.findFirst({ where: { id, role: "TRAINER", active: true }, select: { id: true, name: true } });

/** Confirmação atômica: o UPDATE condicional garante um único responsável mesmo com cliques simultâneos. */
export async function confirmClient(actor: Actor, studentId: string, trainerId?: string | null): Promise<CareResult> {
  const isAdmin = actor.role === "ADMIN";
  if (!isAdmin && actor.role !== "TRAINER") return { ok: false, code: "FORBIDDEN", error: "Sem permissão para confirmar clientes." };
  if (!isAdmin && trainerId && trainerId !== actor.id) return { ok: false, code: "FORBIDDEN", error: "Somente o administrador pode atribuir outro personal." };
  const targetId = isAdmin ? trainerId : actor.id;
  if (!targetId) return { ok: false, code: "INVALID", error: "Selecione o personal responsável." };

  return db.$transaction(async (tx): Promise<CareResult> => {
    await bumpRev(tx);
    const trainer = await activeTrainer(tx, targetId);
    if (!trainer) return { ok: false, code: "INVALID", error: "Personal inválido ou inativo." };
    const now = new Date();
    const res = await tx.student.updateMany({
      where: { id: studentId, confirmationStatus: "PENDING", trainerId: null, onboardingStatus: "COMPLETED" },
      data: { confirmationStatus: "CONFIRMED", trainerId: trainer.id, confirmedById: actor.id, confirmedAt: now, status: "ACTIVE" },
    });
    const s = await tx.student.findUnique({ where: { id: studentId }, include: { user: true, trainer: { select: { name: true } } } });
    if (!s) return { ok: false, code: "NOT_FOUND", error: "Cliente não encontrado." };
    if (res.count === 0) {
      if (s.confirmationStatus === "CONFIRMED") {
        const name = s.trainer?.name ?? "sem responsável definido";
        if (s.trainerId === trainer.id) return { ok: true, already: true, trainerName: name };
        return { ok: false, code: "TAKEN", trainerName: name, error: s.trainer ? `Este cliente já possui um responsável: ${name}.` : "Este cliente já foi confirmado." };
      }
      return { ok: false, code: "INCOMPLETE", error: "O cliente ainda tem formulários obrigatórios pendentes." };
    }
    await tx.trainerAssignment.create({ data: { studentId, type: "CONFIRM", toTrainerId: trainer.id, byUserId: actor.id } });
    await tx.notification.create({ data: { audience: "USER", userId: s.userId, type: "CLIENT", title: `${trainer.name} é o seu personal responsável.`, body: "Seu cadastro foi confirmado.", link: "/aluno" } });
    await tx.notification.create({ data: { audience: "USER", userId: trainer.id, type: "CLIENT", title: `${s.user.name} foi atribuído a você.`, link: `/admin/alunos/${studentId}?tab=formulario` } });
    await tx.notification.create({ data: { audience: "STAFF", type: "CLIENT", title: `${s.user.name} foi confirmado.`, body: `Responsável: ${trainer.name}`, link: "/admin/novos-clientes" } });
    await tx.activityLog.create({ data: { actorId: actor.id, action: "client.confirm", entityType: "student", entityId: studentId, studentId, description: `${s.user.name} confirmado por ${actor.name}. Responsável: ${trainer.name}.` } });
    return { ok: true, trainerName: trainer.name };
  });
}

/** Atribui (aluno sem responsável) ou transfere. Somente ADMIN. expectedFrom evita sobrescrever mudança concorrente. */
export async function transferClient(actor: Actor, studentId: string, toTrainerId: string, expectedFrom: string | null): Promise<CareResult> {
  if (actor.role !== "ADMIN") return { ok: false, code: "FORBIDDEN", error: "Somente o administrador pode transferir clientes." };
  return db.$transaction(async (tx): Promise<CareResult> => {
    await bumpRev(tx);
    const trainer = await activeTrainer(tx, toTrainerId);
    if (!trainer) return { ok: false, code: "INVALID", error: "Personal inválido ou inativo." };
    const res = expectedFrom === toTrainerId ? { count: 0 } : await tx.student.updateMany({ where: { id: studentId, confirmationStatus: "CONFIRMED", trainerId: expectedFrom }, data: { trainerId: toTrainerId } });
    const s = await tx.student.findUnique({ where: { id: studentId }, include: { user: true, trainer: { select: { name: true } } } });
    if (!s) return { ok: false, code: "NOT_FOUND", error: "Cliente não encontrado." };
    if (res.count === 0) {
      if (s.confirmationStatus !== "CONFIRMED") return { ok: false, code: "INCOMPLETE", error: "Confirme o cliente antes de transferir." };
      if (s.trainerId === toTrainerId) return { ok: true, already: true, trainerName: trainer.name };
      return { ok: false, code: "TAKEN", trainerName: s.trainer?.name, error: "O responsável mudou enquanto você editava. Revise e tente novamente." };
    }
    const from = expectedFrom ? await tx.user.findUnique({ where: { id: expectedFrom }, select: { name: true } }) : null;
    const type = expectedFrom ? "TRANSFER" : "ASSIGN";
    const verb = expectedFrom ? "transferido" : "atribuído";
    await tx.trainerAssignment.create({ data: { studentId, type, fromTrainerId: expectedFrom, toTrainerId, byUserId: actor.id } });
    await tx.notification.create({ data: { audience: "USER", userId: s.userId, type: "CLIENT", title: `${trainer.name} é o seu personal responsável.`, link: "/aluno" } });
    await tx.notification.create({ data: { audience: "USER", userId: toTrainerId, type: "CLIENT", title: `${s.user.name} foi ${verb} a você.`, link: `/admin/alunos/${studentId}` } });
    if (expectedFrom) await tx.notification.create({ data: { audience: "USER", userId: expectedFrom, type: "CLIENT", title: `${s.user.name} foi transferido para ${trainer.name}.`, link: "/admin/novos-clientes" } });
    await tx.notification.create({ data: { audience: "STAFF", type: "CLIENT", title: `${s.user.name} foi ${verb} para ${trainer.name}.`, link: "/admin/novos-clientes" } });
    await tx.activityLog.create({ data: { actorId: actor.id, action: `client.${type.toLowerCase()}`, entityType: "student", entityId: studentId, studentId, description: `${s.user.name} ${verb}${from ? ` de ${from.name}` : ""} para ${trainer.name} por ${actor.name}.` } });
    return { ok: true, trainerName: trainer.name };
  });
}

export type ClientRow = {
  id: string;
  name: string;
  avatar: string | null;
  createdAt: string;
  plan: string | null;
  phone: string;
  phoneMasked: boolean;
  forms: Record<FormKey, FormStatus>;
  onboarding: FormStatus;
  progress: number;
  pending: boolean;
  trainerId: string | null;
  trainerName: string | null;
  confirmedById: string | null;
  confirmedAt: string | null;
  canManage: boolean;
};

export const avatarUrl = (u: { id: string; avatarPath: string | null }) => (u.avatarPath ? `/api/avatar/${u.id}?v=${encodeURIComponent(u.avatarPath.slice(-12))}` : null);

/** Central compartilhada: só os dados necessários à triagem (sem CPF, endereço ou respostas). */
export async function listClients(viewer: Viewer): Promise<ClientRow[]> {
  if (viewer.role !== "ADMIN" && viewer.role !== "TRAINER") return [];
  const rows = await db.student.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { id: true, name: true, phone: true, avatarPath: true } },
      trainer: { select: { name: true } },
      forms: { select: { formKey: true, status: true, answers: true } },
      subscriptions: { where: { status: "ACTIVE" }, take: 1, select: { plan: { select: { name: true } } } },
    },
  });
  return rows
    .map((s) => {
      const pending = s.confirmationStatus === "PENDING";
      const canManage = staffCanManage(viewer, s);
      const showPhone = pending || canManage;
      const formPlan = parseAnswers(s.forms.find((f) => f.formKey === "PERSONAL")?.answers).plan;
      return {
        id: s.id,
        name: s.user.name,
        avatar: avatarUrl(s.user),
        createdAt: s.createdAt.toISOString(),
        plan: s.subscriptions[0]?.plan?.name ?? (typeof formPlan === "string" ? formPlan : null),
        phone: showPhone ? (s.user.phone ?? "") : maskPhone(s.user.phone),
        phoneMasked: !showPhone,
        forms: { PERSONAL: formStatus(s.forms, "PERSONAL"), EQUIPMENT: formStatus(s.forms, "EQUIPMENT") },
        onboarding: s.onboardingStatus as FormStatus,
        progress: s.onboardingProgress,
        pending,
        trainerId: s.trainerId,
        trainerName: s.trainer?.name ?? null,
        confirmedById: s.confirmedById,
        confirmedAt: s.confirmedAt?.toISOString() ?? null,
        canManage,
      };
    })
    .sort((a, b) => Number(b.pending) - Number(a.pending));
}

export const listTrainers = () => db.user.findMany({ where: { role: "TRAINER", active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });

/** Valores iniciais do formulário: o cadastro atual prevalece sobre o rascunho nos campos sincronizados. */
export async function formDraft(studentId: string, formKey: FormKey) {
  const s = await db.student.findUniqueOrThrow({ where: { id: studentId }, include: { user: true, forms: { where: { formKey } } } });
  const record = s.forms[0] ?? null;
  const answers = parseAnswers(record?.answers);
  if (formKey === "PERSONAL") {
    const done = record?.status === "COMPLETED";
    const account: Record<string, string | null> = { fullName: s.user.name, phone: s.user.phone, birthDate: s.birthDate ? ymd(s.birthDate) : null, goal: record ? s.goal : null };
    // Rascunho prevalece enquanto não concluído; depois disso vale o cadastro atual.
    for (const [k, v] of Object.entries(account)) if (v && (done || !answers[k])) answers[k] = v;
    if (s.user.cpf) answers.cpf = s.user.cpf;
  }
  return { answers, record, cpfLocked: !!s.user.cpf };
}
