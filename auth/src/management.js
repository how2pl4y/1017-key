import { accountsPanel } from "./accounts.js";
import { rand, hash, need, valid, sql } from "./common.js";
import {
  registerApp,
  updateApp,
  grantStatement,
  inviteUser,
} from "../admin.js";
import { escapeHtml as esc } from "./layout.js";

const field = (name, value) =>
  '<input type="hidden" name="' + name + '" value="' + esc(value) + '">';

export async function adminMutation(db, body, center, audit) {
  const q = sql(db);
  const { action, id } = body;
  if (action === "invite") return inviteUser(db, body.username, false, audit);
  if (action === "reorder") {
    need(
      Array.isArray(body.order) &&
        body.order.every(
          (id) => typeof id === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(id),
        ),
    );
    const registered = (await q("SELECT id FROM apps").all()).results;
    const ordered = new Set(body.order);
    need(
      ordered.size === body.order.length &&
        ordered.size === registered.length &&
        registered.every(({ id }) => ordered.has(id)),
      "conflict",
    );
    await db.batch([
      q("DELETE FROM app_order"),
      q(
        "INSERT INTO app_order(app,position) SELECT value,key FROM json_each(?)",
        JSON.stringify(body.order),
      ),
      audit("app.reorder"),
    ]);
    return;
  }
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
  if (action === "update") {
    return {
      app: await updateApp(db, body, center, audit("app.update:" + id)),
    };
  }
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

export async function adminPage(env, hidden, me, params) {
  const db = env.DB;
  const q = sql(db);
  const apps = (
    await q(
      "SELECT id,name,url,redirect,enabled FROM apps LEFT JOIN app_order ON app_order.app=apps.id ORDER BY app_order.position IS NULL,app_order.position,apps.id",
    ).all()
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
    '<div class="admin-actions"><details class="settings-group admin-invite"><summary>邀请用户</summary><p>创建用户名和一次性邀请码，用于注册账号。</p>' +
    form(
      "invite",
      '<label>用户名<input name="username" required maxlength="128" autocomplete="off"></label>',
      "创建邀请码",
    ) +
    "</details>" +
    (await accountsPanel(env, me, params, form, field, hidden)) +
    '<details class="settings-group admin-register"><summary>登记新服务</summary><p>登记 HTTPS 服务。配置业务端密钥和授权后即可启用。密钥留空时自动生成，仅显示一次。</p>' +
    form(
      "register",
      '<label>应用标识 APP_ID<input name="id" required maxlength="32" pattern="[a-z][a-z0-9\\-]{0,31}"></label>' +
        '<label>显示名称<input name="name" required maxlength="128"></label>' +
        '<label>正式服务地址<input name="url" type="url" required maxlength="2048" placeholder="https://service.example.com/"></label>' +
        '<label>精确回调地址<input name="redirect" type="url" required maxlength="2048" placeholder="https://service.example.com/auth/callback"></label>' +
        secretInput,
      "登记服务",
    );
  html +=
    '</details></div><h2 class="service-list-heading">已登记服务 <span class="count">' +
    apps.length +
    "</span></h2>";
  if (!apps.length) html += "<p>暂无服务。</p>";
  if (apps.length > 1)
    html +=
      '<p id="service-sort-help" class="service-sort-help">拖动排序手柄调整显示顺序，松开后自动保存。也可用上下方向键移动。</p>';
  html += "<div data-service-list>" + hidden;
  for (const app of apps) {
    const id = field("id", app.id);
    html +=
      '<article class="service" data-app-id="' +
      esc(app.id) +
      '"><div class="service-header">' +
      (apps.length > 1
        ? '<button type="button" class="service-sort-handle" data-sort-handle aria-label="调整 ' +
          esc(app.name) +
          ' 的排序" aria-describedby="service-sort-help" title="拖动排序"><span aria-hidden="true"></span></button>'
        : "") +
      "<div><h3><span data-app-name>" +
      esc(app.name) +
      "</span> <small>" +
      esc(app.id) +
      '</small></h3><span class="service-status' +
      (app.enabled ? " enabled" : "") +
      '">' +
      (app.enabled ? "已启用" : "已停用") +
      "</span></div>" +
      form(
        app.enabled ? "disable" : "enable",
        id,
        app.enabled ? "停用服务" : "启用服务",
      ) +
      "</div><dl><div><dt>正式服务地址</dt><dd data-app-url>" +
      esc(app.url) +
      "</dd></div><div><dt>精确回调地址</dt><dd data-app-redirect>" +
      esc(app.redirect) +
      '</dd></div></dl><details class="service-editor"><summary>编辑服务信息</summary><p>应用标识保持固定。更换域名时，回调地址将自动更新，该应用的登录会话将失效，请同步更新业务端 APP_ORIGIN。</p>' +
      form(
        "update",
        id +
          '<label>显示名称<input name="name" required maxlength="128" value="' +
          esc(app.name) +
          '"></label>' +
          '<label>正式服务地址<input name="url" type="url" required maxlength="2048" value="' +
          esc(app.url) +
          '"></label>',
        "保存服务信息",
      ) +
      "</details><details><summary>轮换应用密钥</summary><p>请输入新的随机密钥，旧密钥将立即失效。</p>" +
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
          esc(JSON.parse(grant.permissions).join(", ") || "无额外权限") +
          "</small></div>",
        "撤销授权",
      );
    }
    html +=
      '<details class="grant-editor"><summary>授予或更新用户权限</summary>' +
      form(
        "grant",
        id +
          `<div class="grant-search"><label>已有用户名<input name="username" required maxlength="128" autocomplete="off" spellcheck="false" placeholder="输入用户名搜索" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="names-${esc(app.id)}"></label><div id="names-${esc(app.id)}" role="listbox" aria-label="匹配的用户名" hidden></div><small role="status"></small></div>` +
          '<label>应用角色<input name="role" required maxlength="64" value="user"></label>' +
          '<label>应用权限（逗号分隔）<input name="permissions" placeholder="user"></label>',
        "授予或更新权限",
      ) +
      "</details></article>";
  }
  return html + "</div>";
}
