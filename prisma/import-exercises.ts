// Importa exercícios de JSON (ExerciseDB ou lista simples) ou CSV sem apagar nem sobrescrever registros.
// Uso: npm run exercises:import -- [arquivo.json|arquivo.csv] [--simular] [--relatorio=caminho.json] [--estrito]
//   sem arquivo: usa o catálogo prisma/data/exercisedb.json
//   CSV: cabeçalho com externalId,name,muscleGroup,targetMuscle,equipment,gifUrl,imageUrl,videoUrl,description,instructions
//   --estrito: não grava nada se houver qualquer erro de validação
import { PrismaClient } from "@prisma/client";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importExercises, parseFile } from "../src/lib/exercise-import";

const args = process.argv.slice(2);
const file = path.resolve(args.find((a) => !a.startsWith("--")) ?? fileURLToPath(new URL("./data/exercisedb.json", import.meta.url)));
const dryRun = args.includes("--simular");
const strict = args.includes("--estrito");
const reportPath = args.find((a) => a.startsWith("--relatorio="))?.slice("--relatorio=".length);

async function main() {
  if (!existsSync(file)) throw new Error(`Arquivo não encontrado: ${file}`);
  const format = file.toLowerCase().endsWith(".csv") ? "csv" : "json";
  const namesFile = new URL("./data/exercise-names-pt.json", import.meta.url);
  const namesPt = existsSync(namesFile) ? (JSON.parse(readFileSync(namesFile, "utf8")) as Record<string, string>) : {};
  const raws = parseFile(readFileSync(file, "utf8"), format, namesPt);

  const db = new PrismaClient();
  try {
    let report = await importExercises(db, raws, { dryRun: true });
    if (strict && report.erros > 0) {
      console.error(`Modo estrito: ${report.erros} registro(s) com erro; nada foi gravado.`);
    } else if (!dryRun) {
      report = await importExercises(db, raws);
    }
    for (const x of report.itens.filter((i) => i.status === "ERRO")) console.log(`  ERRO linha ${x.linha} (${x.ref}): ${x.motivo}`);
    console.log(`${dryRun ? "SIMULAÇÃO — " : ""}Arquivo: ${path.basename(file)} | total ${report.total} | importados ${report.importados} | ignorados ${report.ignorados} | erros ${report.erros}`);
    if (reportPath) {
      writeFileSync(reportPath, JSON.stringify({ arquivo: path.basename(file), data: new Date().toISOString(), simulacao: dryRun, ...report }, null, 2));
      console.log(`Relatório completo: ${path.resolve(reportPath)}`);
    }
    if (strict && report.erros > 0) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(`ERRO: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
