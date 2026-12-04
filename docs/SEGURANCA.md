# Segurança e operação — LOW UNITY JTA

## Checklist antes de publicar
- `NODE_ENV=production`, `AUTH_SECRET` aleatório com 32+ caracteres (o app recusa iniciar sessões sem isso). Gere com `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- Banco de produção **sem** as contas de demonstração (`123456`). O seed agora só roda com `ALLOW_DESTRUCTIVE_SEED=1` e fora de produção; ele apaga todos os dados.
- Criar o primeiro admin com senha forte e remover/alterar qualquer conta de teste.
- HTTPS obrigatório no proxy (o cookie de sessão é `Secure` em produção e o HSTS é enviado).
- `STORAGE_DIR` em volume persistente e privado; `DATABASE_URL` apontando para volume persistente.
- Atrás de proxy: garantir que `x-forwarded-for` seja definido pelo proxy (o limitador de login usa esse IP).
- Rodar `npm test` e `npm audit --omit=dev` a cada deploy.

## Backup e restauração
- SQLite (`prisma/dev.db` ou o caminho de `DATABASE_URL`) e a pasta `STORAGE_DIR/photos`: copiar diariamente para armazenamento privado e criptografado, retenção sugerida de 30 dias (ajustar com o jurídico).
- Copiar o `.db` com o app parado ou usando `sqlite3 .backup`.
- Testar a restauração em ambiente separado ao menos uma vez por trimestre. Backups nunca em pasta pública.
- Fotos e dados de saúde nos backups seguem a mesma política de exclusão da Política de Privacidade.

## Resposta a incidentes
1. Conter: trocar `AUTH_SECRET` (invalida todas as sessões), desativar contas afetadas (`toggleUser`), bloquear o acesso externo se necessário.
2. Preservar: guardar logs do servidor e a tabela `ActivityLog` (ações `auth.*`, `photo.view`, `user.*`).
3. Avaliar: quais dados e titulares foram afetados (dados sensíveis: CPF, medidas, fotos).
4. Notificar: se houver risco ou dano relevante aos titulares, comunicar a ANPD e os titulares em prazo razoável (LGPD art. 48; a ANPD orienta cerca de 3 dias úteis). Decisão e texto devem passar pelo encarregado/jurídico.
5. Corrigir a causa, restaurar a partir de backup íntegro se preciso e registrar a lição aprendida.

## Direitos dos titulares (LGPD art. 18)
- Exclusão: admin em `/admin/usuarios` → excluir (apaga aluno e dados vinculados em cascata). Os arquivos de fotos em `STORAGE_DIR` também são removidos. Backups antigos continuam contendo os dados até expirarem pela retenção.
- Acesso/portabilidade: ainda não há exportação automática; atender manualmente a partir do banco.

## Limitações conhecidas
- Rate limit em memória (uma instância). Para várias instâncias, usar Redis.
- CSP usa `'unsafe-inline'` em scripts (necessário ao Next.js sem nonces).
- Next.js 15.x traz `postcss` aninhado com advisories; a correção exige Next 16 (mudança incompatível) e deve ser planejada e testada.
