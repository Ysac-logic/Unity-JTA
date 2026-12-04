import { headers } from "next/headers";
import Link from "next/link";
import { Activity, AlertTriangle, CheckCircle2, Clock, Plug, Zap } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { asaasConfig } from "@/lib/asaas";
import { testAsaas, generateAsaasCharges } from "@/app/actions/integrations";
import { fDateTime } from "@/lib/dates";
import { Button, Card, Field, PageHeader, SectionTitle, Select, Stat, Tag, btn } from "@/components/ui";

export const metadata = { title: "Integrações" };

const PERIODS = { "24h": 1, "7d": 7, "30d": 30 } as const;

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ status?: string; dir?: string; periodo?: string; ok?: string; erro?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const periodo = (sp.periodo && sp.periodo in PERIODS ? sp.periodo : "7d") as keyof typeof PERIODS;
  const since = new Date(Date.now() - PERIODS[periodo] * 864e5);
  const day = new Date(Date.now() - 864e5);
  const cfg = asaasConfig();
  const host = (await headers()).get("host") ?? "seu-dominio";
  const proto = host.startsWith("localhost") ? "http" : "https";

  const [logs, total24, err24, agg, lastOk, lastErr, openNoCharge] = await Promise.all([
    db.integrationLog.findMany({
      where: { service: "ASAAS", createdAt: { gte: since }, ...(sp.status === "OK" || sp.status === "ERROR" ? { status: sp.status } : {}), ...(sp.dir === "IN" || sp.dir === "OUT" ? { direction: sp.dir } : {}) },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.integrationLog.count({ where: { service: "ASAAS", createdAt: { gte: day } } }),
    db.integrationLog.count({ where: { service: "ASAAS", createdAt: { gte: day }, status: "ERROR" } }),
    db.integrationLog.aggregate({ where: { service: "ASAAS", createdAt: { gte: day }, durationMs: { not: null } }, _avg: { durationMs: true } }),
    db.integrationLog.findFirst({ where: { service: "ASAAS", status: "OK" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.integrationLog.findFirst({ where: { service: "ASAAS", status: "ERROR" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, error: true } }),
    db.invoice.count({ where: { status: "OPEN", gatewayChargeId: null, subscription: { status: "ACTIVE" } } }),
  ]);

  const ready = cfg.hasKey && cfg.hasWebhookToken;
  const flash = sp.ok ?? sp.erro;

  return (
    <>
      <PageHeader eyebrow="Somente administrador" title="Integrações" description="Status, logs e acompanhamento das APIs externas. As chaves são configuradas apenas por variáveis de ambiente no servidor." />

      {flash && (
        <p role={sp.erro ? "alert" : "status"} className={`mb-4 rounded-lg border px-4 py-3 text-sm font-semibold ${sp.erro ? "border-brand-text/40 bg-brand-soft text-brand-text" : "border-ok/40 bg-ok-soft text-ok"}`}>
          {flash}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Chamadas (24h)" value={total24} icon={Activity} />
        <Stat label="Erros (24h)" value={err24} icon={AlertTriangle} tone={err24 ? "brand" : undefined} />
        <Stat label="Latência média" value={agg._avg.durationMs ? `${Math.round(agg._avg.durationMs)} ms` : "—"} icon={Zap} />
        <Stat label="Último sucesso" value={<span className="text-lg">{lastOk ? fDateTime(lastOk.createdAt) : "—"}</span>} icon={CheckCircle2} tone={lastOk ? "ok" : undefined} />
      </div>

      <section aria-labelledby="h-asaas" className="mt-8">
        <SectionTitle id="h-asaas" action={<Tag tone={ready ? "ok" : "warn"}>{ready ? "Configurado" : "Configuração pendente"}</Tag>}>Asaas · pagamentos</SectionTitle>
        <Card className="space-y-5 p-4 sm:p-5">
          <dl className="grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-subtle">ASAAS_API_KEY</dt>
              <dd className="mt-1 font-semibold">{cfg.hasKey ? <span className="tnum">{cfg.keyHint}</span> : <span className="text-warn">Não definida</span>}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-subtle">ASAAS_ENV</dt>
              <dd className="mt-1 font-semibold">{cfg.env === "production" ? "Produção" : "Sandbox (testes)"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-subtle">ASAAS_WEBHOOK_TOKEN</dt>
              <dd className="mt-1 font-semibold">{cfg.hasWebhookToken ? "Definido" : <span className="text-warn">Não definido (mín. 32 caracteres)</span>}</dd>
            </div>
          </dl>

          <div className="rounded-lg border border-line bg-surface-2 p-4 text-sm">
            <p className="font-semibold">Como configurar</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
              <li>No servidor (ou no arquivo <code className="text-fg">.env</code>), defina <code className="text-fg">ASAAS_API_KEY</code>, <code className="text-fg">ASAAS_ENV</code> (<code className="text-fg">sandbox</code> ou <code className="text-fg">production</code>) e <code className="text-fg">ASAAS_WEBHOOK_TOKEN</code>, e reinicie a aplicação.</li>
              <li>No painel do Asaas, em Integrações → Webhooks, cadastre a URL abaixo e use o mesmo token de autenticação.</li>
              <li>Marque os eventos de cobrança (<code className="text-fg">PAYMENT_RECEIVED</code>, <code className="text-fg">PAYMENT_CONFIRMED</code> etc.).</li>
            </ol>
            <p className="mt-3 break-all rounded border border-line bg-bg px-3 py-2 font-mono text-xs text-fg">{proto}://{host}/api/webhooks/asaas</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <form action={testAsaas}><Button type="submit" variant="secondary" disabled={!cfg.hasKey}><Plug aria-hidden className="size-4" /> Testar conexão</Button></form>
            <form action={generateAsaasCharges}><Button type="submit" disabled={!cfg.hasKey || openNoCharge === 0}>Gerar cobranças ({openNoCharge})</Button></form>
            <p className="text-xs text-subtle">Cobranças são geradas para mensalidades em aberto sem cobrança (até 50 por vez). O aluno precisa ter CPF cadastrado.</p>
          </div>

          {lastErr && (
            <p className="flex items-start gap-2 text-sm text-muted"><Clock aria-hidden className="mt-0.5 size-4 shrink-0" /> Último erro em {fDateTime(lastErr.createdAt)}: {lastErr.error ?? "sem detalhe"}</p>
          )}
        </Card>
      </section>

      <section aria-labelledby="h-logs" className="mt-8">
        <SectionTitle id="h-logs">Logs</SectionTitle>
        <form className="mb-4 grid gap-3 sm:grid-cols-4" aria-label="Filtros de logs">
          <Field label="Período">
            <Select name="periodo" defaultValue={periodo}>
              <option value="24h">Últimas 24 horas</option>
              <option value="7d">Últimos 7 dias</option>
              <option value="30d">Últimos 30 dias</option>
            </Select>
          </Field>
          <Field label="Status">
            <Select name="status" defaultValue={sp.status ?? ""}>
              <option value="">Todos</option>
              <option value="OK">Sucesso</option>
              <option value="ERROR">Erro</option>
            </Select>
          </Field>
          <Field label="Tipo">
            <Select name="dir" defaultValue={sp.dir ?? ""}>
              <option value="">Todos</option>
              <option value="OUT">Chamadas enviadas</option>
              <option value="IN">Webhooks recebidos</option>
            </Select>
          </Field>
          <div className="flex items-end gap-2">
            <button type="submit" className={btn("primary", "md", "flex-1")}>Filtrar</button>
            <Link href="/admin/integracoes" className={btn("ghost")}>Limpar</Link>
          </div>
        </form>

        <Card className="overflow-hidden">
          {logs.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">Nenhum registro no período.</p>
          ) : (
            <ul className="divide-y divide-line">
              {logs.map((l) => (
                <li key={l.id} className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[9rem_5rem_minmax(0,1fr)_auto] sm:items-start">
                  <span className="text-xs text-subtle tnum">{fDateTime(l.createdAt)}</span>
                  <span><Tag tone={l.status === "OK" ? "ok" : "brand"}>{l.status === "OK" ? "Sucesso" : "Erro"}</Tag></span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{l.direction === "IN" ? "↓ Webhook" : "↑ API"} · {l.event}</p>
                    {l.error && <p className="break-words text-sm text-brand-text">{l.error}</p>}
                    {l.summary && <p className="break-all font-mono text-xs text-subtle">{l.summary}</p>}
                  </div>
                  <span className="text-xs text-muted tnum sm:text-right">{l.httpStatus ? `HTTP ${l.httpStatus}` : ""}{l.durationMs != null ? ` · ${l.durationMs} ms` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <p className="mt-2 text-xs text-subtle">Exibindo até 200 registros. Dados sensíveis (chaves, CPF) nunca são gravados. Registros com mais de 90 dias são removidos automaticamente.</p>
      </section>
    </>
  );
}
