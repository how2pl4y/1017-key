import styles from "./style.txt";
import {
  layout,
  accountHead,
  loginPanel,
  escapeHtml as esc,
} from "./layout.js";
import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import {
  need,
  valid,
  bytes,
  b64,
  rand,
  hash,
  now,
  sql,
  Failure,
  limit,
} from "./common.js";
import script from "./browser.txt";
import {
  createPassword,
  verifyPassword,
  validPassword,
  validUsername,
} from "./password.js";
import { localTurnstileOff, verifyTurnstile } from "./turnstile.js";
import { adminPage, adminMutation } from "./management.js";
const K = "__Host-1017k",
  C = "__Host-c",
  ck = (k, v = "", age = 0) =>
    k + "=" + v + "; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=" + age;
export default {
  async scheduled(_, env) {
    for (const table of [
      "codes",
      "sessions",
      "exits",
      "challenges",
      "invites",
      "recovery",
      "masters",
      "audit",
      "limits",
    ])
      await env.DB.prepare(
        "DELETE FROM " +
          table +
          " WHERE rowid IN (SELECT rowid FROM " +
          table +
          " WHERE exp<=unixepoch() LIMIT 100)",
      ).run();
  },
  async fetch(r, env) {
    const turn = env.TURNSTILE === "on",
      headers = new Headers({
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self'; connect-src 'self'; script-src 'self'" +
          (turn
            ? " https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com"
            : ""),
      });
    function page(body, status = 200, view = "result") {
      headers.set("Content-Type", "text/html;charset=utf-8");
      return new Response(layout(body, status, view), { headers, status });
    }
    function go(url) {
      if (r.method === "POST") return json({ next: url });
      headers.set("Location", url);
      return new Response(null, { headers, status: 303 });
    }
    const json = (data) => Response.json(data, { headers });
    try {
      const u = new URL(r.url),
        p = u.pathname,
        Q = u.searchParams,
        origin = env.AUTH_ORIGIN,
        rpID = new URL(origin).hostname,
        db = env.DB,
        q = sql(db),
        one = (...a) => q(...a).first(),
        run = (...a) => q(...a).run(),
        t = now(),
        post = r.method === "POST";
      need(
        u.origin === origin &&
          u.protocol === "https:" &&
          (turn || localTurnstileOff(env)) &&
          Number(env.AUDIT_DAYS) > 0,
        "unavailable",
      );
      need(post || r.method === "GET", "method");
      if (p === "/key.css") {
        headers.set("Content-Type", "text/css;charset=utf-8");
        return new Response(styles, { headers });
      }
      if (p === "/key.js") {
        headers.set("Content-Type", "text/javascript;charset=utf-8");
        return new Response(script, { headers });
      }
      const ip = r.headers.get("cf-connecting-ip") || "local";
      await limit(db, ip);
      function cookie(k) {
        let a = (r.headers.get("cookie") || "")
          .split(";")
          .map((v) => v.trim())
          .filter((v) => v.startsWith(k + "="));
        need(a.length < 2);
        return a[0]?.slice(k.length + 1);
      }
      const master = await hash(cookie(K) || ""),
        me = await one(
          "SELECT m.uid,u.username,m.recent,EXISTS(SELECT 1 FROM administrators a WHERE a.uid=u.id) administrator,EXISTS(SELECT 1 FROM passwords p WHERE p.uid=u.id) hasPassword,EXISTS(SELECT 1 FROM keys k WHERE k.uid=u.id) hasPasskey FROM masters m JOIN users u ON m.uid=u.id WHERE m.hash=? AND m.exp>? AND u.enabled=1",
          master,
          t,
        );
      let seed = cookie(C);
      if (!seed) {
        need(!post, "forbidden");
        seed = rand();
        headers.append("Set-Cookie", ck(C, seed, 3600));
      }
      const browser = await hash(seed),
        csrf = await hash(seed + master),
        hidden = '<input type=hidden name=csrf value="' + csrf + '">',
        form = (url, label, extra = "") =>
          '<form method=post action="' +
          esc(url) +
          '">' +
          hidden +
          extra +
          "<button>" +
          label +
          "</button></form>",
        button = (action, label) =>
          '<button data-action="' + action + '">' + label + "</button>";
      let body = {};
      if (post) {
        need(r.headers.get("origin") === origin, "forbidden");
        body =
          r.headers.get("content-type") === "application/json"
            ? await r.json()
            : Object.fromEntries(await r.formData());
        need(body.csrf === csrf, "forbidden");
      }
      const audit = (uid, event) =>
        q(
          "INSERT INTO audit(uid,event,exp) VALUES(?,?,?)",
          uid,
          event,
          t + 86400 * Number(env.AUDIT_DAYS),
        );
      async function start(
        uid,
        recent = true,
        extra = [],
        passwordProof = null,
      ) {
        const raw = rand(),
          session = await hash(raw);
        const result = await db.batch([
          ...extra,
          q(
            "INSERT INTO masters SELECT ?,id,?,?,? FROM users WHERE enabled=1 AND id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM passwords p WHERE p.uid=users.id AND p.verifier=?))",
            session,
            t + 2592000,
            recent ? t : 0,
            rand(),
            uid,
            passwordProof,
            passwordProof,
          ),
          q(
            "DELETE FROM masters WHERE hash=? AND EXISTS(SELECT 1 FROM masters WHERE hash=?)",
            master,
            session,
          ),
          q(
            "INSERT INTO audit(uid,event,exp) SELECT ?,'login',? WHERE EXISTS(SELECT 1 FROM masters WHERE hash=?)",
            uid,
            t + 86400 * Number(env.AUDIT_DAYS),
            session,
          ),
        ]);
        need(result[extra.length].meta.changes === 1, "forbidden");
        headers.append("Set-Cookie", ck(K, raw, 2592000));
      }
      async function inviteTicket(code) {
        need(valid(code), "forbidden");
        const digest = await hash(code);
        for (const source of ["invites", "recovery"]) {
          const user = await one(
            "SELECT i.uid,u.username FROM " +
              source +
              " i JOIN users u ON i.uid=u.id WHERE i.hash=? AND i.exp>unixepoch() AND u.enabled=1",
            digest,
          );
          if (user) return { ...user, source, digest };
        }
        need(false, "forbidden");
      }
      async function enroll(uid, source, digest, credential) {
        need(["invites", "recovery"].includes(source));
        const recovery = rand(),
          recoveryHash = await hash(recovery);
        // Claim the invitation and change credentials in the same D1 batch.
        // The recovery.uid NOT NULL constraint rejects a missing or consumed ticket.
        const statements = [
          q(
            "INSERT INTO recovery(hash,uid,exp) VALUES(?,(SELECT i.uid FROM " +
              source +
              " i JOIN users u ON u.id=i.uid WHERE i.hash=? AND i.uid=? AND i.exp>unixepoch() AND u.enabled=1),?)",
            recoveryHash,
            digest,
            uid,
            t + 31536000,
          ),
          q("DELETE FROM masters WHERE uid=?", uid),
          q("DELETE FROM recovery WHERE uid=? AND hash<>?", uid, recoveryHash),
          q("DELETE FROM invites WHERE uid=?", uid),
        ];
        if (source === "recovery")
          statements.push(
            q("DELETE FROM keys WHERE uid=?", uid),
            q("DELETE FROM passwords WHERE uid=?", uid),
          );
        try {
          await start(uid, true, [...statements, credential]);
        } catch (error) {
          if (
            String(error.message).includes(
              "NOT NULL constraint failed: recovery.uid",
            )
          )
            need(false, "forbidden");
          throw error;
        }
        return json({ recovery });
      }
      async function passwordIdentity(username, password) {
        need(validUsername(username), "invalid_credentials");
        await limit(db, "password:ip:" + ip, 12, 60);
        await limit(db, "password:user:" + username, 12, 300);
        const row = await one(
          "SELECT u.id,p.verifier FROM users u LEFT JOIN passwords p ON p.uid=u.id WHERE u.username=? AND u.enabled=1",
          username,
        );
        const ok = await verifyPassword(
          password,
          row?.verifier,
          env.PASSWORD_PEPPER,
        );
        need(row && ok, "invalid_credentials");
        return row;
      }
      const widget = (action) => {
        if (!turn) return "";
        need(env.SITE_KEY && env.TURNSTILE_SECRET, "unavailable");
        return (
          '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=on1017TurnstileReady&amp;render=explicit" defer></script>' +
          '<div class="security-widget" data-turnstile-sitekey="' +
          esc(env.SITE_KEY) +
          '" data-turnstile-action="' +
          action +
          '"></div>'
        );
      };
      const checkTurnstile = (action) =>
        verifyTurnstile(
          env,
          db,
          body.turnstile,
          action,
          r.headers.get("cf-connecting-ip"),
        );
      const newPasswordFields =
        '<label>新密码<input name="new-password" type="password" autocomplete="new-password" minlength="6" maxlength="36" placeholder="6–18 个字符"></label>' +
        '<label>确认密码<input name="confirm-password" type="password" autocomplete="new-password" minlength="6" maxlength="36"></label>';
      function login(next) {
        const cancel = next.startsWith("/resume?")
          ? '<p><a href="' + esc(next) + '&amp;cancel=1">取消授权</a></p>'
          : "";
        return page(
          loginPanel({
            cancel,
            hidden,
            widget: widget("auth"),
            newPasswordFields,
            button,
            href: esc(next),
          }),
          200,
          "login",
        );
      }
      if (p === "/authorize") {
        need(
          !post &&
            new Set(Q.keys()).size === Q.size &&
            [...Q.keys()].every((k) =>
              [
                "state",
                "client_id",
                "redirect_uri",
                "code_challenge",
                "code_challenge_method",
                "response_type",
                "prompt",
              ].includes(k),
            ),
        );
        const id = Q.get("client_id"),
          app = await one("SELECT * FROM apps WHERE id=? AND enabled=1", id),
          state = Q.get("state"),
          challenge = Q.get("code_challenge"),
          prompt = Q.get("prompt");
        need(
          app &&
            app.redirect === Q.get("redirect_uri") &&
            Q.get("response_type") === "code" &&
            Q.get("code_challenge_method") === "S256" &&
            valid(challenge) &&
            valid(state) &&
            [null, "none", "login"].includes(prompt),
        );
        const back = (a) =>
          app.redirect + "?" + new URLSearchParams({ ...a, state });
        if (prompt === "none" && !me)
          return go(back({ error: "login_required" }));
        if (!me || prompt === "login") {
          Q.delete("prompt");
          const ticket = rand();
          await run(
            "INSERT INTO challenges VALUES(?,?,?)",
            await hash(ticket),
            JSON.stringify({ browser, url: u.pathname + u.search }),
            t + 300,
          );
          return login("/resume?t=" + ticket);
        }
        if (
          !(await one(
            "SELECT role FROM grants WHERE uid=? AND app=?",
            me.uid,
            id,
          ))
        )
          return page(
            '<h2>此账号尚未获准使用该应用</h2><a href="' +
              esc(back({ error: "access_denied" })) +
              '">返回应用</a>',
            403,
          );
        const code = rand();
        await run(
          "INSERT INTO codes VALUES(?,?,?,?,?,?)",
          await hash(code),
          master,
          id,
          app.redirect,
          challenge,
          t + 60,
        );
        return go(back({ code }));
      }
      if (p === "/resume") {
        need(!post && valid(Q.get("t")));
        const a = JSON.parse(
          need(
            await one(
              "DELETE FROM challenges WHERE hash=? AND exp>? RETURNING data",
              await hash(Q.get("t")),
              t,
            ),
          ).data,
        );
        need(a.browser === browser && a.url?.startsWith("/authorize?"));
        if (Q.get("cancel") === "1") {
          const request = new URL(a.url, origin).searchParams;
          const registered = need(
            await one(
              "SELECT redirect FROM apps WHERE enabled=1 AND id=? AND redirect=?",
              request.get("client_id"),
              request.get("redirect_uri"),
            ),
          );
          return go(
            registered.redirect +
              "?" +
              new URLSearchParams({
                error: "cancelled",
                state: request.get("state"),
              }),
          );
        }
        return go(a.url);
      }
      async function exit(token, scope) {
        need(me && valid(token), "forbidden");
        const h = await hash(token),
          row = need(
            await one(
              "SELECT scope FROM exits WHERE hash=? AND master=? AND exp>?",
              h,
              master,
              t,
            ),
          );
        if (scope) need(scope === row.scope);
        return { h, ...row };
      }
      async function complete(h, all) {
        const result = await run(
          "DELETE FROM masters WHERE " +
            (all ? "uid=?" : "hash=?") +
            " AND EXISTS(SELECT 1 FROM exits WHERE hash=? AND master=? AND exp>unixepoch())",
          all ? me.uid : master,
          h,
          master,
        );
        need(result.meta.changes);
        headers.append("Set-Cookie", ck(K));
        await audit(me.uid, "logout").run();
      }
      if (p === "/logout") {
        need(Q.size === 1);
        const { h, scope } = await exit(Q.get("t"));
        if (post) {
          if (body.cancel) {
            await run("DELETE FROM exits WHERE hash=?", h);
            return go("/cancelled");
          }
          need(scope === "global");
          await complete(h, false);
          return go("/done");
        }
        return page(
          "<h2>确认退出</h2>" +
            (scope === "all"
              ? "<p>所有设备上的应用都将退出。请重新验证身份。</p>"
              : "<p>此浏览器中的所有应用都会退出，其他设备保持登录。</p>") +
            hidden +
            (scope === "all" ? widget("logout") : "") +
            (scope === "all"
              ? (me.hasPasskey ? button("all", "使用通行密钥确认") : "") +
                (me.hasPassword
                  ? '<label>密码<input name="password" type="password" autocomplete="current-password" minlength="6" maxlength="36"></label>' +
                    button("password-all", "使用密码确认")
                  : "")
              : form(u.pathname + u.search, "确认退出此浏览器")) +
            form(
              u.pathname + u.search,
              "取消",
              "<input type=hidden name=cancel value=1>",
            ),
        );
      }
      if (p === "/cancelled") return page("已取消，未退出");
      if (p === "/done") return page("退出流程结束");
      if (p === "/password" && post) {
        const action = body.action;
        need(
          [
            "password-login",
            "password-register",
            "password-change",
            "password-all",
          ].includes(action),
        );
        await checkTurnstile(
          action === "password-change"
            ? "security"
            : action === "password-all"
              ? "logout"
              : "auth",
        );
        if (action === "password-login") {
          const account = await passwordIdentity(body.username, body.password);
          await start(account.id, true, [], account.verifier);
          return json({});
        }
        if (action === "password-all") {
          const { h } = await exit(body.t, "all");
          const account = await passwordIdentity(me.username, body.password);
          need(account.id === me.uid, "forbidden");
          await complete(h, true);
          return json({ done: true });
        }
        need(
          validPassword(body.password) && body.password === body.confirm,
          "invalid_password",
        );
        await limit(db, "password:write:" + ip, 12, 60);
        if (action === "password-register") {
          const ticket = await inviteTicket(body.invite);
          need(
            validUsername(body.username) && body.username === ticket.username,
            "forbidden",
          );
          const verifier = await createPassword(
            body.password,
            env.PASSWORD_PEPPER,
          );
          return await enroll(
            ticket.uid,
            ticket.source,
            ticket.digest,
            q(
              "INSERT INTO passwords(uid,verifier) VALUES(?,?)",
              ticket.uid,
              verifier,
            ),
          );
        }
        need(me && me.recent > t - 300, "forbidden");
        const verifier = await createPassword(
          body.password,
          env.PASSWORD_PEPPER,
        );
        try {
          await start(me.uid, true, [
            q(
              "INSERT INTO passwords(uid,verifier) VALUES((SELECT m.uid FROM masters m JOIN users u ON u.id=m.uid WHERE m.hash=? AND m.uid=? AND m.exp>unixepoch() AND m.recent>unixepoch()-300 AND u.enabled=1),?) ON CONFLICT(uid) DO UPDATE SET verifier=excluded.verifier",
              master,
              me.uid,
              verifier,
            ),
            q("DELETE FROM masters WHERE uid=?", me.uid),
            audit(me.uid, "password.change"),
          ]);
        } catch (error) {
          if (
            String(error.message).includes(
              "NOT NULL constraint failed: passwords.uid",
            )
          )
            need(false, "forbidden");
          throw error;
        }
        return json({ next: "/account/security" });
      }
      if (p === "/begin" && post) {
        const action = body.action;
        need(["login", "register", "add", "all"].includes(action));
        await checkTurnstile(
          action === "add" ? "security" : action === "all" ? "logout" : "auth",
        );
        let uid, source, digest;
        if (action === "register") {
          ({ uid, source, digest } = await inviteTicket(body.invite));
        }
        if (action === "add") {
          need(me && me.recent > t - 300, "forbidden");
          uid = me.uid;
        }
        if (action === "all") {
          await exit(body.t, "all");
          uid = me.uid;
        }
        const create = ["register", "add"].includes(action),
          owner =
            uid &&
            need(
              await one(
                "SELECT username FROM users WHERE id=? AND enabled=1",
                uid,
              ),
            );
        const options = create
          ? await generateRegistrationOptions({
              rpName: "1017Key",
              rpID,
              userID: bytes(uid),
              userName: owner.username,
              userDisplayName: owner.username,
              timeout: 110000,
              supportedAlgorithmIDs: [-7, -257, -8],
              authenticatorSelection: {
                residentKey: "required",
                userVerification: "required",
              },
              attestationType: "none",
            })
          : await generateAuthenticationOptions({
              rpID,
              userVerification: "required",
            });
        const challenge = options.challenge;
        await run(
          "INSERT INTO challenges VALUES(?,?,?)",
          await hash(challenge),
          JSON.stringify({
            csrf,
            action,
            uid,
            source,
            digest,
            exitHash: action === "all" ? await hash(body.t) : undefined,
          }),
          t + 120,
        );
        return json({ challenge, options, create });
      }
      if (p === "/finish" && post) {
        const { challenge, credential: response } = body;
        need(valid(challenge) && response?.id);
        const a = JSON.parse(
          need(
            await one(
              "DELETE FROM challenges WHERE hash=? AND exp>? RETURNING data",
              await hash(challenge),
              t,
            ),
          ).data,
        );
        need(a.csrf === csrf && a.action, "forbidden");
        const opts = {
          response,
          expectedChallenge: challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
        };
        if (a.action === "register" || a.action === "add") {
          const v = await verifyRegistrationResponse(opts).catch(() => null);
          need(v?.verified, "forbidden");
          const c = v.registrationInfo.credential,
            uid = a.uid;
          const insert = q(
            "INSERT INTO keys VALUES(?,?,?,?)",
            c.id,
            uid,
            b64(c.publicKey),
            c.counter,
          );
          if (a.action === "add") {
            need(me?.uid === uid && me.recent > t - 300);
            await start(uid, true, [insert]);
            return json({});
          }
          return await enroll(uid, a.source, a.digest, insert);
        }
        const key = need(
          await one(
            "SELECT k.* FROM keys k JOIN users u ON k.uid=u.id WHERE k.id=? AND u.enabled=1",
            response.id,
          ),
          "forbidden",
        );
        need(
          !response.response.userHandle ||
            response.response.userHandle === b64(bytes(key.uid)),
          "forbidden",
        );
        const v = await verifyAuthenticationResponse({
          ...opts,
          credential: {
            id: key.id,
            publicKey: Uint8Array.from(
              atob(key.pub.replaceAll("-", "+").replaceAll("_", "/")),
              (c) => c.charCodeAt(0),
            ),
            counter: key.counter,
          },
        }).catch(() => null);
        need(v?.verified, "forbidden");
        need(
          (
            await run(
              "UPDATE keys SET counter=? WHERE id=? AND counter=?",
              v.authenticationInfo.newCounter,
              key.id,
              key.counter,
            )
          ).meta.changes,
        );
        if (a.action === "all") {
          need(me?.uid === key.uid && a.uid === key.uid, "forbidden");
          await complete(a.exitHash, true);
          return json({ done: true });
        }
        await start(key.uid);
        return json({});
      }
      if (p === "/login") return login("/account");
      if (p === "/account/admin") {
        if (!me && !post) return login(p);
        need(me?.administrator, "forbidden");
        if (post) {
          const result = await adminMutation(db, body, origin, (event) =>
            audit(me.uid, event),
          );
          if (result?.secret || result?.invite) return json(result);
          return go(p);
        }
        return page(
          accountHead(p, esc(me.username), true) +
            (await adminPage(db, hidden)) +
            "</section>",
          200,
          "account",
        );
      }
      if (
        p === "/" ||
        [
          "/account",
          "/account/profile",
          "/account/security",
          "/account/devices",
          "/account/apps",
        ].includes(p)
      ) {
        if (!me) return login(p);
        const uid = me.uid;
        if (post) {
          if (body.device)
            await run(
              "DELETE FROM masters WHERE uid=? AND device=?",
              uid,
              body.device,
            );
          else if (body.app)
            await run(
              "DELETE FROM sessions WHERE app=? AND master IN (SELECT hash FROM masters WHERE uid=?)",
              body.app,
              uid,
            );
          else {
            need(me.recent > t - 300, "forbidden");
            if (body.key)
              need(
                (
                  await run(
                    "DELETE FROM keys WHERE uid=? AND id=? AND ((SELECT count(*) FROM keys WHERE uid=?)>1 OR EXISTS(SELECT 1 FROM passwords WHERE uid=?))",
                    uid,
                    body.key,
                    uid,
                    uid,
                  )
                ).meta.changes,
                "forbidden",
              );
            else need(false);
          }
          return go(p);
        }
        let content = accountHead(p, esc(me.username), !!me.administrator);
        const list = async (query) => (await q(query, uid).all()).results;
        const row = (title, note, key, value, label) =>
          form(
            p,
            label,
            "<div><b>" +
              esc(title) +
              "</b><small>" +
              esc(note) +
              '</small></div><input type=hidden name="' +
              key +
              '" value="' +
              esc(value) +
              '">',
          );
        if (p.endsWith("security")) {
          content +=
            hidden +
            widget("security") +
            '<p>修改登录方式前，需要在 5 分钟内完成身份验证。</p><a href="/login">重新验证</a>' +
            "<h2>用户名密码</h2><p>" +
            (me.hasPassword ? "已设置密码。" : "尚未设置密码。") +
            " 设置新密码后将退出其他设备。</p>" +
            newPasswordFields +
            button(
              "password-change",
              me.hasPassword ? "更新密码" : "设置密码",
            ) +
            "<h2>通行密钥</h2>" +
            button("add", "添加通行密钥");
          const keys = await list("SELECT id FROM keys WHERE uid=?");
          for (const k of keys)
            content +=
              keys.length === 1 && !me.hasPassword
                ? "<p>已登记 1 个通行密钥。添加新密钥后才能移除当前密钥。</p>"
                : row("通行密钥", k.id.slice(0, 8), "key", k.id, "移除");
        } else if (p.endsWith("devices")) {
          content +=
            "<p>注销后，该设备上的应用会在下一次校验时要求重新登录。</p>";
          for (const d of await list(
            "SELECT device,exp,hash FROM masters WHERE uid=? AND exp>unixepoch() ORDER BY exp DESC",
          ))
            content += row(
              d.hash === master ? "当前浏览器" : "设备 " + d.device.slice(0, 6),
              "到期时间 " +
                new Date(d.exp * 1000)
                  .toISOString()
                  .slice(0, 16)
                  .replace("T", " ") +
                " UTC",
              "device",
              d.device,
              "注销设备",
            );
        } else if (p.endsWith("apps")) {
          const apps = await list(
            "SELECT app,role,name FROM grants JOIN apps ON apps.id=app WHERE uid=? ORDER BY name",
          );
          content +=
            "<p>" +
            (apps.length
              ? "退出应用会结束该应用在所有设备上的会话，保留访问权限。"
              : "暂无已授权应用。") +
            "</p>";
          for (const a of apps)
            content += row(
              a.name,
              "角色 · " + a.role,
              "app",
              a.app,
              "退出应用",
            );
        } else
          content +=
            "<dl><dt>用户名</dt><dd>" +
            esc(me.username) +
            "</dd><dt>用户 ID</dt><dd>" +
            esc(uid) +
            '</dd></dl><a href="/account/security">管理登录方式 →</a>';
        return page(content + "</section>", 200, "account");
      }
      return page("页面不存在", 404);
    } catch (e) {
      const code = e instanceof Failure ? e.message : "unavailable";
      return page(
        {
          invalid_request: "请求无效或已过期",
          forbidden: "拒绝访问",
          invalid_credentials: "用户名或密码无效",
          invalid_password: "密码应为 6–18 个字符且两次输入一致",
          conflict:
            "用户名、应用标识、服务地址或回调已登记，请返回管理页检查。",
          rate_limited: "请求过多，请稍后再试",
        }[code] || "服务暂不可用",
        {
          invalid_request: 400,
          forbidden: 403,
          invalid_credentials: 403,
          invalid_password: 400,
          conflict: 409,
          rate_limited: 429,
          method: 405,
        }[code] || 503,
      );
    }
  },
};
