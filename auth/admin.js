import { rand, hash, sql, now, need, valid } from "./src/common.js";
import { validUsername } from "./src/password.js";
function serviceInfo({ id, name, url }, center) {
  need(typeof id === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(id));
  need(
    typeof name === "string" &&
      name.trim() === name &&
      name.length > 0 &&
      name.length <= 128,
  );
  need(typeof url === "string" && url.length <= 2048 && URL.canParse(url));
  const parsed = new URL(url);
  need(
    parsed.protocol === "https:" &&
      parsed.origin !== center &&
      (parsed.origin + "/" === url || parsed.origin === url),
  );
  const redirect = parsed.origin + "/auth/callback";
  need(redirect.length <= 2048);
  return { id, name, url: parsed.origin + "/", redirect };
}

export async function registerApp(
  db,
  input,
  secret,
  center,
  audit = null,
  enabled = false,
) {
  const { id, name, url, redirect } = serviceInfo(input, center);
  need(input.url === url && input.redirect === redirect);
  need(valid(secret));
  const insert = sql(db)(
    "INSERT INTO apps(id,name,url,redirect,digest,enabled) VALUES(?,?,?,?,?,?)",
    id,
    name,
    url,
    redirect,
    await hash(secret),
    enabled ? 1 : 0,
  );
  try {
    await db.batch([insert, ...(audit ? [audit] : [])]);
  } catch (e) {
    if (String(e.message).includes("UNIQUE constraint failed"))
      need(false, "conflict");
    throw e;
  }
}

export async function updateApp(db, input, center, audit) {
  const { id, name, url, redirect } = serviceInfo(input, center);
  const q = sql(db);
  // Check the current addresses inside the batch so concurrent edits cannot
  // leave sessions from a previous domain active.
  const statements = ["codes", "sessions", "exits"].map((table) =>
    q(
      "DELETE FROM " +
        table +
        " WHERE app=? AND EXISTS (SELECT 1 FROM apps WHERE id=? AND (url IS NOT ? OR redirect IS NOT ?))",
      id,
      id,
      url,
      redirect,
    ),
  );
  statements.push(
    q(
      "UPDATE apps SET name=?,url=?,redirect=? WHERE id=?",
      name,
      url,
      redirect,
      id,
    ),
    audit,
  );
  try {
    await db.batch(statements);
  } catch (e) {
    if (String(e.message).includes("UNIQUE constraint failed"))
      need(false, "conflict");
    throw e;
  }
  return { id, name, url, redirect };
}

export function grantStatement(db, uid, id, role, permissions) {
  need(typeof role === "string" && typeof permissions === "string");
  const ps = permissions.split(",").filter(Boolean);
  need(
    ps.length <= 64 &&
      [role, ...ps].every((x) => x.trim() === x && x.length && x.length <= 64),
  );
  return sql(db)(
    "INSERT OR REPLACE INTO grants VALUES(?,?,?,?)",
    uid,
    id,
    role,
    JSON.stringify(ps),
  );
}

export async function inviteUser(db, username, owner = false, audit = null) {
  need(validUsername(username));
  const q = sql(db),
    uid = rand(),
    invite = rand();
  try {
    await db.batch([
      q("INSERT INTO users(id,username) VALUES(?,?)", uid, username),
      q(
        "INSERT INTO invites VALUES(?,?,?)",
        await hash(invite),
        uid,
        now() + 86400,
      ),
      ...(owner
        ? [
            q("INSERT INTO administrators(uid) VALUES(?)", uid),
            q(
              "INSERT INTO grants SELECT ?,id,'owner',? FROM apps",
              uid,
              '["write"]',
            ),
          ]
        : []),
      ...(audit ? [audit("user.invite:" + uid)] : []),
    ]);
  } catch (e) {
    if (String(e.message).includes("UNIQUE constraint failed"))
      need(false, "conflict");
    throw e;
  }
  return { invite };
}

export async function setUserEnabled(db, uid, enabled, audit) {
  const q = sql(db);
  // Clear sessions from older disabled accounts before re-enabling them too.
  // A repeated enable must leave an already active account untouched.
  const statements = [
    q(
      "DELETE FROM masters WHERE uid=? AND (?=0 OR EXISTS(SELECT 1 FROM users WHERE id=? AND enabled=0))",
      uid,
      enabled ? 1 : 0,
      uid,
    ),
    q("UPDATE users SET enabled=? WHERE id=?", enabled ? 1 : 0, uid),
  ];
  if (audit) statements.push(audit);
  await db.batch(statements);
}

export async function admin(
  db,
  op,
  name,
  id,
  role = "user",
  permissions = "",
  domain = "sso.test:8443",
) {
  const q = sql(db);
  if (op === "register" || op === "rotate") {
    need(/^[a-z][a-z0-9-]{0,31}$/.test(name));
    const raw = rand();
    const url = "https://" + name + "." + domain + "/";
    if (op === "register") {
      await registerApp(
        db,
        {
          id: name,
          name: "1017" + name[0].toUpperCase() + name.slice(1),
          url,
          redirect: url + "auth/callback",
        },
        raw,
        undefined,
        null,
        true,
      );
    } else
      need(
        (
          await q(
            "UPDATE apps SET digest=? WHERE id=?",
            await hash(raw),
            name,
          ).run()
        ).meta.changes,
      );
    return { APP_SECRET: raw, TX_SECRET: rand() };
  }
  if (["owner", "invite"].includes(op))
    return inviteUser(db, name, op === "owner");
  const u = need(
    await q("SELECT id FROM users WHERE username=?", name).first(),
  ).id;
  if (op === "grant") {
    await grantStatement(db, u, id, role, permissions).run();
  } else if (op === "disable" || op === "enable")
    await setUserEnabled(db, u, op === "enable");
  else if (op === "administrator")
    await q("INSERT OR IGNORE INTO administrators(uid) VALUES(?)", u).run();
  else if (op === "revoke")
    await q("DELETE FROM grants WHERE uid=? AND app=?", u, id).run();
  else need(false);
}
