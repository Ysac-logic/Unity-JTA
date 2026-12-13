// Transfere todos os dados de um banco SQLite (versão anterior do app) para o PostgreSQL de DATABASE_URL.
// Uso: npm run db:from-sqlite -- <arquivo.db>              (simulação: só valida e mostra o que faria)
//      npm run db:from-sqlite -- <arquivo.db> --executar   (copia de fato)
// Segurança: lê o SQLite somente leitura, faz backup antes, grava tudo em uma única transação
// e recusa destino com dados reais. IDs, hashes de senha e datas são preservados.
import { PrismaClient, Prisma } from "@prisma/client";
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

type Model = Prisma.DMMF.Model;
type Row = Record<string, unknown>;

const args = process.argv.slice(2);
const source = args.find((a) => !a.startsWith("--"));
const execute = args.includes("--executar");
const CHUNK = 500;
// Tabelas que o seed de produção pode preencher antes da transferência (admin padrão, catálogo e controle).
const BOOTSTRAP = new Set(["User", "Exercise", "Setting"]);

const fail = (msg: string): never => {
  console.error(`ERRO: ${msg}`);
  process.exit(1);
};

const models = Prisma.dmmf.datamodel.models as readonly Model[];
const delegate = (tx: Prisma.TransactionClient | PrismaClient, m: Model) =>
  (tx as unknown as Record<string, { createMany: (a: { data: Row[] }) => Promise<{ count: number }>; findMany: (a: object) => Promise<Row[]>; count: () => Promise<number>; deleteMany: (a?: object) => Promise<unknown> }>)[m.name[0].toLowerCase() + m.name.slice(1)];
const scalars = (m: Model) => m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum");
const pk = (m: Model) => m.fields.filter((f) => f.isId).map((f) => f.name);

/** Ordem de inserção respeitando as chaves estrangeiras. */
function insertOrder(): Model[] {
  const deps = new Map(models.map((m) => [m.name, new Set(m.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length && f.type !== m.name).map((f) => f.type))]));
  const out: Model[] = [];
  const done = new Set<string>();
  while (out.length < models.length) {
    const next = models.filter((m) => !done.has(m.name) && [...deps.get(m.name)!].every((d) => done.has(d)));
    if (!next.length) fail("Dependência circular entre tabelas.");
    for (const m of next) { out.push(m); done.add(m.name); }
  }
  return out;
}

/** Converte os tipos que o Prisma grava de forma própria no SQLite (datas em ms, booleanos 0/1). */
function convert(m: Model, raw: Row): Row {
  const row: Row = {};
  for (const f of scalars(m)) {
    const v = raw[f.name];
    if (v === null || v === undefined) { row[f.name] = null; continue; }
    switch (f.type) {
      case "DateTime": {
        const d = typeof v === "number" || typeof v === "bigint" ? new Date(Number(v)) : new Date(/^\d+$/.test(String(v)) ? Number(v) : String(v));
        if (Number.isNaN(d.getTime())) fail(`${m.name}.${f.name}: data inválida (${String(v)}).`);
        row[f.name] = d;
        break;
      }
      case "Boolean": row[f.name] = v === 1 || v === BigInt(1) || v === true || v === "1" || v === "true"; break;
      case "Int": row[f.name] = Number(v); break;
      case "Float": row[f.name] = Number(v); break;
      default: row[f.name] = String(v);
    }
  }
  return row;
}

/** Impressão digital da tabela: todas as colunas de todas as linhas, em ordem de chave primária. */
function digest(m: Model, rows: Row[]) {
  const keys = pk(m);
  const norm = (r: Row) => scalars(m).map((f) => { const v = r[f.name]; return v instanceof Date ? v.toISOString() : v ?? null; });
  const sorted = [...rows].sort((a, b) => keys.map((k) => String(a[k])).join("|").localeCompare(keys.map((k) => String(b[k])).join("|")));
  const h = createHash("sha256");
  for (const r of sorted) h.update(JSON.stringify(norm(r)) + "\n");
  return h.digest("hex");
}

async function main() {
  if (!source) fail("Informe o arquivo SQLite. Ex.: npm run db:from-sqlite -- /data/app.db");
  const file = path.resolve(source!);
  if (!existsSync(file)) fail(`Arquivo não encontrado: ${file}`);
  if (!/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? "")) fail("DATABASE_URL precisa apontar para o PostgreSQL de destino.");

  const order = insertOrder();
  const sqlite = new DatabaseSync(file, { readOnly: true });
  const tables = new Set((sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name));

  // 1. Leitura e validação da origem
  const data = new Map<string, Row[]>();
  for (const m of order) {
    if (!tables.has(m.name)) { data.set(m.name, []); console.log(`  ${m.name}: tabela ausente na origem (0 registros)`); continue; }
    const cols = new Set((sqlite.prepare(`PRAGMA table_info("${m.name}")`).all() as { name: string }[]).map((c) => c.name));
    const missing = scalars(m).filter((f) => !cols.has(f.name) && f.isRequired && !f.hasDefaultValue && !f.isUpdatedAt);
    if (missing.length) fail(`${m.name}: colunas obrigatórias ausentes na origem (${missing.map((f) => f.name).join(", ")}).`);
    const rows = (sqlite.prepare(`SELECT * FROM "${m.name}"`).all() as Row[]).map((r) => {
      const c = convert(m, r);
      // Colunas novas que não existiam na versão antiga recebem o padrão do schema.
      for (const f of scalars(m)) if (!cols.has(f.name)) delete c[f.name];
      return c;
    });
    data.set(m.name, rows);
  }
  sqlite.close();
  const total = [...data.values()].reduce((n, r) => n + r.length, 0);
  console.log(`Origem: ${file}`);
  for (const m of order) console.log(`  ${m.name.padEnd(18)} ${data.get(m.name)!.length}`);
  console.log(`  ${"TOTAL".padEnd(18)} ${total}`);

  // 2. Checagem do destino
  const db = new PrismaClient();
  try {
    const counts = new Map<string, number>();
    for (const m of order) counts.set(m.name, await delegate(db, m).count());
    const occupied = order.filter((m) => counts.get(m.name)! > 0);
    const realData = occupied.filter((m) => !BOOTSTRAP.has(m.name));
    const users = counts.get("User")! > 0 ? await db.user.findMany({ select: { role: true } }) : [];
    const customExercises = await db.exercise.count({ where: { externalId: null } });
    if (realData.length || users.length > 1 || users.some((u) => u.role !== "ADMIN") || customExercises > 0) {
      fail(`O destino já possui dados (${occupied.map((m) => `${m.name}: ${counts.get(m.name)}`).join(", ")}). Nada foi alterado.`);
    }
    if (occupied.length) console.log(`Destino com dados iniciais do seed (${occupied.map((m) => `${m.name}: ${counts.get(m.name)}`).join(", ")}); serão substituídos pelos dados da origem.`);
    else console.log("Destino vazio.");

    if (!execute) {
      console.log("\nSIMULAÇÃO concluída: nada foi gravado. Rode novamente com --executar para transferir.");
      return;
    }

    // 3. Backup da origem
    const dir = path.join(path.dirname(file), "backups");
    mkdirSync(dir, { recursive: true });
    const backup = path.join(dir, `${path.basename(file, ".db")}-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
    copyFileSync(file, backup);
    console.log(`Backup da origem: ${backup}`);

    // 4. Cópia em transação única: em caso de erro nada fica gravado.
    await db.$transaction(async (tx) => {
      for (const m of [...order].reverse()) if (BOOTSTRAP.has(m.name) && counts.get(m.name)! > 0) await delegate(tx, m).deleteMany();
      for (const m of order) {
        const rows = data.get(m.name)!;
        for (let i = 0; i < rows.length; i += CHUNK) await delegate(tx, m).createMany({ data: rows.slice(i, i + CHUNK) });
      }
    }, { timeout: 30 * 60_000, maxWait: 60_000 });

    // 5. Validação: quantidade e conteúdo de cada tabela
    let ok = true;
    console.log("\nValidação:");
    for (const m of order) {
      const src = data.get(m.name)!;
      const dst = await delegate(db, m).findMany({ select: Object.fromEntries(scalars(m).map((f) => [f.name, true])) });
      const sameCount = src.length === dst.length;
      // Colunas inexistentes na origem recebem padrões no destino: compara só as que vieram da origem.
      const present = (r: Row) => Object.fromEntries(Object.keys(src[0] ?? {}).map((k) => [k, r[k]]));
      const sameData = !src.length || digest(m, src) === digest(m, dst.map(present));
      if (!sameCount || !sameData) ok = false;
      console.log(`  ${m.name.padEnd(18)} origem ${String(src.length).padStart(5)}  destino ${String(dst.length).padStart(5)}  ${sameCount && sameData ? "OK" : "DIVERGENTE"}`);
    }
    if (!ok) fail("Divergência encontrada. Restaure seguindo o plano de rollback em docs/DEPLOY-RAILWAY.md.");
    console.log("\nTransferência concluída e validada.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
