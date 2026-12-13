# Implantação no Railway (PostgreSQL)

## Arquitetura
- **App** (este repositório): `railway.json` define build, pré-deploy e start.
- **PostgreSQL** (serviço do Railway): todos os dados.
- **Volume** montado em `/data` no app: somente arquivos (fotos de evolução e avatares) em `STORAGE_DIR=/data/storage`.
- Uma única réplica (limite de tentativas de login fica em memória).

## O que acontece a cada deploy
1. Build: `npm ci` (gera o Prisma Client no `postinstall`) e `npm run build`.
2. Pré-deploy: `npm run db:migrate && npm run seed:prod`.
   - `prisma migrate deploy` só aplica migrations novas; nunca apaga tabelas nem dados.
   - `seed:prod` só cria o que falta: primeiro admin (se não houver nenhum ADMIN, a partir de `ADMIN_EMAIL`/`ADMIN_PASSWORD`), catálogo de exercícios (se vazio) e a linha de controle do tempo real. Em produção, sem essas variáveis (ou com senha fraca) o pré-deploy falha de propósito: não existe senha padrão em produção.
   - Se o pré-deploy falhar, a versão anterior continua no ar.
3. Start: `npm start`.

Nunca use em produção: `prisma migrate reset`, `prisma db push --force-reset`, `prisma db push --accept-data-loss`, `npm run db:seed` (seed de demonstração, bloqueado em produção).

## Primeira configuração
1. No projeto do Railway: **+ New → Database → PostgreSQL**.
2. No serviço do app, em **Variables**:
   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   STORAGE_DIR=/data/storage
   AUTH_SECRET=<48+ caracteres aleatórios>
   ```
   Gerar o segredo: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
   Obrigatório no primeiro deploy (enquanto não houver ADMIN): `ADMIN_EMAIL` e `ADMIN_PASSWORD` (12 a 72 caracteres, letras e números). Depois do primeiro acesso, pode removê-las.
   Opcional: `DB_POOL_SIZE` (padrão 10 conexões), `TRUSTED_PROXY_HOPS` (padrão 1), `PASSWORD_WORKERS` (padrão 2), `NODE_OPTIONS=--max-old-space-size=768` (limita o heap; pico medido no teste de carga: ~880 MB de RSS com 500+ usuários).
   Opcional (Asaas): `ASAAS_API_KEY`, `ASAAS_ENV=production`, `ASAAS_WEBHOOK_TOKEN` (32+ caracteres).
3. Volume montado em `/data` no app (já existe se o app rodava com SQLite; **não apague**).
4. Em **Settings**, apague comandos de build/start personalizados antigos: o `railway.json` passa a valer.
5. Deploy. Entre com o `ADMIN_EMAIL`/`ADMIN_PASSWORD` definidos. Health check: `GET /api/health` (confere o banco).

## Migrar dados do SQLite antigo (se o app já tinha dados reais)
O banco antigo fica no volume (`/data/app.db`). Após o primeiro deploy com PostgreSQL:
```
railway ssh
npm run db:from-sqlite -- /data/app.db              # simulação: lê, valida e mostra contagens
npm run db:from-sqlite -- /data/app.db --executar   # copia de fato
```
O script:
- faz backup do `.db` em `/data/backups/` antes de copiar;
- recusa destino com dados reais (aceita apenas o admin inicial e o catálogo criados pelo seed, que são substituídos);
- copia tudo em uma única transação, preservando IDs, hashes de senha e datas;
- valida quantidade e conteúdo (hash de todas as colunas) de cada tabela. Qualquer divergência encerra com erro.

Depois da migração, o admin inicial não é recriado se a origem já tiver um ADMIN.

## Carga de exercícios
```
npm run exercises:import                                   # catálogo padrão (prisma/data/exercisedb.json)
npm run exercises:import -- arquivo.csv --simular           # valida sem gravar
npm run exercises:import -- arquivo.csv --relatorio=rel.json
npm run exercises:import -- arquivo.json --estrito          # não grava nada se houver erro
```
- Formatos: JSON do ExerciseDB, JSON com lista simples ou CSV (`,` ou `;`) com cabeçalho
  `externalId,name,muscleGroup,targetMuscle,equipment,gifUrl,imageUrl,videoUrl,description,instructions`.
- Obrigatórios: `name` e `muscleGroup` (Peito, Costas, Ombros, Bíceps, Tríceps, Antebraço, Trapézio, Abdômen, Pernas, Glúteos, Panturrilha, Cardio, Mobilidade, Pescoço). URLs só `https`.
- Com `externalId`: ignorado se já existir (nunca sobrescreve). Sem `externalId`: ignorado se já houver exercício personalizado com o mesmo nome.
- Relatório: importados, ignorados (com motivo) e erros (com linha).

## Backup
- PostgreSQL: ative backups no serviço do Railway e, antes de mudanças grandes, faça um dump:
  `pg_dump "$DATABASE_PUBLIC_URL" -Fc -f unity-AAAAMMDD.dump`
- Arquivos: copie `/data/storage` periodicamente.

## Rollback
1. **Deploy com problema e dados íntegros:** em **Deployments**, use **Redeploy** na versão anterior que funcionava com PostgreSQL.
2. **Voltar para a versão SQLite:** o arquivo `/data/app.db` não é alterado pela migração (o script só lê). Faça redeploy do commit anterior à migração (`bde0cc3`) e restaure no app `DATABASE_URL=file:/data/app.db`. Dados criados depois da migração ficam somente no PostgreSQL.
3. **Restaurar o PostgreSQL:** pelo backup do Railway ou `pg_restore --clean --no-owner -d "$DATABASE_PUBLIC_URL" unity-AAAAMMDD.dump` (somente com o app parado e após conferir o dump).
4. **Transferência falhou no meio:** nada é gravado (transação única). Corrija a causa e rode de novo.

## Desenvolvimento local
PostgreSQL em Docker:
```
docker run -d --name luj-pg -e POSTGRES_PASSWORD=<senha> -e POSTGRES_DB=luj -p 55432:5432 postgres:16-alpine
```
`.env`: `DATABASE_URL="postgresql://postgres:<senha>@localhost:55432/luj"`, depois `npm run setup`.
Testes: `TEST_DATABASE_URL=postgresql://.../luj_test npm test` (cria e apaga um schema temporário).
Nova alteração de schema: `npm run db:migrate:dev -- --name descricao` e commite a pasta `prisma/migrations`.
