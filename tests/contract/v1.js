import assert from "node:assert/strict";
export const token = "a".repeat(43),
  user = {
    id: "u",
    username: "test",
    displayName: "测试",
    avatar: null,
    appId: "pan",
    role: "owner",
    permissions: ["write"],
    sessionExpiresAt: 2e9,
  };
export const malformed = [
  null,
  {},
  { ok: true, data: {} },
  { ok: true, data: { user: { ...user, appId: "chat" } } },
];
export async function contract(auth, base) {
  for (const [patch, code] of [
    [{ version: 0 }, "invalid_request"],
    [{ clientSecret: "b".repeat(43) }, "invalid_client"],
    [{ sessionToken: undefined }, "invalid_request"],
    [{ sessionToken: token }, "unauthenticated"],
  ]) {
    assert.equal(
      (await auth.verifySession({ ...base, ...patch })).error.code,
      code,
    );
  }
  assert.equal((await auth.verifySession(base)).data.user.appId, base.clientId);
}
export const failures = [
  "forbidden",
  "unauthenticated",
  "invalid_client",
  "unavailable",
  "rate_limited",
];
