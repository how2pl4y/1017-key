import { hash, need, now, sql } from "./common.js";

export const localTurnstileOff = (env) =>
  env.TURNSTILE === "off" && env.AUTH_ORIGIN === "https://key.sso.test:8443";

export async function verifyTurnstile(env, db, token, action, ip) {
  if (localTurnstileOff(env)) return;
  need(
    env.TURNSTILE === "on" && env.SITE_KEY && env.TURNSTILE_SECRET,
    "unavailable",
  );
  need(
    typeof token === "string" && token.length > 0 && token.length <= 2048,
    "turnstile_invalid",
  );
  let result;
  try {
    const body = new URLSearchParams({
      secret: env.TURNSTILE_SECRET,
      response: token,
    });
    if (ip) body.set("remoteip", ip);
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        body,
      },
    );
    need(response.ok, "unavailable");
    result = await response.json();
  } catch {
    need(false, "unavailable");
  }
  const errors = Array.isArray(result?.["error-codes"])
    ? result["error-codes"]
    : [];
  if (result?.success !== true) {
    if (
      errors.some((code) =>
        [
          "missing-input-secret",
          "invalid-input-secret",
          "internal-error",
        ].includes(code),
      )
    )
      need(false, "unavailable");
    need(
      false,
      errors.includes("timeout-or-duplicate")
        ? "turnstile_expired"
        : "turnstile_invalid",
    );
  }
  need(
    result.hostname === new URL(env.AUTH_ORIGIN).hostname &&
      result.action === action,
    "turnstile_mismatch",
  );
  // Claim each token in D1 once even if concurrent Siteverify calls succeed.
  const used = await sql(db)(
    "INSERT OR IGNORE INTO challenges(hash,data,exp) VALUES(?,?,?)",
    await hash("turnstile:" + token),
    "",
    now() + 300,
  ).run();
  need(used.meta.changes === 1, "turnstile_expired");
}
