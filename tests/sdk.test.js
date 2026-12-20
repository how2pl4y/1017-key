import test from "node:test";
import assert from "node:assert/strict";
import { challenge, create1017Key, hasAllPermissions } from "../sdk/1017k.js";
import { user, token, contract, malformed, failures } from "./contract/v1.js";
const origin = "https://pan.test",
  secret = "c".repeat(43),
  s = "s".repeat(43),
  ok = (data) => ({ ok: true, data }),
  bad = (code) => ({ ok: false, error: { code, message: code } });
let calls = 0,
  used = false,
  pk;
const auth = {
  verifySession: async (a) => {
    calls++;
    return a.version !== 1 || !a.sessionToken
      ? bad("invalid_request")
      : a.clientSecret !== secret
        ? bad("invalid_client")
        : a.sessionToken === s
          ? ok({ user })
          : bad("unauthenticated");
  },
  async exchangeCode(a) {
    if (used || (await challenge(a.verifier)) !== pk)
      return bad("invalid_grant");
    used = true;
    return ok({ sessionToken: s, user });
  },
};
const make = (AUTH = auth) =>
    create1017Key(
      {
        AUTH,
        APP_ID: "pan",
        APP_SECRET: secret,
        TX_SECRET: token,
        APP_ORIGIN: origin,
        AUTH_ORIGIN: "https://key.test",
      },
      { timeoutMs: 20 },
    ),
  k = make(),
  req = (p = "/auth/me", cookie = "__Host-1017s=" + s) =>
    new Request(origin + p, { headers: { cookie } });
test("contract", () =>
  contract(auth, {
    version: 1,
    clientId: "pan",
    clientSecret: secret,
    sessionToken: s,
  }));
test("PKCE tabs and replay", async () => {
  assert.equal(
    await challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
  const [a, b] = await Promise.all(
      ["/files?q=1", "/"].map((p) => k.login(req(), p)),
    ),
    q = new URL(a.headers.get("location")).searchParams,
    c = (x) => x.headers.get("set-cookie").split(";")[0],
    p = "/auth/callback?code=" + token + "&state=" + q.get("state");
  pk = q.get("code_challenge");
  for (const v of [c(b), c(a) + "x", c(a) + "; " + c(a)])
    assert.equal((await k.handle(req(p, v))).status, 400);
  const out = await k.handle(req(p, c(a) + "; " + c(b)));
  assert.equal(out.headers.get("location"), "/files?q=1");
  assert.equal(out.headers.getSetCookie().length, 2);
  assert.equal((await k.handle(req(p, c(a)))).status, 400);
  for (const v of [
    "//x",
    "/%2Fx",
    "/auth/login",
    "/x/../auth/login",
    "https://evil",
  ])
    await assert.rejects(k.login(req(), v));
});
test("cache permission csrf", async () => {
  calls = 0;
  const r = req();
  await k.getUser(req("/", ""));
  await Promise.all([k.getUser(r), k.getSession(r), k.getUser(req())]);
  assert.equal(calls, 2);
  assert.equal(hasAllPermissions(user, []), false);
  assert.equal((await k.requireRole(r, "Owner")).ok, false);
  assert.equal(await k.verifyCsrf(r), false);
  const post = new Request(r, {
    method: "POST",
    headers: {
      origin,
      cookie: r.headers.get("cookie"),
      "x-csrf-token": await k.getCsrfToken(r),
    },
    body: "hello",
  });
  assert.ok(await k.verifyCsrf(post));
  assert.equal(await post.text(), "hello");
});
test("fail closed", async () => {
  for (const [i, x] of [
    ...failures.map(bad),
    ...malformed,
    new Promise(() => {}),
  ].entries())
    assert.equal(
      (await make({ verifySession: () => x }).handle(req())).status,
      [403, 401, 503, 503, 429][i] ?? 503,
    );
});
test("事务过期、重复参数和主机边界", async () => {
  assert.equal(
    (await k.handle(req("/auth/account?section=devices"))).headers.get(
      "location",
    ),
    "https://key.test/account/security#devices",
  );
  const login = await k.login(req(), "/files");
  const c = login.headers.get("set-cookie").split(";")[0];
  const q = new URL(login.headers.get("location")).searchParams;
  const callback = "/auth/callback?state=" + q.get("state") + "&code=" + token;
  assert.equal(
    (await k.handle(req(callback + "&state=" + token, c))).status,
    400,
  );
  assert.equal(
    (await k.handle(new Request("https://chat.test/auth/me"))).status,
    400,
  );
  assert.equal(
    (await k.handle(req("/auth/login?returnTo=/a&returnTo=/b"))).status,
    400,
  );
  const saved = Date.now;
  try {
    Date.now = () => saved() + 301000;
    assert.equal((await k.handle(req(callback, c))).status, 400);
  } finally {
    Date.now = saved;
  }
});
test("应用写请求不自动重放，业务异常保留", async () => {
  const r = new Request(origin + "/files", { method: "POST" });
  assert.equal((await k.requireUser(r, { mode: "page" })).response.status, 401);
  await assert.rejects(
    k.protect(req(), () => {
      throw Error("business");
    }),
    /business/,
  );
});
