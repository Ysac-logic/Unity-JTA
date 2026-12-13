# Auditoria de produção — LOW UNITY JTA

Data: 13/12/2026 · Escopo: código do repositório (working tree atual, incluindo a migração SQLite → PostgreSQL ainda não commitada) · Ambiente de teste: local (Windows 11, 8 núcleos, PostgreSQL 16 em Docker). **Nenhum teste foi feito em produção e nenhum deploy foi realizado.**

---

## 1. Resumo executivo

O sistema já tinha uma base de segurança acima da média: autorização checada no servidor em todas as server actions e rotas, sessões JWT revogáveis, bcrypt custo 12, proteção contra path traversal, re-encode de uploads e cabeçalhos de segurança. A auditoria encontrou **1 falha crítica, 5 altas e 10 médias**. Todas foram corrigidas e cobertas por testes.

- **Crítico:** o primeiro deploy em produção criava um administrador com credenciais públicas no código (`admin@gmail.com` / `admin1234`), e o guia de deploy instruía usá-las.
- **Disponibilidade:** com 600 alunos sintéticos, abrir `/aluno` levava **5,7 s para um único usuário** e o sistema **colapsava com 10 usuários simultâneos** (p95 de 17 s). Depois das correções: p95 de **0,56 s com 10 usuários** e **0 erros até 250 usuários** (ritmo agressivo de 1 a 3 s entre ações).
- **Financeiro:** pagamentos e cobranças no Asaas podiam ser duplicados com duplo clique ou requisições simultâneas, o que podia cobrar o aluno em dobro.
- **Custo:** com a mesma carga, a memória de pico caiu de 1,66 GB para 0,71 GB e as conexões com o banco de 20 para 10. A varredura financeira deixou de rodar a cada página.

**Classificação final: APTO COM RESSALVAS** (seção 19). Não restou nenhuma vulnerabilidade crítica ou alta aberta. As ressalvas são de configuração do Railway, de validação em homologação e de capacidade.

---

## 2. Tecnologias identificadas

| Camada | Tecnologia |
|---|---|
| Framework | Next.js 15.5.29 (App Router, RSC, Server Actions), React 19 |
| Linguagem | TypeScript 5.7 |
| Banco | PostgreSQL 16 via Prisma 6.19.3 (migrations em `prisma/migrations`) |
| Autenticação | JWT HS256 (`jose`) em cookie HttpOnly, `tokenVersion` para revogação, bcryptjs custo 12 |
| Estilo | Tailwind CSS v4, framer-motion (somente landing) |
| Imagens | sharp (fotos privadas reprocessadas para WebP), `next/image` na landing |
| Pagamentos | Asaas (API REST + webhook com token) |
| Deploy | Railway (`railway.json`: build, pre-deploy com migrate + seed, health check), volume para fotos |
| Testes | `node:test` + tsx (unidade/integração com schema PostgreSQL temporário) |

---

## 3. Metodologia

1. **Ponto de restauração** sem alterar o working tree: ref `refs/backup/pre-audit-2026-12-13` (snapshot de todos os arquivos, inclusive os não commitados) e cópia `prisma/dev.db.bak-pre-audit`.
2. **Revisão manual** de todas as server actions, rotas de API, middleware, bibliotecas de domínio, schema e configuração de deploy, com OWASP Top 10, OWASP API Top 10 e ASVS como referência.
3. **Linha de base:** testes, `tsc`, `npm audit`, build de produção e teste de carga com o código original.
4. **Banco descartável `luj_load`** com dados sintéticos: 600 alunos, 4 personais, 18.000 sessões de treino, 324.000 séries e 600 mensalidades. Nenhum dado pessoal real foi usado.
5. **Perfil de CPU** do servidor sob carga (inspector do V8) para achar os gargalos reais.
6. **Correções incrementais**, com testes, build e nova medição a cada etapa.

---

## 4. Vulnerabilidades e falhas encontradas (com classificação)

| ID | Gravidade | Problema | Status |
|---|---|---|---|
| C1 | **CRÍTICO** | `prisma/seed-prod.ts` criava em produção o admin `admin@gmail.com`/`admin1234` (públicos no código) quando `ADMIN_EMAIL`/`ADMIN_PASSWORD` não estavam definidos; o guia de deploy mandava usar essas credenciais. Resultado: tomada total do sistema. | Corrigido |
| A1 | ALTO | `syncFinanceAlerts()`/`syncInvoices()` varriam **todas** as assinaturas e faturas, com 1 a 4 consultas por registro, a cada abertura de `/aluno`, `/aluno/financeiro` (2×), `/admin`, `/admin/financeiro` e `/admin/notificacoes`. Custo O(N) por página, O(N²) no total: negação de serviço com o uso normal. | Corrigido |
| A2 | ALTO | `generateAsaasCharges` sem reserva atômica: duplo clique ou dois admins ao mesmo tempo criavam **cobranças duplicadas no Asaas**. | Corrigido |
| A3 | ALTO | Pagamento manual sem trava: duplo clique ou duas abas registravam o pagamento em dobro (relatórios inflados, ciclo inconsistente). | Corrigido |
| A4 | ALTO (advisory) | Dependências: `postcss` ≤ 8.5.22, aninhado no Next (4 GHSA, entre elas XSS e leitura de arquivo via sourcemap), e `deepmerge-ts` < 8, na CLI do Prisma. A exploração prática é baixa (só no build/CLI), mas o advisory é alto. | Corrigido |
| A5 | ALTO | bcrypt (custo 12, ~356 ms de CPU) rodava na **thread principal**: cada login ou cadastro congelava todas as requisições. Somado a M1, permitia DoS com tentativas de login vindas de "IPs" forjados. | Corrigido |
| M1 | MÉDIO | O IP do cliente era o **primeiro** item de `X-Forwarded-For`, que o próprio cliente controla. Bastava trocar o cabeçalho para burlar o limite por IP de login e cadastro. | Corrigido |
| M2 | MÉDIO | Corridas em chaves únicas viravam erro 500: notificação deduplicada (P2002 observado sob carga em `/aluno`), cadastro simultâneo com o mesmo e-mail/CPF (P2002), e timeout de transação interativa em `announceNewClient` (P2028 observado). | Corrigido |
| M3 | MÉDIO | `include: { sessions: { take: 1 } }` em `/admin` e `/admin/alunos`: o Prisma gera `OFFSET` sem `LIMIT` (confirmado no SQL) e carregava **todo o histórico de treinos** de todos os alunos para usar uma linha por aluno. | Corrigido |
| M4 | MÉDIO | Listas sem paginação: `/admin/alunos` com 2,4 MB de HTML (1,4 a 2,3 s), `/admin/financeiro` com 1,9 MB, e `/admin/usuarios` carregando todas as colunas, inclusive o hash de senha (não chegava a ser enviado ao cliente). | Corrigido |
| M5 | MÉDIO | Pool de conexões: o módulo `db.ts` era empacotado em 2 camadas do Next, o que gerava **2 PrismaClients e 20 conexões**. Também não havia `connection_limit`: no Railway, `os.cpus()` pode reportar os núcleos do host e esgotar o `max_connections`. O mesmo risco de estado duplicado valia para o rate limit. | Corrigido |
| M6 | MÉDIO | `Intl.DateTimeFormat`/`toLocaleString` recriados a cada chamada (`ymd()` roda milhares de vezes por página): **29% da CPU** no perfil sob carga. | Corrigido |
| M7 | MÉDIO | Índices ausentes em consultas frequentes e chaves estrangeiras: `Invoice.studentId`, `Invoice.gatewayChargeId` (o webhook fazia full scan), `Payment.invoiceId`, `SetLog.sessionId`, `Notification.userId`, `Note.studentId`, `ActivityLog.actorId`. | Corrigido |
| M8 | MÉDIO | SSE da central de clientes: cada aba aberta da equipe consultava o banco a cada 1,5 s (N abas, N consultas). Além disso, as conexões SSE seguravam o desligamento do processo por até 5 min. | Corrigido |
| M9 | MÉDIO | O health check do Railway usava `/login`, que não verifica o banco: uma instância sem banco seria considerada saudável. | Corrigido |
| M10 | MÉDIO | LGPD art. 18: não havia exportação de dados do titular (acesso e portabilidade). | Corrigido |
| B1 | BAIXO | O personal via, em "Atividades", eventos de conta de outras pessoas: logins, falhas de login e redefinição de senha de alunos de outros personais. | Corrigido |
| B2 | BAIXO | Validação de entrada: IDs de exercício não conferidos em `saveWorkout` (erro 500 de chave estrangeira), campos de texto sem limite e webhook do Asaas sem validação de valor e data (erro 500 e reenvio em loop). | Corrigido |
| B3 | BAIXO | Sem limite para registrar treino concluído: spam de sessões e notificações. | Corrigido (30/h) |
| B4 | BAIXO | `/api/photos/[id]` carregava o usuário completo, com o hash da senha (não era enviado ao cliente). | Corrigido |
| B5 | BAIXO | Sem log estruturado de erros: as investigações dependiam do texto livre do Next. | Corrigido |

**Verificado sem falhas encontradas:**
- SQL injection: só Prisma parametrizado; o único SQL bruto novo usa template parametrizado.
- XSS: React escapa a saída; não há `dangerouslySetInnerHTML` com dados de usuário; URLs de mídia restritas a http(s).
- CSRF: server actions conferem Origin/Host; os uploads também; o cookie é SameSite=Lax.
- SSRF: a URL do Asaas é fixa; o servidor não busca URLs informadas por usuários.
- Injeção de comandos: não há `exec` com entrada de usuário.
- Path traversal: `resolveSafe` e regex de `studentId`.
- Mass assignment: os campos são escolhidos explicitamente em todas as actions.
- IDOR/BOLA: toda leitura ou escrita filtra por `studentId` ou passa por `canAccessStudent`/`staffFor`.
- CORS: nenhum cabeçalho permissivo.
- Redirecionamentos: apenas para caminhos internos fixos.
- Credenciais: nenhum segredo encontrado no histórico do Git (busca por padrões de `AUTH_SECRET`, chave Asaas, URL do Postgres com senha e chaves privadas: 0 ocorrências). `.env` está no `.gitignore`.

---

## 5. Correções implementadas (o que mudou)

- **C1:** em produção (`NODE_ENV=production` ou variáveis do Railway), `seed-prod` exige `ADMIN_EMAIL` válido e `ADMIN_PASSWORD` com 12 a 72 caracteres, letras e números. Sem isso, o pré-deploy falha de propósito, e a versão anterior continua no ar. O padrão vale só localmente. O guia `docs/DEPLOY-RAILWAY.md` foi corrigido.
- **A1:** a varredura passou a rodar no máximo a cada 5 min por instância. Execuções simultâneas compartilham a mesma promessa. Cria faturas e alertas em lote, com `INSERT … ON CONFLICT DO NOTHING`, e lê só as faturas vencidas ou que vencem amanhã. Resultado: 3 consultas por varredura, contra até milhares antes.
- **A2:** cada fatura é reservada com um `UPDATE` condicional (`gatewayChargeId: null → PENDING:<uuid>`) antes de chamar o Asaas, e a reserva é desfeita se a chamada falhar.
- **A3:** todo pagamento, manual ou via webhook, só é gravado por quem consegue o `UPDATE … WHERE status='OPEN'`. A assinatura é relida dentro da transação. O duplicado recebe a mensagem "já foi quitada".
- **A4:** `overrides` no `package.json` fixam `postcss` 8.5.35 e `deepmerge-ts` 8.0.2. Resultado: `npm audit --omit=dev` com 0 vulnerabilidades; build e CLI do Prisma testados.
- **A5:** `src/lib/password.ts` roda o bcrypt em worker threads: mesmo algoritmo, mesmo custo, hashes compatíveis, nenhuma dependência nova, com fallback no próprio processo.
- **M1:** `src/lib/client-ip.ts` usa `X-Real-IP` ou o item da direita de `X-Forwarded-For`, conforme `TRUSTED_PROXY_HOPS`, e valida o formato.
- **M2:** notificações deduplicadas com `createMany({ skipDuplicates })`; `isUniqueViolation` nos cadastros (admin, equipe, aluno e público); `announceNewClient` em transação em lote.
- **M3:** `lastSessions()` busca o último treino de cada aluno com `DISTINCT ON` e o índice `(studentId, finishedAt)`, em uma única consulta.
- **M4:** paginação de 50 itens (componente `Pager` no estilo dos botões existentes, funciona sem JavaScript) em `/admin/alunos`, `/admin/financeiro` (os indicadores continuam com o total) e `/admin/usuarios`, que agora usa `select` sem o hash.
- **M5:** um único PrismaClient em `globalThis`, com `connection_limit` (padrão 10, `DB_POOL_SIZE`) e `pool_timeout`. O rate limit e os throttles também ficam em `globalThis`.
- **M6:** formatadores de data e moeda criados uma única vez (`dates.ts`, `labels.ts`, `history.tsx`); a saída é idêntica (verificado).
- **M7:** migração `20261213000000_audit_indexes`, só com `CREATE INDEX`. `prisma migrate diff` contra o schema: vazio.
- **M8:** `src/lib/rev-watcher.ts` faz uma única leitura por instância, só enquanto há alguém conectado, e as conexões são fechadas no SIGTERM. A revalidação da conta acontece a cada 20 s por conexão.
- **M9:** `GET /api/health` faz `SELECT 1` com timeout de 3 s e responde 503 se o banco estiver indisponível, sem vazar detalhes. O `railway.json` usa esse endpoint, com `overlapSeconds`/`drainingSeconds`.
- **M10:** `GET /api/usuarios/[id]/exportar`, só para ADMIN, gera um JSON sem hash e registra `lgpd.export`. O link "Exportar dados (LGPD)" está na ficha do usuário.
- **B1–B5:** `activityScope()` no histórico; limites e validações de entrada; rate limit de sessão; `select` mínimo nas fotos; `src/instrumentation.ts` (`onRequestError`) grava uma linha JSON por erro, sem query string, corpo ou cookies.

A identidade visual foi preservada. A única mudança visível é a barra "Anterior / Próxima" nas três listas paginadas, mais o link de exportação na ficha do usuário.

---

## 6. Arquivos modificados

**Alterados**
- `.gitignore`, `next.config.ts`, `package.json`, `package-lock.json`, `railway.json`
- `prisma/schema.prisma` (apenas índices), `prisma/seed-prod.ts`
- `docs/SEGURANCA.md`, `docs/DEPLOY-RAILWAY.md`
- `src/app/actions/`: `auth.ts`, `exercises.ts`, `finance.ts`, `integrations.ts`, `sessions.ts`, `students.ts`, `team.ts`, `users.ts`, `workouts.ts`
- `src/app/admin/`: `page.tsx`, `alunos/page.tsx`, `atividades/page.tsx`, `financeiro/page.tsx`, `usuarios/page.tsx`, `usuarios/[id]/page.tsx`
- `src/app/api/`: `clientes/stream/route.ts`, `photos/[id]/route.ts`, `webhooks/asaas/route.ts`
- `src/components/`: `history.tsx`, `ui.tsx`
- `src/lib/`: `access.ts`, `auth.ts`, `clients.ts`, `dates.ts`, `db.ts`, `finance.ts`, `labels.ts`, `notify.ts`, `rate-limit.ts`, `request.ts`, `stats.ts`

**Novos**
- `prisma/migrations/20261213000000_audit_indexes/migration.sql`
- `src/app/api/health/route.ts`, `src/app/api/usuarios/[id]/exportar/route.ts`, `src/instrumentation.ts`
- `src/lib/`: `client-ip.ts`, `db-errors.ts`, `password.ts`, `rev-watcher.ts`
- `tests/production.test.ts`, `tests/e2e/http-security.mjs`, `tests/load/seed-load.mjs`, `tests/load/run-load.mjs`
- `AUDITORIA_PRODUCAO.md`

**Não alterados pela auditoria:** alterações feitas em paralelo durante a sessão foram preservadas e não foram tocadas. São elas: traduções de exercícios, `equipment-art.tsx`, `form-editor.tsx`, `onboarding.ts`, `seed.ts`, `exercisedb.ts`, `translate-names.mjs`, `exercise-renames.json` e a criação de `docs/DEPLOY-RAILWAY.md`. Os testes e o build finais as incluem.

---

## 7. Melhorias de performance — antes × depois

### 7.1 Por rota (requisição isolada, banco com 600 alunos)

| Rota | Papel | Antes | Depois | HTML antes → depois |
|---|---|---|---|---|
| `/aluno` | aluno | 5.706 ms | **99 ms** | 59 → 58 KB |
| `/aluno/financeiro` | aluno | 6.605 ms | **43 ms** | 33 → 32 KB |
| `/aluno/treinos/[id]` | aluno | ~116–195 ms¹ | **54 ms** | 63 → 62 KB |
| `/admin/alunos` | admin | 1.444–2.304 ms¹ | **88 ms** | 2.465 → **232 KB** |
| `/admin/alunos` | personal | 590–916 ms¹ | **124 ms** | 1.006 → 233 KB |
| `/admin/financeiro` | admin | 1.012–1.294 ms¹ | **221 ms** | 1.915 → **303 KB** |
| `/admin` | admin | 547–574 ms¹ | 329 ms | 81 → 80 KB |
| `/admin` | personal | 200–209 ms¹ | 281 ms² | 72 KB |

¹ Medido depois da correção A1. Antes dela, todas as rotas que chamavam a varredura passavam de 5 s.
² Variação de medição: os indicadores do painel dependem do estado das notificações e faturas, que mudou entre as rodadas.

### 7.2 Perfil de CPU sob carga (50 usuários)
- Antes: `ymd()` respondia por 29,1% da CPU; o código da aplicação somava 33%.
- Depois: o código da aplicação soma ~4%. O restante é a renderização do React/Next, um custo inerente ao SSR.

---

## 8. Consumo de CPU e memória (mesma carga, ritmo de 1 a 3 s entre ações)

| Usuários | CPU média (% de 1 núcleo)³ antes → depois | Memória de pico antes → depois | Conexões no banco antes → depois |
|---|---|---|---|
| 10 | 152% → **51%** | 954 MB → **326 MB** | 15 → 10 |
| 50 | 176% → 215%⁴ | 931 MB → **432 MB** | 13 → 10 |
| 100 | 200% → 275%⁴ | 1.605 MB → **597 MB** | 16 → 10 |
| 250 | 171% → 281%⁴ | 1.658 MB → **706 MB** | 20 → 10 |

³ Inclui as threads do engine do Prisma e os workers do bcrypt. Por isso passa de 100%.
⁴ Depois das correções o servidor atende 8 a 10 vezes mais requisições por segundo, então usa mais CPU no total. Antes, ficava parado esperando o banco e acumulando timeouts.

---

## 9. Resultados dos testes de carga

Ferramenta própria (`tests/load/run-load.mjs`, Node 22+ sem dependências), porque k6 e Artillery não estavam instalados. O servidor é o build de produção (`next start`). A mistura de operações reproduz o uso real:

| Operação | Peso |
|---|---|
| Home do aluno | 28% |
| Abrir treino | 15% |
| Login real com bcrypt | 12% |
| Registrar treino concluído (server action) | 10% |
| Painel do personal | 8% |
| Financeiro do aluno | 8% |
| Lista de alunos | 5% |
| Cadastro real | 4% |
| Notificações da equipe | 4% |
| Financeiro do admin | 3% |
| Health check | 3% |

Cada nível rodou 20 s. "Erros" incluem timeouts de 30 s (599) e conexões recusadas (598).

### 9.1 Antes (código original), ritmo agressivo de 1 a 3 s

| Usuários | Req. | req/s | Erros | Média | p50 | p95 | p99 |
|---|---|---|---|---|---|---|---|
| 10 | 22 | 0,8 | 0%⁵ | 8.282 ms | 8.833 | 17.376 | 18.140 |
| 50 | 83 | 1,8 | 72,3% | — | — | (timeouts) | — |
| 100 | 136 | 2,7 | 71,3% | 3.994 | — | 23.126 | 24.949 |
| 250 | 258 | 5,3 | 76,7% | 8.744 | — | 28.340 | 29.096 |

⁵ Os erros de "registrar treino" na linha de base podem incluir falsos positivos de um verificador que foi corrigido depois. Os timeouts (599) e os erros 500 de P2002/P2028 vistos no log do servidor são reais.

### 9.2 Depois (build final), ritmo agressivo de 1 a 3 s

| Usuários | Req. | req/s | Erros | Média | p50 | p95 | p99 |
|---|---|---|---|---|---|---|---|
| 10 | 87 | 3,8 | **0%** | 150 ms | 82 | **560** | 690 |
| 50 | 353 | 15,4 | **0%** | 628 | 267 | 1.994 | 2.735 |
| 100 | 526 | 21,1 | **0%** | 1.683 | 1.767 | 3.119 | 4.142 |
| 250 | 721 | 23,2 | **0%** | 6.461 | 6.686 | 8.252 | 14.620 |
| 500 | 949 | 23,9 | 1,2% | 13.416 | 12.656 | 25.903 | 29.181 |
| 1.000 | 3.801 | — | 78,4% | — | — | — | — |

Com 1.000 usuários, 2.885 conexões foram recusadas (`ECONNREFUSED`): a fila de conexões do sistema operacional estourou com o servidor saturado. Esse nível só foi executado porque a máquina de teste suportou gerar a carga; o resultado mostra que está acima da capacidade.

### 9.3 Depois, ritmo realista de 5 a 15 s entre ações (45 s por nível)

| Usuários | req/s | Erros | p50 | p95 | p99 |
|---|---|---|---|---|---|
| 100 | 7,9 | **0%** | 74 ms | **912 ms** | 1.774 |
| 250 | 16,4 | **0%** | 592 | 8.057 | 8.970 |
| 500 | 20,0 | 3,6% | 11.799 | 15.869 | 18.439 |

### 9.4 Capacidade efetivamente testada

| Medida | Resultado |
|---|---|
| Vazão máxima por instância | ~21 a 24 req/s, limitada pela renderização SSR na thread principal do Node; o banco não é o gargalo |
| Com boa experiência (p95 < 1 s, 0 erros) | **100 usuários simultâneos em ritmo realista** e **10 em ritmo agressivo** |
| Sem erros, com lentidão (p95 de 2 a 8 s) | 50 a 250 usuários |
| Acima disso | 500 usuários degradam (p95 de 16 a 26 s, 1 a 4% de erros); 1.000 excede a capacidade |

**Limitações dos testes:**
- Local, em Windows. O gerador de carga dividia a mesma máquina com o servidor.
- Banco em Docker local, sem latência de rede. No Railway os números podem variar para mais ou para menos, conforme as vCPUs contratadas.
- O login usou um IP sintético por requisição, para medir capacidade e não o rate limit.

---

## 10. Testes automatizados

| Suíte | Resultado |
|---|---|
| `npm test` (unidade e integração em PostgreSQL com schema temporário) | **25/25** aprovados (17 já existentes e 8 novos) |
| `tests/e2e/http-security.mjs` (HTTP contra o build de produção) | **9/9** aprovados |
| `npx tsc --noEmit` | sem erros |
| `npm run build` | OK, sem avisos; JS compartilhado de 103 kB (inalterado) |
| `npm audit --omit=dev` | **0 vulnerabilidades** (antes: 4 altas e 1 moderada) |

**Novos testes de regressão em `tests/production.test.ts`:**
- IP do cliente com `X-Forwarded-For` forjado.
- Escopo de auditoria do personal.
- 6 pagamentos simultâneos resultam em 1 pagamento e 1 avanço de ciclo; webhook repetido é ignorado.
- 10 notificações deduplicadas simultâneas sem erro.
- Varredura financeira simultânea e idempotente, sem custo dentro do intervalo.
- Último treino por aluno via `DISTINCT ON`.
- Cadastros simultâneos com o mesmo e-mail: o banco recusa o segundo (P2002 tratado).
- `seed-prod` recusa admin sem credenciais e com senha fraca em produção.

**Testes E2E de segurança via HTTP (`tests/e2e/http-security.mjs`):**
- Rotas privadas sem sessão redirecionam ou respondem 401.
- JWT com outra chave, versão revogada e `alg=none` são recusados.
- Aluno não acessa `/admin`, a exportação nem o SSE; o banco prevalece sobre o papel declarado no token.
- Personal não exporta dados e não vê treinos de aluno de outro personal (conferido no HTML).
- IDOR: um aluno não abre nem registra treino de outro.
- CSRF: server action e upload com Origin externa são recusados.
- Cabeçalhos de segurança e `no-store` nas áreas privadas.
- Health check.
- Login responde com a mesma mensagem para e-mail inexistente e para senha errada.

**Não executados:**
- Testes E2E de navegador (Playwright/Cypress): não estão instalados e adicioná-los traria dependências pesadas.
- Teste da integração real com o Asaas: exigiria chamadas externas.

---

## 11. Possíveis reduções de custo no Railway

| Medida | Efeito |
|---|---|
| Varredura financeira | Deixou de consultar milhares de linhas a cada página: muito menos CPU no app e no Postgres |
| Memória de pico com a mesma carga | −57% (1,66 GB → 0,71 GB); o Railway cobra por GB-minuto |
| Conexões com o banco | 20 → 10; o pool é configurável |
| Polling do SSE | De N × 0,67 consultas/s para 0,67/s por instância, só com alguém conectado |
| Paginação | Páginas da equipe até 10× menores: menos CPU e tráfego |
| Imagens da landing | Cache de 30 dias das versões otimizadas: menos re-otimização com sharp |

**Recomendações:**
- Instância com 1 vCPU e 1 GB de RAM, mais `NODE_OPTIONS=--max-old-space-size=768`.
- 1 réplica: a vazão é limitada a uma thread de JS por processo.
- Sem serviços extras (Redis etc.) enquanto houver uma única réplica.

---

## 12. LGPD e privacidade

| Ponto | Situação |
|---|---|
| Dados sensíveis (medidas, fotos e respostas de saúde do onboarding) | Acesso restrito ao próprio aluno, ao personal responsável e ao ADMIN; fotos fora de `/public`, entregues só após checagem de permissão, com `Cache-Control: private` |
| Exclusão | O ADMIN exclui o aluno em cascata, com os arquivos de fotos e avatar |
| Exportação (portabilidade) | **Implementada** (M10) |
| Logs | Sem senhas, tokens ou CPF: `IntegrationLog` mascara campos sensíveis; o novo log de erros não grava query string nem corpo |
| CPF | Mascarado nas listas da equipe; armazenado em texto, com índice único |
| Minimização | A central de novos clientes mostra só o necessário para a triagem (sem CPF, endereço ou respostas); o telefone é mascarado para quem não é responsável |

**Dependem de decisão administrativa ou jurídica:**
1. Prazos de retenção. `IntegrationLog` é limpo em 90 dias; `ActivityLog`, `Notification` e dados de ex-alunos não têm prazo.
2. Base legal e consentimento específico para dados de saúde (art. 11).
3. Encarregado (DPO) e canal do titular.
4. Transferência internacional (art. 33), conforme a região escolhida no Railway.
5. Retenção dos backups.
6. Criptografia em campo do CPF: impediria a busca por unicidade, e o provedor já cifra o disco.

---

## 13. Monitoramento e confiabilidade

**Implementado:**
- `/api/health` com verificação do banco.
- Desligamento gracioso: o Next finaliza as requisições em andamento e as conexões SSE são fechadas no SIGTERM.
- Log JSON de erros por rota, com o `digest` que o usuário vê.
- `ActivityLog` para ações administrativas, inclusive `lgpd.export`.
- Idempotência em pagamentos, cobranças e notificações.
- Fallback do pool de bcrypt.

**Não implementado (custo ou serviço externo):**
- Monitoramento de erros externo (ex.: Sentry).
- Uptime externo.
- APM e métricas.

Para monitorar o health check é suficiente um serviço gratuito de ping apontando para `/api/health`.

---

## 14. Riscos residuais

| Risco | Gravidade | Observação |
|---|---|---|
| CSP com `'unsafe-inline'` em scripts | BAIXO | Nonces exigiriam renderização dinâmica de todas as páginas (mais CPU) |
| Rate limit em memória e volume de fotos | MÉDIO (escala) | Exigem **1 réplica**. Escalar horizontalmente exige storage de objetos (S3/R2) e Redis, com custo extra |
| Enumeração de contas no cadastro ("já existe conta") | BAIXO | Contida por 5 tentativas/h por IP; decisão de UX |
| Bloqueio por conta (5 falhas em 15 min) | BAIXO | Um terceiro pode bloquear temporariamente o login de alguém; é um trade-off conhecido |
| Logout apaga só o cookie; o JWT vale até 7 dias se for roubado | BAIXO | Mitigado por HttpOnly, Secure e SameSite; a revogação acontece na troca de senha ou desativação |
| Personal pode editar preços de planos (`savePlan`) | INFORMATIVO | Decisão de negócio |
| Sem recuperação de senha por e-mail | INFORMATIVO | A equipe redefine; não há serviço de e-mail |
| Webhook do Asaas quita a fatura mesmo com valor diferente | INFORMATIVO | Decisão de negócio |
| Autosave do onboarding serializa em uma linha (`clients.rev`) | BAIXO | Trava intencional de consistência; aceitável na escala atual |
| Capacidade de ~20 a 24 req/s por instância | MÉDIO | Ver seção 9.4 |
| Next 15 e Prisma 6 | INFORMATIVO | Os advisories foram resolvidos por `overrides`; planejar upgrade para Next 16 e Prisma 7 |

---

## 15. Problemas que ainda precisam de intervenção manual

1. **Configurar no Railway** `ADMIN_EMAIL` e `ADMIN_PASSWORD`, obrigatórios no primeiro deploy. Se algum ambiente já foi iniciado com `admin@gmail.com`/`admin1234`, **trocar essa senha imediatamente**.
2. **Confirmar o proxy do Railway em homologação.** Depois de um login, conferir em `ActivityLog` e no rate limit que o IP registrado é o real. Se o Railway não definir `X-Real-IP`, ajustar `TRUSTED_PROXY_HOPS`.
3. Ativar os **backups do PostgreSQL** no Railway e definir a cópia do volume `/data/storage`. Testar uma restauração.
4. Aplicar a migração de índices no banco local de desenvolvimento, se quiser: `npm run db:migrate`. O deploy aplica sozinho.
5. Configurar um monitor externo de uptime em `/api/health`. Opcionalmente, Sentry.
6. Decisões jurídicas da seção 12.
7. Fazer o commit das alterações. Nada foi commitado nem publicado.

---

## 16. Variáveis de ambiente (sem valores)

| Variável | Obrigatória | Uso |
|---|---|---|
| `DATABASE_URL` | sim | PostgreSQL (`${{Postgres.DATABASE_URL}}`) |
| `AUTH_SECRET` | sim | ≥ 32 caracteres aleatórios; o app recusa valores fracos em produção |
| `STORAGE_DIR` | sim | Pasta no volume, ex.: `/data/storage` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | no 1º deploy | Primeiro administrador (12+ caracteres, letras e números) |
| `ASAAS_API_KEY`, `ASAAS_ENV`, `ASAAS_WEBHOOK_TOKEN` | se usar o Asaas | Token do webhook com ≥ 32 caracteres |
| `DB_POOL_SIZE` | não (padrão 10) | Conexões do Prisma |
| `TRUSTED_PROXY_HOPS` | não (padrão 1) | Proxies confiáveis à frente do app |
| `PASSWORD_WORKERS` | não (padrão 2) | Threads de bcrypt |
| `NODE_OPTIONS` | não | Ex.: `--max-old-space-size=768` |

`NODE_ENV=production` é definido pelo `next start`.

---

## 17. Instruções de deploy no Railway

O passo a passo completo está em `docs/DEPLOY-RAILWAY.md`. Resumo:

1. Configurar as variáveis da seção 16 no serviço do app.
2. Volume montado em `/data`. Manter **1 réplica**.
3. Fazer o commit das alterações (inclui `prisma/migrations` e `railway.json`) e enviar a branch para o Railway.
4. O Railway executa:
   - Build: `npm ci` e `npm run build`.
   - Pré-deploy: `prisma migrate deploy` (cria só os índices novos) e `seed:prod`.
   - Start: `npm start`.
   - Health check: `/api/health`.
5. Depois do deploy:
   - Entrar com o admin.
   - Conferir `/api/health`.
   - Fazer login como aluno de teste em homologação e confirmar o IP registrado em "Atividades".
6. Repetir os testes E2E e de carga em **homologação** (nunca em produção sem autorização):
   - `AUTH_SECRET=… BASE=… ALLOW_REMOTE=1 node tests/load/run-load.mjs 10,50,100 20`
   - O banco precisa ser descartável e populado por `tests/load/seed-load.mjs`, que só aceita bancos cujo nome termina em `_load`.

---

## 18. Plano de rollback

1. **Código:**
   - Railway → Deployments → **Redeploy** da versão anterior.
   - Localmente: `git diff refs/backup/pre-audit-2026-12-13` mostra tudo o que mudou; `git checkout refs/backup/pre-audit-2026-12-13 -- <arquivo>` restaura arquivos individuais. O snapshot inclui os arquivos que não estavam commitados.
2. **Banco:** a migração só cria índices. Para reverter, sem perda de dados:
   ```sql
   DROP INDEX "Invoice_studentId_dueDate_idx", "Invoice_gatewayChargeId_idx", "Payment_invoiceId_idx",
     "Note_studentId_createdAt_idx", "SetLog_sessionId_idx", "Notification_userId_readAt_idx", "ActivityLog_actorId_createdAt_idx";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261213000000_audit_indexes';
   ```
3. **Dados:** nenhuma alteração destrutiva foi feita em nenhum banco. Os testes usaram schemas temporários e o banco `luj_load` (sintético, local). Existe uma cópia do SQLite legado em `prisma/dev.db.bak-pre-audit`.
4. **Dependências:** remover os dois `overrides` do `package.json` e rodar `npm install`.

---

## 19. Avaliação (0–100) e classificação

| Dimensão | Nota | Evidências |
|---|---|---|
| **Segurança** | **84** | C1 e todas as altas e médias foram corrigidas e testadas. Autorização no servidor em 100% das actions e rotas revisadas; JWT revogável; bcrypt 12 fora da thread principal; CSRF, IDOR e escalonamento de papel verificados via HTTP; 0 vulnerabilidades em dependências; nenhum segredo no histórico. Desconto: CSP com `unsafe-inline`, rate limit em memória, enumeração no cadastro e JWT de 7 dias sem logout no servidor. |
| **Performance** | **74** | `/aluno` de 5,7 s para 0,1 s; listas da equipe de ~2 s para 0,1–0,2 s; p95 de 0,56 s com 10 usuários agressivos e 0,91 s com 100 realistas. Desconto: teto de ~20–24 req/s por instância (SSR). |
| **Escalabilidade** | **58** | 0 erros até 250 usuários simultâneos, mas a latência degrada acima de ~100 (realista) ou ~50 (agressivo). Fica restrito a 1 réplica (volume e estado em memória); 1.000 usuários excede a capacidade. |
| **Qualidade do código** | **80** | TypeScript estrito sem erros; validação e whitelist de entrada; regras de acesso centralizadas e testadas; 34 testes automatizados. Desconto: algumas páginas grandes, um SQL bruto (parametrizado) e ausência de lint configurado. |
| **Banco de dados** | **82** | Migrações versionadas e não destrutivas; índices nas consultas quentes; unicidade e transações em operações críticas; reservas atômicas contra duplicidade; pool explícito. Desconto: sem políticas de retenção e backups não verificados (dependem do Railway). |
| **Confiabilidade** | **72** | Health check com banco, desligamento gracioso, idempotência, log estruturado de erros e 0 erros 500 sob carga até 250 usuários. Desconto: sem monitoramento externo, alertas ou teste de restauração de backup. |
| **Preparação para produção** | **76** | `railway.json` completo, seed seguro, guia de deploy e rollback, variáveis documentadas. Desconto: nenhuma validação ainda em homologação no Railway (IP do proxy, vCPUs reais). |

### Classificação: **APTO COM RESSALVAS**

Não restou nenhuma vulnerabilidade crítica ou alta aberta. O sistema não é classificado como "apto dentro dos limites testados" porque os testes foram locais, com o gerador de carga na mesma máquina, e não em um ambiente equivalente ao Railway. Ressalvas obrigatórias antes de abrir para usuários reais:

1. Definir `ADMIN_EMAIL`/`ADMIN_PASSWORD` e `AUTH_SECRET` fortes. Se a senha padrão já foi usada em algum ambiente, trocá-la.
2. Validar em homologação no Railway: health check, migração, IP do proxy e uma rodada curta de carga.
3. Ativar e testar os backups do Postgres e do volume de fotos.
4. Operar com 1 réplica, sabendo que a capacidade medida é de **~100 usuários simultâneos com boa experiência** (ritmo realista). Para mais que isso, planejar storage de objetos, Redis e múltiplas réplicas.
