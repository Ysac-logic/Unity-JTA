import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// Next.js injeta scripts inline para hidratação; sem nonces por requisição, 'unsafe-inline' é necessário em script-src.
// O restante da política é restritivo (sem frames externos além do YouTube, sem plugins, sem <base>/form externos).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' https:",
  "connect-src 'self'",
  "frame-src https://www.youtube-nocookie.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  poweredByHeader: false,
  // Fotos da landing mudam raramente: cache longo das versões otimizadas reduz CPU (re-otimização) e tráfego.
  images: { minimumCacheTTL: 60 * 60 * 24 * 30 },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Páginas autenticadas não devem ser guardadas em cache compartilhado (fotos têm Cache-Control próprio, private).
      { source: "/(admin|aluno)/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
};

export default nextConfig;
