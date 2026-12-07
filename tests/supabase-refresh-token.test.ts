import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import * as nodeModule from "node:module";

import {
  hasRuntimeSupabaseConfig,
  hasSupabaseAuthCookie,
  isInvalidRefreshTokenError,
  isSupabaseAuthCookieName,
  isSupabasePkceCookieName,
} from "../src/lib/supabase/auth-cookies.ts";

type RegisterHooksFn = (hooks: {
  resolve?: (
    specifier: string,
    context: unknown,
    nextResolve: (specifier: string, context?: unknown) => unknown,
  ) => unknown;
}) => void;

const registerHooks = (
  nodeModule as unknown as { registerHooks?: RegisterHooksFn }
).registerHooks;

if (typeof registerHooks === "function") {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "next/server") {
        return nextResolve("next/server.js", context);
      }
      return nextResolve(specifier, context);
    },
  });
}

const { NextRequest } = await import("next/server.js");
const { updateSession } = await import("../src/lib/supabase/middleware.ts");

function encodeSessionCookieValue(session: Record<string, unknown>): string {
  return `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
}

function buildExpiredSession(refreshToken = "dead-refresh-token") {
  return {
    access_token: "expired.jwt.token",
    refresh_token: refreshToken,
    expires_at: Math.floor(Date.now() / 1000) - 3600,
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: "11111111-1111-1111-1111-111111111111",
      aud: "authenticated",
      role: "authenticated",
      email: "merchant@example.com",
    },
  };
}

function buildJwt(sub: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url");
  return `${header}.${payload}.mock-signature`;
}

async function startMockAuthServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void,
) {
  let requestCount = 0;
  const server = createServer(async (req, res) => {
    requestCount += 1;
    let body = "";
    for await (const chunk of req) {
      body += String(chunk);
    }
    handler(req, res, body);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    getRequestCount: () => requestCount,
    resetRequestCount: () => {
      requestCount = 0;
    },
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function withSupabaseEnv(baseUrl: string) {
  const envMap = process.env as Record<string, string | undefined>;
  const prevUrl = envMap["NEXT_PUBLIC_SUPABASE_URL"];
  const prevPub = envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
  const prevAnon = envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"];

  envMap["NEXT_PUBLIC_SUPABASE_URL"] = baseUrl;
  envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] = "test-public-key";
  envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"] = "test-public-key";

  return () => {
    if (prevUrl === undefined) delete envMap["NEXT_PUBLIC_SUPABASE_URL"];
    else envMap["NEXT_PUBLIC_SUPABASE_URL"] = prevUrl;

    if (prevPub === undefined) delete envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
    else envMap["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] = prevPub;

    if (prevAnon === undefined) delete envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"];
    else envMap["NEXT_PUBLIC_SUPABASE_ANON_KEY"] = prevAnon;
  };
}

test("auth cookie helpers identify session cookies, exclude PKCE verifiers, and classify refresh token errors", () => {
  assert.equal(isSupabaseAuthCookieName("sb-127-auth-token"), true);
  assert.equal(isSupabaseAuthCookieName("sb-projectref-auth-token.0"), true);
  assert.equal(isSupabaseAuthCookieName("sb-projectref-auth-token.12"), true);
  assert.equal(isSupabaseAuthCookieName("sb-projectref-auth-token-user"), true);

  assert.equal(isSupabaseAuthCookieName("sb-127-auth-token-code-verifier"), false);
  assert.equal(isSupabaseAuthCookieName("sb-127-auth-token-flow-abc12345-code-verifier"), false);
  assert.equal(isSupabaseAuthCookieName("sb-127-auth-token-flows-code-verifier"), false);
  assert.equal(isSupabaseAuthCookieName("session_id"), false);

  assert.equal(isSupabasePkceCookieName("sb-127-auth-token-code-verifier"), true);
  assert.equal(isSupabasePkceCookieName("sb-127-auth-token-flow-abc12345-code-verifier"), true);
  assert.equal(isSupabasePkceCookieName("sb-127-auth-token-flows-code-verifier"), true);
  assert.equal(isSupabasePkceCookieName("sb-127-auth-token-code-verifier.0"), true);
  assert.equal(isSupabasePkceCookieName("sb-127-auth-token"), false);
  assert.equal(isSupabasePkceCookieName("theme"), false);

  assert.equal(
    hasSupabaseAuthCookie([
      { name: "sb-127-auth-token-code-verifier", value: "verifier" },
      { name: "other", value: "123" },
    ]),
    false,
  );
  assert.equal(
    hasSupabaseAuthCookie([{ name: "sb-127-auth-token", value: "" }]),
    false,
  );
  assert.equal(
    hasSupabaseAuthCookie([{ name: "sb-127-auth-token.0", value: "chunk0" }]),
    true,
  );

  assert.equal(
    isInvalidRefreshTokenError({
      status: 400,
      code: "refresh_token_not_found",
      message: "Invalid Refresh Token: Refresh Token Not Found",
    }),
    true,
  );
  assert.equal(
    isInvalidRefreshTokenError({ code: "refresh_token_already_used" }),
    true,
  );
  assert.equal(
    isInvalidRefreshTokenError({ code: "invalid_refresh_token" }),
    true,
  );
  assert.equal(
    isInvalidRefreshTokenError(new Error("Invalid Refresh Token: Refresh Token Not Found")),
    true,
  );
  assert.equal(
    isInvalidRefreshTokenError({ status: 503, code: "service_unavailable" }),
    false,
  );
  assert.equal(isInvalidRefreshTokenError(null), false);

  assert.equal(
    hasRuntimeSupabaseConfig("https://example.supabase.co", "sb_publishable_real"),
    true,
  );
  assert.equal(
    hasRuntimeSupabaseConfig("https://your-project.supabase.co", "real-key"),
    false,
  );
  assert.equal(hasRuntimeSupabaseConfig("", "real-key"), false);
});

test("updateSession handles expired/dead refresh tokens, unauthenticated skips, and valid token refreshes", async (t) => {
  let mode: "refresh_not_found" | "refresh_valid" = "refresh_not_found";
  const userId = "11111111-1111-1111-1111-111111111111";
  const freshJwt = buildJwt(userId);

  const mockServer = await startMockAuthServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname === "/auth/v1/token") {
      if (mode === "refresh_not_found") {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            code: 400,
            error_code: "refresh_token_not_found",
            msg: "Invalid Refresh Token: Refresh Token Not Found",
          }),
        );
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          access_token: freshJwt,
          refresh_token: "rotated-refresh-token",
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user: {
            id: userId,
            aud: "authenticated",
            role: "authenticated",
            email: "merchant@example.com",
          },
        }),
      );
      return;
    }

    if (url.pathname === "/auth/v1/user") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: userId,
          aud: "authenticated",
          role: "authenticated",
          email: "merchant@example.com",
        }),
      );
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  const restoreEnv = withSupabaseEnv(mockServer.baseUrl);
  t.after(async () => {
    restoreEnv();
    await mockServer.close();
  });

  await t.test(
    "protected route /merchant with expired refresh token redirects to /login and clears stale cookie",
    async () => {
      mode = "refresh_not_found";
      mockServer.resetRequestCount();
      const staleCookie = encodeSessionCookieValue(buildExpiredSession());
      const request = new NextRequest("http://127.0.0.1:3000/merchant", {
        headers: {
          cookie: `sb-127-auth-token=${staleCookie}`,
        },
      });

      const response = await updateSession(request);
      assert.equal(response.status, 307);
      const location = response.headers.get("location");
      assert.ok(location);
      const redirectUrl = new URL(location);
      assert.equal(redirectUrl.pathname, "/login");
      assert.equal(redirectUrl.searchParams.get("next"), "/merchant");

      const clearedCookie = response.cookies.get("sb-127-auth-token");
      assert.ok(clearedCookie, "Redirect response must emit cookie deletion");
      assert.equal(clearedCookie.value, "");
      assert.equal(clearedCookie.maxAge, 0);
      assert.equal(request.cookies.get("sb-127-auth-token"), undefined);
    },
  );

  await t.test(
    "public route /login with chunked expired cookies returns 200, clears all chunks, and preserves PKCE verifier",
    async () => {
      mode = "refresh_not_found";
      mockServer.resetRequestCount();
      const encoded = encodeSessionCookieValue(buildExpiredSession());
      const splitPoint = Math.floor(encoded.length / 2);
      const chunk0 = encoded.slice(0, splitPoint);
      const chunk1 = encoded.slice(splitPoint);

      const request = new NextRequest("http://127.0.0.1:3000/login", {
        headers: {
          cookie: [
            `sb-127-auth-token.0=${chunk0}`,
            `sb-127-auth-token.1=${chunk1}`,
            "sb-127-auth-token-code-verifier=pkce-verifier-value",
            "theme=dark",
          ].join("; "),
        },
      });

      const response = await updateSession(request);
      assert.equal(response.status, 200);

      for (const chunkName of ["sb-127-auth-token.0", "sb-127-auth-token.1"]) {
        const cleared = response.cookies.get(chunkName);
        assert.ok(cleared, `Expected ${chunkName} to be cleared on response`);
        assert.equal(cleared.value, "");
        assert.equal(cleared.maxAge, 0);
        assert.equal(request.cookies.get(chunkName), undefined);
      }

      assert.equal(
        request.cookies.get("sb-127-auth-token-code-verifier")?.value,
        "pkce-verifier-value",
      );
      assert.equal(
        response.cookies.get("sb-127-auth-token-code-verifier"),
        undefined,
      );
      assert.equal(request.cookies.get("theme")?.value, "dark");
      assert.equal(response.cookies.get("theme"), undefined);
    },
  );

  await t.test(
    "public route / with no Supabase auth cookies does not call Auth server and returns 200",
    async () => {
      mockServer.resetRequestCount();
      const request = new NextRequest("http://127.0.0.1:3000/", {
        headers: {
          cookie: "sb-127-auth-token-code-verifier=pkce-only",
        },
      });

      const response = await updateSession(request);
      assert.equal(response.status, 200);
      assert.equal(mockServer.getRequestCount(), 0);
    },
  );

  await t.test(
    "protected route /reseller/campaigns with no Supabase auth cookies redirects without calling Auth server",
    async () => {
      mockServer.resetRequestCount();
      const request = new NextRequest("http://127.0.0.1:3000/reseller/campaigns");

      const response = await updateSession(request);
      assert.equal(response.status, 307);
      const location = response.headers.get("location");
      assert.ok(location);
      const redirectUrl = new URL(location);
      assert.equal(redirectUrl.pathname, "/login");
      assert.equal(redirectUrl.searchParams.get("next"), "/reseller/campaigns");
      assert.equal(mockServer.getRequestCount(), 0);
    },
  );

  await t.test(
    "valid token refresh sets rotated cookie on response and allows /merchant through",
    async () => {
      mode = "refresh_valid";
      mockServer.resetRequestCount();
      const expiredCookie = encodeSessionCookieValue(
        buildExpiredSession("valid-refresh-token"),
      );
      const request = new NextRequest("http://127.0.0.1:3000/merchant", {
        headers: {
          cookie: `sb-127-auth-token=${expiredCookie}`,
        },
      });

      const response = await updateSession(request);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("location"), null);

      const refreshedCookie = response.cookies.get("sb-127-auth-token");
      assert.ok(refreshedCookie?.value, "Refreshed cookie must be written to response");
      assert.ok(refreshedCookie.value.startsWith("base64-"));
      const decoded = JSON.parse(
        Buffer.from(refreshedCookie.value.slice("base64-".length), "base64url").toString(
          "utf8",
        ),
      ) as { refresh_token?: string };
      assert.equal(decoded.refresh_token, "rotated-refresh-token");
      assert.equal(request.cookies.get("sb-127-auth-token")?.value, refreshedCookie.value);
    },
  );

  await t.test(
    "/auth/callback with code bypasses session refresh, makes 0 Auth requests, and preserves PKCE verifier",
    async () => {
      mode = "refresh_not_found";
      mockServer.resetRequestCount();
      const staleCookie = encodeSessionCookieValue(buildExpiredSession());
      const request = new NextRequest(
        "http://127.0.0.1:3000/auth/callback?code=oauth-code",
        {
          headers: {
            cookie: [
              `sb-127-auth-token=${staleCookie}`,
              "sb-127-auth-token-code-verifier=pkce-verifier-value",
            ].join("; "),
          },
        },
      );

      const response = await updateSession(request);
      assert.equal(response.status, 200);
      assert.equal(mockServer.getRequestCount(), 0);
      assert.equal(
        request.cookies.get("sb-127-auth-token-code-verifier")?.value,
        "pkce-verifier-value",
      );
      assert.equal(
        response.cookies.get("sb-127-auth-token-code-verifier"),
        undefined,
      );
    },
  );
});
