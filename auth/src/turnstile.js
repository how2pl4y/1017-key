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
    "forbidden",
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
  need(
    result?.success === true &&
      result.hostname === new URL(env.AUTH_ORIGIN).hostname &&
      result.action === action,
    "forbidden",
  );
  // Claim each token in D1 once even if concurrent Siteverify calls succeed.
  const used = await sql(db)(
    "INSERT OR IGNORE INTO challenges(hash,data,exp) VALUES(?,?,?)",
    await hash("turnstile:" + token),
    "",
    now() + 300,
  ).run();
  need(used.meta.changes === 1, "forbidden");
}
