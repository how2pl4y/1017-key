export const now = () => Math.floor(Date.now() / 1000),
  bytes = (s) => new TextEncoder().encode(s),
  b64 = (a) =>
    btoa(String.fromCharCode(...new Uint8Array(a)))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", ""),
  rand = () => b64(crypto.getRandomValues(new Uint8Array(32))),
  hash = async (s) => b64(await crypto.subtle.digest("SHA-256", bytes(s))),
  valid = (s) => typeof s === "string" && /^[\w-]{43}$/.test(s);
export class Failure extends Error {}
export function need(x, c = "invalid_request") {
  if (!x) throw new Failure(c);
  return x;
}
export const sql =
  (db) =>
  (q, ...a) =>
    db.prepare(q).bind(...a);
export async function limit(db, id, max = 100, span = 60) {
  let t = now(),
    bucket = Math.floor(t / span);
  let row = await sql(db)(
    "INSERT INTO limits VALUES(?,1,?) ON CONFLICT(hash) DO UPDATE SET n=n+1 RETURNING n",
    await hash(bucket + ":" + id),
    t + 2 * span,
  ).first();
  need(row.n <= max, "rate_limited");
}
