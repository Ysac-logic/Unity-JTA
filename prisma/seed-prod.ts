// Carga inicial idempotente: roda a cada deploy e só cria o que falta. Nunca apaga nem altera registros existentes.
// - Admin inicial: criado somente se não houver nenhum ADMIN. Em produção exige ADMIN_EMAIL/ADMIN_PASSWORD
//   (o padrão abaixo vale só para ambiente local).
// - Catálogo de exercícios: importado somente se ainda não houver exercícios externos.
// - Nomes populares: renomeia só exercícios do catálogo que ainda têm o nome automático antigo (edições da equipe ficam).
// - Linha de controle da sincronização em tempo real.
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { readFileSync } from "node:fs";
import { importExercises, parseFile } from "../src/lib/exercise-import";

const DEFAULT_ADMIN = { email: "admin@gmail.com", password: "admin1234" };
const db = new PrismaClient();

async function main() {
  await db.setting.upsert({ where: { key: "clients.rev" }, update: {}, create: { key: "clients.rev", value: "0" } });

  if ((await db.user.count({ where: { role: "ADMIN" } })) === 0) {
    // Em produção nunca usa credenciais padrão (públicas no código-fonte): exige ADMIN_EMAIL e ADMIN_PASSWORD fortes.
    // Railway injeta RAILWAY_ENVIRONMENT_NAME mesmo quando NODE_ENV não está definido no pre-deploy.
    if (process.env.NODE_ENV === "production" || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT) {
      const pwd = process.env.ADMIN_PASSWORD ?? "";
      if (!process.env.ADMIN_EMAIL?.trim() || !/^\S+@\S+\.\S+$/.test(process.env.ADMIN_EMAIL.trim())) throw new Error("Nenhum ADMIN no banco: defina ADMIN_EMAIL (e-mail válido) para criar o primeiro administrador.");
      if (pwd.length < 12 || !/[A-Za-z]/.test(pwd) || !/\d/.test(pwd) || new TextEncoder().encode(pwd).length > 72) throw new Error("Nenhum ADMIN no banco: defina ADMIN_PASSWORD com 12 a 72 caracteres, letras e números.");
    }
    const email = (process.env.ADMIN_EMAIL?.trim() || DEFAULT_ADMIN.email).toLowerCase();
    const password = process.env.ADMIN_PASSWORD || DEFAULT_ADMIN.password;
    const taken = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (taken) console.log(`Seed: e-mail ${email} já pertence a outro usuário; admin padrão não criado.`);
    else {
      await db.user.create({ data: { name: "Administrador", email, role: "ADMIN", passwordHash: await bcrypt.hash(password, 12) } });
      console.log(`Seed: admin padrão criado (${email}). Troque a senha no primeiro acesso.`);
    }
  }

  if ((await db.exercise.count({ where: { externalId: { not: null } } })) === 0) {
    const read = (f: string) => readFileSync(new URL(`./data/${f}`, import.meta.url), "utf8");
    const report = await importExercises(db, parseFile(read("exercisedb.json"), "json", JSON.parse(read("exercise-names-pt.json"))));
    console.log(`Seed: catálogo de exercícios — importados ${report.importados}, ignorados ${report.ignorados}, erros ${report.erros}.`);
  }

  const renames = JSON.parse(readFileSync(new URL("./data/exercise-renames.json", import.meta.url), "utf8")) as Record<string, [string, string]>;
  let renamed = 0;
  for (const [externalId, [from, to]] of Object.entries(renames)) {
    renamed += (await db.exercise.updateMany({ where: { externalId, name: from }, data: { name: to } })).count;
  }
  if (renamed) console.log(`Seed: ${renamed} nome(s) de exercício atualizados para o nome popular.`);
  console.log("Seed: concluído.");
}

main()
  .catch((e) => {
    console.error(`Seed: ERRO ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
