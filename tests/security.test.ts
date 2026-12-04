import { test } from "node:test";
import assert from "node:assert/strict";
import { SignJWT } from "jose";
import { passwordError, safeHttpUrl, oneOf, clampInt, clampNum } from "../src/lib/security";
import { hit, isBlocked, reset, clearAll } from "../src/lib/rate-limit";
import { signSession, verifySession } from "../src/lib/session-token";

const payload = { uid: "u1", role: "ADMIN" as const, name: "A", tv: 0 };

test("senha: mínimo 8, letras e números, máximo 72 bytes", () => {
  assert.ok(passwordError("123456"));
  assert.ok(passwordError("abcdefgh"));
  assert.ok(passwordError("12345678"));
  assert.ok(passwordError("a1".repeat(40)));
  assert.equal(passwordError("treino2026"), null);
});

test("URL: só http(s)", () => {
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("data:text/html,<script>1</script>"), null);
  assert.equal(safeHttpUrl("  JaVaScRiPt:alert(1)"), null);
  assert.equal(safeHttpUrl("//evil.com"), null);
  assert.equal(safeHttpUrl("https://youtu.be/abcdefghijk"), "https://youtu.be/abcdefghijk");
  assert.equal(safeHttpUrl(null), null);
});

test("whitelist e limites", () => {
  assert.equal(oneOf("HACK", ["PIX", "CARTAO"], "PIX"), "PIX");
  assert.equal(oneOf("CARTAO", ["PIX", "CARTAO"], "PIX"), "CARTAO");
  assert.equal(clampInt(1e9, 0, 50), 50);
  assert.equal(clampInt("abc", 1, 50), 1);
  assert.equal(clampNum(NaN, 0, 10), null);
  assert.equal(clampNum(Infinity, 0, 10), null);
  assert.equal(clampNum(99999, 0, 2000), 2000);
});

test("rate limit: bloqueia após o limite e libera após a janela", () => {
  clearAll();
  for (let i = 0; i < 5; i++) assert.ok(hit("k", 5, 1000, 0).ok);
  assert.equal(hit("k", 5, 1000, 10).ok, false);
  assert.ok(isBlocked("k", 5, 10));
  assert.ok(hit("k", 5, 1000, 2000).ok); // nova janela
  reset("k");
  assert.equal(isBlocked("k", 5), false);
});

test("sessão: token válido passa; adulterado, alg=none, sem tv e expirado são recusados", async () => {
  const t = await signSession(payload);
  assert.equal((await verifySession(t))?.uid, "u1");
  assert.equal(await verifySession(t.slice(0, -2) + "xx"), null);
  const none = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url") + "." + Buffer.from(JSON.stringify({ ...payload, exp: 9999999999 })).toString("base64url") + ".";
  assert.equal(await verifySession(none), null);
  const key = new TextEncoder().encode("dev-secret-low-unity-jta");
  const noTv = await new SignJWT({ uid: "u1", role: "ADMIN", name: "A" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(key);
  assert.equal(await verifySession(noTv), null);
  const expired = await new SignJWT(payload).setProtectedHeader({ alg: "HS256" }).setExpirationTime(Math.floor(Date.now() / 1000) - 60).sign(key);
  assert.equal(await verifySession(expired), null);
  const wrongKey = await new SignJWT(payload).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(new TextEncoder().encode("outra-chave-qualquer-1234567890abcdef"));
  assert.equal(await verifySession(wrongKey), null);
});

test("produção: recusa AUTH_SECRET ausente, fraco ou o padrão de desenvolvimento", async () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { n: env.NODE_ENV, s: env.AUTH_SECRET };
  try {
    env.NODE_ENV = "production";
    delete env.AUTH_SECRET;
    await assert.rejects(() => signSession(payload), /AUTH_SECRET/);
    env.AUTH_SECRET = "dev-secret-low-unity-jta";
    await assert.rejects(() => signSession(payload), /AUTH_SECRET/);
    env.AUTH_SECRET = "curta";
    await assert.rejects(() => signSession(payload), /AUTH_SECRET/);
    env.AUTH_SECRET = "x".repeat(40);
    assert.ok(await signSession(payload));
  } finally {
    env.NODE_ENV = saved.n;
    if (saved.s === undefined) delete env.AUTH_SECRET;
    else env.AUTH_SECRET = saved.s;
  }
});
