import { rand, hash, need, valid, sql } from "./common.js";
import { registerApp, grantStatement, inviteUser } from "../admin.js";
import { escapeHtml as esc } from "./layout.js";

const field = (name, value) =>
  '<input type="hidden" name="' + name + '" value="' + esc(value) + '">';

export async function adminMutation(db, body, center, audit) {
  const q = sql(db);
  const { action, id } = body;
  if (action === "invite") return inviteUser(db, body.username, false, audit);
  need(typeof id === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(id));
  if (action === "register") {
    need(typeof body.secret === "string");
    const generated = body.secret === "";
    const secret = generated ? rand() : body.secret;
    await registerApp(db, body, secret, center, audit("app.register:" + id));
    if (!generated) return;
    return { secret };
  }
  need(await q("SELECT id FROM apps WHERE id=?", id).first());
  let statements;
  if (action === "enable" || action === "disable") {
    statements = [
      q(
        "UPDATE apps SET enabled=? WHERE id=?",
        action === "enable" ? 1 : 0,
        id,
      ),
    ];
    if (action === "disable") {
      for (const table of ["codes", "sessions", "exits"])
        statements.push(q("DELETE FROM " + table + " WHERE app=?", id));
    }
  } else if (action === "grant" || action === "revoke") {
    need(
      typeof body.username === "string" &&
        body.username.length > 0 &&
        body.username.length <= 128,
    );
    const user = need(
      await q(
        "SELECT id,enabled FROM users WHERE username=?",
        body.username,
      ).first(),
    );
    if (action === "grant") {
      need(user.enabled, "forbidden");
      statements = [
        grantStatement(db, user.id, id, body.role, body.permissions),
      ];
    } else {
      statements = [q("DELETE FROM grants WHERE uid=? AND app=?", user.id, id)];
      for (const table of ["codes", "sessions", "exits"])
        statements.push(
          q(
            "DELETE FROM " +
              table +
              " WHERE app=? AND master IN (SELECT hash FROM masters WHERE uid=?)",
            id,
            user.id,
          ),
        );
    }
    statements.push(audit("app." + action + ":" + id + ":" + user.id));
    await db.batch(statements);
    return;
  } else if (action === "rotate") {
    // Replacement is explicit. The operator supplies a new 32-byte secret.
    need(valid(body.secret));
    statements = [
      q("UPDATE apps SET digest=? WHERE id=?", await hash(body.secret), id),
    ];
  } else need(false);
  await db.batch([...statements, audit("app." + action + ":" + id)]);
}

export async function adminPage(db, hidden) {
  const q = sql(db);
  const apps = (
    await q("SELECT id,name,url,redirect,enabled FROM apps ORDER BY id").all()
  ).results;
  const grants = (
    await q(
      "SELECT g.app,u.username,g.role,g.permissions FROM grants g JOIN users u ON u.id=g.uid ORDER BY u.username",
    ).all()
  ).results;
  const form = (action, fields, label) =>
    '<form data-admin method="post" action="/account/admin">' +
    hidden +
    field("action", action) +
    fields +
    '<button type="submit">' +
    label +
    "</button></form>";
  const secretInput =
    '<label>应用密钥 APP_SECRET<input name="secret" type="password" pattern="[A-Za-z0-9_\\-]{43}" autocomplete="new-password" spellcheck="false"></label>';
  let html =
    '<h2>邀请用户</h2><p>创建新的用户名，用户使用一次性邀请码注册密码或通行密钥。</p><div class="settings-group">' +
    form(
      "invite",
      '<label>用户名<input name="username" required maxlength="128" autocomplete="off"></label>',
      "创建邀请码",
    ) +
    '</div><h2 class="service-list-heading">登记新服务</h2><p>使用正式 HTTPS 域名。新服务登记后默认为停用，配置业务端密钥并授权后可启用。密钥留空时由1017K 统一通行证生成并仅显示一次。</p><div class="settings-group">' +
    form(
      "register",
      '<label>应用标识 APP_ID<input name="id" required maxlength="32" pattern="[a-z][a-z0-9\\-]{0,31}"></label>' +
        '<label>显示名称<input name="name" required maxlength="128"></label>' +
        '<label>正式服务地址<input name="url" type="url" required maxlength="2048" placeholder="https://service.example.com/"></label>' +
        '<label>精确回调地址<input name="redirect" type="url" required maxlength="2048" placeholder="https://service.example.com/auth/callback"></label>' +
        secretInput,
      "登记服务",
    );
  html += '</div><h2 class="service-list-heading">已登记服务</h2>';
  if (!apps.length) html += "<p>暂无服务。</p>";
  for (const app of apps) {
    const id = field("id", app.id);
    html +=
      '<article class="service"><h3>' +
      esc(app.name) +
      " <small>" +
      esc(app.id) +
      " · " +
      (app.enabled ? "已启用" : "已停用") +
      "</small></h3><dl><dt>正式服务地址</dt><dd>" +
      esc(app.url) +
      "</dd><dt>精确回调地址</dt><dd>" +
      esc(app.redirect) +
      "</dd></dl>" +
      form(
        app.enabled ? "disable" : "enable",
        id,
        app.enabled ? "停用服务" : "启用服务",
      ) +
      "<details><summary>轮换应用密钥</summary><p>请输入新的随机密钥，旧密钥将立即失效。</p>" +
      form(
        "rotate",
        id + secretInput.replace('name="secret"', 'name="secret" required'),
        "确认轮换密钥",
      ) +
      "</details><h4>用户授权</h4>";
    for (const grant of grants.filter((g) => g.app === app.id)) {
      html += form(
        "revoke",
        id +
          field("username", grant.username) +
          "<div><b>@" +
          esc(grant.username) +
          "</b><small>" +
          esc(grant.role) +
          " · " +
          esc(JSON.parse(grant.permissions).join(", ")) +
          "</small></div>",
        "撤销授权",
      );
    }
    html +=
      form(
        "grant",
        id +
          '<label>已有用户名<input name="username" required maxlength="128"></label>' +
          '<label>应用角色<input name="role" required maxlength="64" value="member"></label>' +
          '<label>应用权限（逗号分隔）<input name="permissions" placeholder="read,write"></label>',
        "授予或更新权限",
      ) + "</article>";
  }
  return html;
}
