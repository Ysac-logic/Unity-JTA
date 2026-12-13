// Log estruturado (JSON em uma linha) de erros não tratados em páginas, rotas e server actions.
// Não registra corpo, query string nem cookies (podem conter dados pessoais); só o necessário para investigar.
export async function register() {}

export async function onRequestError(
  err: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  const e = err as { name?: string; message?: string; digest?: string; code?: string };
  console.error(
    JSON.stringify({
      level: "error",
      at: new Date().toISOString(),
      name: e?.name,
      code: e?.code,
      digest: e?.digest,
      message: String(e?.message ?? "").split("\n").find((l) => l.trim())?.slice(0, 200),
      method: request.method,
      path: request.path.split("?")[0],
      route: context.routePath,
      type: context.routeType,
    }),
  );
}
