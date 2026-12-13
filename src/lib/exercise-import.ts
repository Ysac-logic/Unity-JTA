// Importação idempotente de exercícios (JSON do ExerciseDB, JSON simples ou CSV).
// Regras: valida tudo antes de gravar; externalId evita duplicar exercícios externos;
// registros existentes (externos ou criados pela equipe) nunca são sobrescritos.
import type { PrismaClient } from "@prisma/client";
import { CATEGORIES, PT_NAMES, toExerciseRow, type ExerciseDbItem } from "./exercisedb";

export const EXERCISE_FIELDS = ["externalId", "name", "muscleGroup", "targetMuscle", "equipment", "gifUrl", "imageUrl", "videoUrl", "description", "instructions"] as const;
type Field = (typeof EXERCISE_FIELDS)[number];
export type ExerciseRow = { name: string; muscleGroup: string } & Partial<Record<Exclude<Field, "name" | "muscleGroup">, string | null>>;
export type ReportItem = { linha: number; ref: string; status: "IMPORTADO" | "IGNORADO" | "ERRO"; motivo?: string };
export type ImportReport = { total: number; importados: number; ignorados: number; erros: number; itens: ReportItem[] };

const LIMITS: Record<Field, number> = { externalId: 64, name: 120, muscleGroup: 40, targetMuscle: 80, equipment: 80, gifUrl: 500, imageUrl: 500, videoUrl: 500, description: 500, instructions: 5000 };
const URLS: Field[] = ["gifUrl", "imageUrl", "videoUrl"];
const CATEGORY = new Map(CATEGORIES.map((c) => [norm(c), c]));

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

/** CSV com cabeçalho; separador "," ou ";" (Excel em português), aspas duplas e quebras de linha em campos. */
export function parseCsv(text: string): Record<string, string>[] {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [header = [], ...body] = rows.filter((r) => r.some((c) => c.trim() !== ""));
  const keys = header.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

const isExerciseDb = (x: unknown): x is ExerciseDbItem =>
  !!x && typeof x === "object" && typeof (x as ExerciseDbItem).exerciseId === "string" && Array.isArray((x as ExerciseDbItem).bodyParts);

/** Converte o conteúdo do arquivo em registros brutos (ainda não validados). */
export function parseFile(content: string, format: "json" | "csv", namesPt: Record<string, string> = {}): Record<string, unknown>[] {
  if (format === "csv") return parseCsv(content);
  const data: unknown = JSON.parse(content.replace(/^﻿/, ""));
  if (!Array.isArray(data)) throw new Error("O JSON deve ser uma lista de exercícios.");
  return data.map((x) => {
    if (!isExerciseDb(x)) return x as Record<string, unknown>;
    const r = toExerciseRow(x);
    return { ...r, name: PT_NAMES[x.exerciseId] ?? namesPt[x.exerciseId] ?? r.name };
  });
}

export function validateRow(raw: Record<string, unknown>): { row?: ExerciseRow; error?: string } {
  if (!raw || typeof raw !== "object") return { error: "Registro inválido." };
  const v: Partial<Record<Field, string | null>> = {};
  for (const f of EXERCISE_FIELDS) {
    const x = raw[f];
    if (x !== undefined && x !== null && typeof x !== "string" && typeof x !== "number") return { error: `Campo ${f} com tipo inválido.` };
    const s = x === undefined || x === null ? "" : String(x).trim();
    if (s.length > LIMITS[f]) return { error: `Campo ${f} excede ${LIMITS[f]} caracteres.` };
    v[f] = s || null;
  }
  if (!v.name || v.name.length < 2) return { error: "Nome obrigatório (mínimo 2 caracteres)." };
  const group = v.muscleGroup ? CATEGORY.get(norm(v.muscleGroup)) : undefined;
  if (!group) return { error: `Grupo muscular inválido (${v.muscleGroup ?? "vazio"}). Use: ${CATEGORIES.join(", ")}.` };
  if (v.externalId && !/^[\w.-]+$/.test(v.externalId)) return { error: "externalId só aceita letras, números, ponto, hífen e sublinhado." };
  for (const f of URLS) {
    const u = v[f];
    if (!u) continue;
    try {
      if (new URL(u).protocol !== "https:") return { error: `Campo ${f} deve usar https.` };
    } catch {
      return { error: `Campo ${f} não é uma URL válida.` };
    }
  }
  return { row: { ...v, name: v.name, muscleGroup: group } };
}

/** Valida tudo, depois grava somente os novos. dryRun=true não grava nada. */
export async function importExercises(db: PrismaClient, raws: Record<string, unknown>[], { dryRun = false } = {}): Promise<ImportReport> {
  const itens: ReportItem[] = [];
  const valid: { linha: number; row: ExerciseRow }[] = [];
  const seenExt = new Set<string>();
  const seenName = new Set<string>();
  raws.forEach((raw, i) => {
    const linha = i + 1;
    const { row, error } = validateRow(raw);
    const ref = String((raw as Record<string, unknown>)?.externalId ?? (raw as Record<string, unknown>)?.name ?? `#${linha}`).slice(0, 80);
    if (!row) return void itens.push({ linha, ref, status: "ERRO", motivo: error });
    const dupKey = row.externalId ? `ext:${row.externalId}` : `nome:${norm(row.name)}`;
    if (row.externalId ? seenExt.has(row.externalId) : seenName.has(dupKey)) return void itens.push({ linha, ref, status: "IGNORADO", motivo: "Duplicado no próprio arquivo." });
    if (row.externalId) seenExt.add(row.externalId); else seenName.add(dupKey);
    valid.push({ linha, row });
  });

  const extIds = valid.flatMap((v) => (v.row.externalId ? [v.row.externalId] : []));
  const existingExt = new Set((await db.exercise.findMany({ where: { externalId: { in: extIds } }, select: { externalId: true } })).map((e) => e.externalId!));
  const existingNames = new Set((await db.exercise.findMany({ where: { externalId: null }, select: { name: true } })).map((e) => norm(e.name)));

  const toCreate: { linha: number; row: ExerciseRow }[] = [];
  for (const v of valid) {
    const ref = v.row.externalId ?? v.row.name;
    if (v.row.externalId && existingExt.has(v.row.externalId)) itens.push({ linha: v.linha, ref, status: "IGNORADO", motivo: "externalId já cadastrado (não sobrescrito)." });
    else if (!v.row.externalId && existingNames.has(norm(v.row.name))) itens.push({ linha: v.linha, ref, status: "IGNORADO", motivo: "Exercício personalizado com o mesmo nome já existe." });
    else toCreate.push(v);
  }

  if (!dryRun) {
    for (let i = 0; i < toCreate.length; i += 500) {
      // skipDuplicates protege contra importações simultâneas do mesmo externalId.
      await db.exercise.createMany({ data: toCreate.slice(i, i + 500).map((v) => v.row), skipDuplicates: true });
    }
  }
  for (const v of toCreate) itens.push({ linha: v.linha, ref: v.row.externalId ?? v.row.name, status: "IMPORTADO", ...(dryRun && { motivo: "Simulação: seria importado." }) });
  itens.sort((a, b) => a.linha - b.linha);
  const count = (s: ReportItem["status"]) => itens.filter((x) => x.status === s).length;
  return { total: raws.length, importados: count("IMPORTADO"), ignorados: count("IGNORADO"), erros: count("ERRO"), itens };
}
