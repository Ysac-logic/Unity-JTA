// Extração do IP do cliente atrás de proxy (puro, testável).
//
// O primeiro item de X-Forwarded-For é escrito pelo próprio cliente e pode ser forjado: usá-lo permitia
// burlar o limite de tentativas de login/cadastro trocando o cabeçalho a cada requisição.
// O proxy confiável (Railway) ACRESCENTA o IP real ao final da lista e define X-Real-IP; por isso usamos
// X-Real-IP e, na falta dele, o item da direita correspondente ao número de proxies confiáveis.
// TRUSTED_PROXY_HOPS (padrão 1) = quantos proxies confiáveis existem na frente do app.

type HeaderBag = { get(name: string): string | null };

const IP_RE = /^[0-9a-fA-F:.]{2,45}$/;

export function ipFromHeaders(h: HeaderBag, hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1)): string {
  const real = h.get("x-real-ip")?.trim();
  if (real && IP_RE.test(real)) return real;
  const chain = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const n = Number.isInteger(hops) && hops > 0 ? hops : 1;
  const ip = chain.length ? chain[Math.max(0, chain.length - n)] : "";
  return ip && IP_RE.test(ip) ? ip : "local";
}
