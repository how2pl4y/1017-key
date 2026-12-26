import { WorkerEntrypoint } from "cloudflare:workers";
import { need, now, rand, valid, hash, Failure, sql } from "./common.js";
import web from "./web.js";
import { avatarVersion, readAvatar } from "./avatar.js";
export default web;
const allowed =
  " JOIN masters m ON m.hash=s.master JOIN users u ON u.id=m.uid JOIN apps a ON a.id=s.app LEFT JOIN grants g ON g.uid=m.uid AND g.app=s.app WHERE s.hash=? AND s.app=? AND m.exp>unixepoch() AND s.exp>unixepoch()";
async function call(env, method, x) {
  try {
    const db = env.DB;
    const q = sql(db);
    need(x?.version === 1 && typeof x.clientId === "string");
    const {
      clientId: id,
      clientSecret,
      sessionToken,
      code,
      redirectUri,
      verifier,
      scope,
    } = x;
    const app = await q("SELECT * FROM apps WHERE id=?", id).first();
    need(
      app && valid(clientSecret) && app.digest === (await hash(clientSecret)),
      "invalid_client",
    );
    need(app.enabled, "forbidden");
    let token = sessionToken;
    if (method === "exchange") {
      need(
        valid(code) && valid(verifier) && redirectUri === app.redirect,
        "invalid_grant",
      );
      token = rand();
      const h = await hash(code);
      const [result] = await db.batch([
        q(
          "INSERT INTO sessions SELECT ?,s.master,s.app,min(m.exp,unixepoch()+604800) FROM codes s" +
            allowed +
            " AND u.enabled AND a.enabled AND g.role IS NOT NULL AND s.redirect=? AND s.challenge=?",
          await hash(token),
          h,
          id,
          redirectUri,
          await hash(verifier),
        ),
        q("DELETE FROM codes WHERE hash=? AND app=?", h, id),
      ]);
      need(result.meta.changes === 1, "invalid_grant");
    }
    need(valid(token));
    const h = await hash(token);
    const row = await q(
      "SELECT s.exp,s.master,u.id,u.username,u.enabled,a.enabled appEnabled,g.role,g.permissions FROM sessions s" +
        allowed,
      h,
      id,
    ).first();
    need(row, "unauthenticated");
    need(row.enabled && row.appEnabled && row.role, "forbidden");
    let data;
    if (method === "apps")
      data = {
        apps: (
          await q(
            "SELECT id,name,url,NULL icon FROM apps JOIN grants ON grants.app=id LEFT JOIN app_order ON app_order.app=apps.id WHERE uid=? AND enabled=1 ORDER BY app_order.position IS NULL,app_order.position,apps.id",
            row.id,
          ).all()
        ).results,
      };
    else if (method === "revoke") {
      await q("DELETE FROM sessions WHERE hash=? AND app=?", h, id).run();
      data = { signedOut: true };
    } else if (method === "avatar") {
      data = { image: await readAvatar(env.AVATARS, row.id) };
    } else if (method === "exit") {
      need(["global", "all"].includes(scope));
      const t = rand();
      await q(
        "INSERT INTO exits VALUES(?,?,?,?,?)",
        await hash(t),
        row.master,
        id,
        scope,
        now() + 120,
      ).run();
      data = { t };
    } else {
      const version = await avatarVersion(env.AVATARS, row.id);
      data = {
        user: {
          id: row.id,
          username: row.username,
          displayName: row.username,
          avatar: version
            ? app.url + "auth/avatar?v=" + encodeURIComponent(version)
            : null,
          appId: id,
          role: row.role,
          permissions: JSON.parse(row.permissions),
          sessionExpiresAt: row.exp,
        },
        ...(method === "exchange" ? { sessionToken: token } : {}),
      };
    }
    return { ok: true, data };
  } catch (e) {
    return {
      ok: false,
      error: {
        code: e instanceof Failure ? e.message : "unavailable",
        message: "认证失败",
      },
    };
  }
}
export class AuthService extends WorkerEntrypoint {
  exchangeCode(x) {
    return call(this.env, "exchange", x);
  }
  verifySession(x) {
    return call(this.env, "verify", x);
  }
  getAvatar(x) {
    return call(this.env, "avatar", x);
  }
  getAuthorizedApps(x) {
    return call(this.env, "apps", x);
  }
  revokeAppSession(x) {
    return call(this.env, "revoke", x);
  }
  async createLogoutTransaction(x) {
    const r = await call(this.env, "exit", x);
    if (r.ok)
      r.data = { continueUrl: this.env.AUTH_ORIGIN + "/logout?t=" + r.data.t };
    return r;
  }
}
