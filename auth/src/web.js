import { otherAccount, changeAccount } from "./accounts.js";
import styles from "./assets/style.txt";
import {
  layout,
  accountHead,
  loginPanel,
  passwordField,
  portrait,
  icon,
  recoveryPanel,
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
import script from "./assets/browser.txt";
import recoveryPdfScript from "./assets/recovery-pdf.txt";
import {
  createPassword,
  verifyPassword,
  validPassword,
  validUsername,
} from "./password.js";
import { localTurnstileOff, verifyTurnstile } from "./turnstile.js";
import { adminPage, adminMutation } from "./management.js";
import { enrollmentKey, generateRecoveryKey } from "./recovery.js";
import {
  avatarVersion,
  readAvatar,
  writeAvatar,
  removeAvatar,
} from "./avatar.js";
const K = "__Host-1017k",
  C = "__Host-c",
  ck = (k, v = "", age = 0) =>
    k + "=" + v + "; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=" + age;
const ticketValid = (source) =>
  source === "recovery" ? "i.generated_at>0" : "i.exp>unixepoch()";
export default {
  async scheduled(_, env) {
    for (const table of [
      "codes",
      "sessions",
      "exits",
      "challenges",
      "invites",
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
    if ((r.method === "GET" || r.method === "HEAD") &&
        new URL(r.url).pathname === "/.well-known/assetlinks.json") {
      const associations = [
        {
          "relation": ["delegate_permission/common.get_login_creds"],
          "target": {
            "namespace": "android_app",
            "package_name": "io.github.how2pl4y.echo1017",
            "sha256_cert_fingerprints": ["FC:F5:EB:C5:53:49:CA:EC:F3:62:BA:75:1B:C3:AE:E5:44:72:2D:C6:E4:35:6B:48:C6:9C:98:50:30:84:02:8B"]
          }
        }
      ];
      return new Response(r.method === "HEAD" ? null : JSON.stringify(associations), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const turn = env.TURNSTILE === "on",
      headers = new Headers({
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; script-src 'self'" +
          (turn
            ? " https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com"
            : ""),
      });
    function page(body, status = 200, view = "result", logout = "") {
      headers.set("Content-Type", "text/html;charset=utf-8");
      return new Response(layout(body, status, view, logout), {
        headers,
        status,
      });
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
        return new Response(script + "\n" + recoveryPdfScript, { headers });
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
        need(!post, "csrf_expired");
        seed = rand();
      }
      if (!post) headers.append("Set-Cookie", ck(C, seed, 3600));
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
      const audit = (uid, event) =>
        q(
          "INSERT INTO audit(uid,event,exp) VALUES(?,?,?)",
          uid,
          event,
          t + 86400 * Number(env.AUDIT_DAYS),
        );
      if (p === "/account/avatar" || p === "/account/admin/avatar") {
        need(me, "forbidden");
        const managed = p === "/account/admin/avatar";
        need(Q.size === (managed ? 1 : 0));
        const uid = managed
          ? (await otherAccount(db, me, Q.get("uid"))).id
          : me.uid;
        if (post) {
          need(r.headers.get("origin") === origin, "forbidden");
          need(r.headers.get("x-csrf-token") === csrf, "csrf_expired");
          await writeAvatar(env.AVATARS, uid, r);
          if (managed) {
            await audit(me.uid, "user.avatar:" + uid).run();
            return go("/account/admin?uid=" + uid + "#accounts");
          }
          return go("/account/profile");
        }
        const image = await readAvatar(env.AVATARS, uid);
        if (!image) return new Response(null, { headers, status: 404 });
        headers.set("Content-Type", image.type);
        return new Response(image.bytes, { headers });
      }
      let body = {};
      if (post) {
        need(r.headers.get("origin") === origin, "forbidden");
        body =
          r.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
          "application/json"
            ? await r.json()
            : Object.fromEntries(await r.formData());
        need(body?.csrf === csrf, "csrf_expired");
      }
      if (p === "/account/avatar/remove") {
        need(post, "method");
        need(me, "forbidden");
        await removeAvatar(env.AVATARS, me.uid);
        return go("/account/profile");
      }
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
        const normalized = need(enrollmentKey(code), "invalid_enrollment_code"),
          source = normalized.source,
          digest = await hash(normalized.code);
        const user = need(
          await one(
            "SELECT i.uid,u.username FROM " +
              source +
              " i JOIN users u ON i.uid=u.id WHERE i.hash=? AND u.enabled=1 AND " +
              ticketValid(source),
            digest,
          ),
          "invalid_enrollment_code",
        );
        return { ...user, source, digest };
      }
      async function replacement(proof, ...params) {
        const recovery = generateRecoveryKey(),
          recoveryHash = await hash(recovery),
          generatedAt = now();
        // A missing proof or a hash collision aborts the entire batch.
        return {
          recovery,
          generatedAt,
          statements: [
            q(
              "INSERT INTO recovery(hash,uid,generated_at) VALUES(?,(" +
                proof +
                " AND NOT EXISTS(SELECT 1 FROM recovery WHERE hash=?)),?) ON CONFLICT(uid) DO UPDATE SET hash=excluded.hash,generated_at=excluded.generated_at",
              recoveryHash,
              ...params,
              recoveryHash,
              generatedAt,
            ),
          ],
        };
      }
      async function enroll(uid, source, digest, credential) {
        need(["invites", "recovery"].includes(source));
        const { username } = need(
          await one("SELECT username FROM users WHERE id=? AND enabled=1", uid),
          "forbidden",
        );
        const {
          recovery,
          generatedAt,
          statements: keyStatements,
        } = await replacement(
          "SELECT i.uid FROM " +
            source +
            " i JOIN users u ON u.id=i.uid WHERE i.hash=? AND i.uid=? AND u.enabled=1 AND " +
            ticketValid(source),
          digest,
          uid,
        );
        // Claim the invitation or latest recovery key in the same transaction
        // as revoking sessions and installing the new credential.
        const statements = [
          ...keyStatements,
          q("DELETE FROM masters WHERE uid=?", uid),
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
            need(false, "invalid_enrollment_code");
          throw error;
        }
        return json({ recovery, username, generatedAt });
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
      const requireRecent = () =>
        need(me && me.recent > t - 300, "reauth_required");
      if (p === "/account/recovery") {
        need(post, "method");
        requireRecent();
        await checkTurnstile("security");
        const { recovery, generatedAt, statements } = await replacement(
          "SELECT m.uid FROM masters m JOIN users u ON u.id=m.uid WHERE m.hash=? AND m.uid=? AND m.exp>unixepoch() AND m.recent>unixepoch()-300 AND u.enabled=1",
          master,
          me.uid,
        );
        try {
          await db.batch([...statements, audit(me.uid, "recovery.rotate")]);
        } catch (error) {
          if (
            String(error.message).includes(
              "NOT NULL constraint failed: recovery.uid",
            )
          )
            need(false, "reauth_required");
          throw error;
        }
        return json({ recovery, username: me.username, generatedAt });
      }
      const logoutForm = form("/account/logout", "退出登录");
      const newPasswordFields =
        passwordField("new-password", "新密码", "new-password", "6–18 个字符") +
        passwordField(
          "confirm-password",
          "确认密码",
          "new-password",
          "再次输入密码",
        );
      function login(next, appName = "") {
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
            appName,
            username: me?.username || "",
            reverify: !!me && (next === "/account/security" || next.startsWith("/account/admin?")),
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
          return login("/resume?t=" + ticket, app.name);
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
      if (p === "/account/logout") {
        need(post, "method");
        if (me)
          await db.batch([
            q(
              "INSERT INTO audit(uid,event,exp) SELECT uid,'logout',? FROM masters WHERE hash=? AND uid=?",
              t + 86400 * Number(env.AUDIT_DAYS),
              master,
              me.uid,
            ),
            q("DELETE FROM masters WHERE hash=? AND uid=?", master, me.uid),
          ]);
        headers.append("Set-Cookie", ck(K));
        return go("/account");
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
        if (action === "password-change") requireRecent();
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
            (ticket.source === "recovery" &&
              (body.username === undefined || body.username === "")) ||
              (validUsername(body.username) &&
                body.username === ticket.username),
            "enrollment_username",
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
        if (action === "add") requireRecent();
        await checkTurnstile(
          action === "add" ? "security" : action === "all" ? "logout" : "auth",
        );
        let uid, source, digest;
        if (action === "register") {
          ({ uid, source, digest } = await inviteTicket(body.invite));
        }
        if (action === "add") {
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
              rpName: "1017K 统一通行证",
              rpID,
              userID: bytes(uid),
              userName: owner.username,
              userDisplayName: "@" + owner.username,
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
            "challenge_expired",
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
            need(me?.uid === uid, "forbidden");
            requireRecent();
            await start(uid, true, [insert]);
            return json({ next: "/account/security" });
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
      if (p === "/login")
        return login(
          me?.administrator && Q.get("next") === "admin" && valid(Q.get("uid"))
            ? "/account/admin?uid=" + Q.get("uid") + "#accounts"
            : Q.get("next") === "security" ? "/account/security" : "/account",
        );
      if (p === "/account/admin/usernames") {
        need(me?.administrator, "forbidden");
        need(!post, "method");
        const term = Q.get("q")?.trim();
        need(term && term.length <= 128);
        const { results } = await q(
          "SELECT username FROM users WHERE enabled=1 AND instr(lower(username), lower(?1))>0 ORDER BY username=?1 DESC, instr(lower(username), lower(?1)), username COLLATE NOCASE, id LIMIT 10",
          term,
        ).all();
        return json(results.map(({ username }) => username));
      }
      if (p === "/account/admin") {
        if (!me && !post) return login(p);
        need(me?.administrator, "forbidden");
        if (post) {
          if (
            typeof body.action === "string" &&
            body.action.startsWith("user.")
          ) {
            if (
              ["user.password", "user.recovery", "user.delete", "user.enable", "user.disable"].includes(
                body.action,
              )
            )
              requireRecent();
            if (body.action === "user.password")
              await limit(db, "password:write:" + ip, 12, 60);
            return json(await changeAccount(env, me, body, audit));
          }
          const result = await adminMutation(db, body, origin, (event) =>
            audit(me.uid, event),
          );
          if (result?.secret || result?.invite) return json(result);
          if (result?.app) return json({ next: p, app: result.app });
          return go(p);
        }
        return page(
          accountHead(
            p,
            me.username,
            true,
            !!(await avatarVersion(env.AVATARS, me.uid)),
          ) +
            (await adminPage(env, hidden, me, Q)) +
            "</section>",
          200,
          "account",
          logoutForm,
        );
      }
      if (p === "/account/devices" && !post)
        return go("/account/security#devices");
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
        if (!me) {
          need(!post, "forbidden");
          return login(p);
        }
        const uid = me.uid;
        if (post) {
          // Application authorizations are read-only for ordinary accounts.
          if (p === "/account/apps" || Object.hasOwn(body, "app")) {
            need(
              p === "/account/apps" &&
                me.administrator &&
                typeof body.app === "string" &&
                /^[a-z][a-z0-9-]{0,31}$/.test(body.app),
              "forbidden",
            );
            await run(
              "DELETE FROM sessions WHERE app=? AND master IN (SELECT hash FROM masters WHERE uid=?)",
              body.app,
              uid,
            );
            return go(p);
          }
          if (body.device) {
            await run(
              "DELETE FROM masters WHERE uid=? AND device=?",
              uid,
              body.device,
            );
            return go("/account/security#devices");
          } else {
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
          return go(p === "/account/devices" ? "/account/security#devices" : p);
        }
        const avatar = !!(await avatarVersion(env.AVATARS, uid));
        let content = accountHead(p, me.username, !!me.administrator, avatar);
        const list = async (query) => (await q(query, uid).all()).results;
        const rowDetails = (title, note) =>
          "<div><b>" +
          esc(title) +
          "</b><small>" +
          esc(note) +
          "</small></div>";
        const row = (title, note, key, value, label) =>
          form(
            p,
            label,
            rowDetails(title, note) +
              '<input type=hidden name="' +
              key +
              '" value="' +
              esc(value) +
              '">',
          );
        if (p.endsWith("security")) {
          const keys = await list("SELECT id FROM keys WHERE uid=?");
          const verified = me.recent > t - 300;
          content +=
            hidden +
            '<div class="verification-card">' +
            icon("security") +
            '<div><b id="verification-status" data-remaining="' +
            Math.max(0, me.recent + 300 - t) +
            '">' +
            (verified ? "身份验证有效" : "需要重新验证身份") +
            '</b><small>修改登录方式或恢复密钥前，请确认你的身份。</small></div><a href="/login?next=security">重新验证</a></div>' +
            '<div class="security-shortcuts" aria-label="安全设置快捷入口"><a href="#password-method">密码</a><a href="#passkeys">通行密钥</a><a href="#recovery-key">恢复密钥</a><a href="#devices">设备管理</a></div>' +
            widget("security") +
            '<h2 id="password-method">用户名密码</h2><div class="settings-group"><div class="settings-status"><b>' +
            (me.hasPassword ? "已设置密码" : "尚未设置密码") +
            '</b><small>用于通过用户名和密码登录。</small></div><details class="settings-editor" id="password-editor"><summary>' +
            (me.hasPassword ? "修改登录密码" : "设置登录密码") +
            "</summary><p>设置新密码后将退出其他设备。</p>" +
            newPasswordFields +
            button(
              "password-change",
              me.hasPassword ? "更新密码" : "设置密码",
            ) +
            '</details></div><h2 id="passkeys">通行密钥</h2><div class="settings-group"><div class="settings-action"><div class="settings-status"><b>' +
            (keys.length
              ? "已添加 " + keys.length + " 个通行密钥"
              : "尚未添加通行密钥") +
            "</b><small>使用指纹、面容、PIN 或安全密钥登录。</small></div>" +
            button("add", "添加通行密钥") +
            "</div>";
          for (const k of keys)
            content +=
              keys.length === 1 && !me.hasPassword
                ? "<p>添加另一种登录方式后，即可移除此通行密钥。</p>"
                : row("通行密钥", k.id.slice(0, 8), "key", k.id, "移除");
          const generated = await one(
            "SELECT generated_at FROM recovery WHERE uid=? AND generated_at>0",
            uid,
          );
          const generatedTime =
            generated && new Date(generated.generated_at * 1000).toISOString();
          content +=
            '</div><h2 id="recovery-key">恢复密钥</h2><div class="settings-group"><div class="settings-action"><div><dl><dt>上一次生成时间</dt><dd>' +
            (generatedTime
              ? '<time datetime="' +
                generatedTime +
                '">' +
                generatedTime.slice(0, 19).replace("T", " ") +
                " UTC</time>"
              : "尚未生成") +
            "</dd></dl><small>仅最新生成的密钥有效，无有效期限。</small></div>" +
            button("recovery-generate", "生成新的恢复密钥") +
            "</div></div>" +
            recoveryPanel("/account/security");
          content +=
            '<h2 id="devices">设备管理</h2><p>注销后，该设备上的应用会在下一次校验时要求重新登录。</p><div class="settings-group device-list">';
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
          content += "</div>";
        } else if (p.endsWith("apps")) {
          const apps = await list(
            "SELECT grants.app,role,permissions,name,enabled,url FROM grants JOIN apps ON apps.id=grants.app LEFT JOIN app_order ON app_order.app=apps.id WHERE uid=? ORDER BY app_order.position IS NULL,app_order.position,apps.id",
          );
          content +=
            "<p>" +
            (apps.length
              ? me.administrator
                ? "退出应用会结束该应用在所有设备上的会话，保留访问权限。"
                : "查看管理员已授予你的应用、角色和权限。"
              : "暂无已授权应用。") +
            "</p>";
          if (apps.length) content += '<div class="settings-group app-list">';
          else
            content +=
              '<div class="settings-group empty-state">' +
              icon("apps") +
              "<b>等待管理员授权</b></div>";
          for (const a of apps) {
            const permissions = JSON.parse(a.permissions);
            const note =
              "角色 · " +
              a.role +
              "　权限 · " +
              (permissions.length ? permissions.join(", ") : "无");
            const details =
              '<div class="app-info"><span class="app-mark">' +
              icon("apps") +
              "</span><div><b>" +
              esc(a.name) +
              "</b><small>" +
              esc(note) +
              '</small><span class="service-status' +
              (a.enabled ? " enabled" : "") +
              '">' +
              (a.enabled ? "已启用" : "已停用") +
              "</span></div></div>";
            const launch = a.enabled
              ? '<a class="app-launch" href="' +
                esc(a.url) +
                '" aria-label="打开 ' +
                esc(a.name) +
                '">打开应用 ' +
                icon("arrow") +
                "</a>"
              : "";
            content += me.administrator
              ? form(
                  p,
                  "退出应用",
                  details +
                    launch +
                    '<input type="hidden" name="app" value="' +
                    esc(a.app) +
                    '">',
                )
              : '<div class="app-authorization">' + details + launch + "</div>";
          }
          if (apps.length) content += "</div>";
        } else
          content +=
            '<div class="settings-group profile-card"><div class="profile-summary">' +
            portrait(me.username, avatar) +
            "<dl><dt>用户名</dt><dd>@" +
            esc(me.username) +
            "</dd></dl></div>" +
            '<form data-avatar method="post" action="/account/avatar" enctype="multipart/form-data">' +
            hidden +
            '<label>更换头像<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp" required aria-describedby="avatar-help"><small id="avatar-help">支持 PNG、JPG、WebP（最大 20 MB），上传时自动压缩。</small></label>' +
            '<button type="submit">上传头像</button></form>' +
            (avatar ? form("/account/avatar/remove", "删除头像") : "") +
            "</div>" +
            '<a class="profile-security" href="/account/security">' +
            icon("security") +
            "<div><b>安全设置</b><small>密码、通行密钥、恢复密钥和已登录设备</small></div>" +
            icon("arrow") +
            "</a>";
        return page(content + "</section>", 200, "account", logoutForm);
      }
      return page("页面不存在", 404);
    } catch (e) {
      const code = e instanceof Failure ? e.message : "unavailable";
      const status =
        {
          invalid_request: 400,
          challenge_expired: 400,
          forbidden: 403,
          csrf_expired: 403,
          reauth_required: 403,
          invalid_enrollment_code: 403,
          enrollment_username: 403,
          turnstile_invalid: 403,
          turnstile_expired: 403,
          turnstile_mismatch: 403,
          invalid_credentials: 403,
          invalid_password: 400,
          avatar_type: 415,
          avatar_size: 413,
          conflict: 409,
          rate_limited: 429,
          method: 405,
        }[code] || 503;
      if (
        r.method === "POST" &&
        ["/begin", "/finish", "/password", "/account/recovery"].includes(
          new URL(r.url).pathname,
        )
      )
        return Response.json({ error: code }, { headers, status });
      return page(
        {
          invalid_request: "请求无效或已过期",
          forbidden: "拒绝访问",
          csrf_expired: "页面已失效，请刷新后重试",
          reauth_required: "请重新验证身份",
          invalid_credentials: "用户名或密码无效",
          invalid_password: "密码应为 6–18 个字符且两次输入一致",
          avatar_type: "请选择 PNG、JPG 或 WebP 图片",
          avatar_size: "压缩后的头像不能超过 128 KB",
          conflict:
            "用户名、应用标识、服务地址或回调已登记，请返回管理页检查。",
          rate_limited: "请求过多，请稍后再试",
        }[code] || "服务暂不可用",
        status,
      );
    }
  },
};
