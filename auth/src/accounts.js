import { setUserEnabled } from "../admin.js";
import { hash, need, now, sql, valid } from "./common.js";
import { createPassword, validPassword, validUsername } from "./password.js";
import { generateRecoveryKey } from "./recovery.js";
import { avatarVersion, removeAvatar } from "./avatar.js";
import { escapeHtml as esc, portrait } from "./layout.js";

export async function otherAccount(db, me, uid) {
  need(me?.administrator && valid(uid) && uid !== me.uid, "forbidden");
  return need(
    await sql(db)(
      "SELECT id,username,enabled FROM users WHERE id=?",
      uid,
    ).first(),
    "conflict",
  );
}

export async function changeAccount(env, me, body, audit) {
  const { action, uid } = body;
  const db = env.DB,
    q = sql(db);
  const user = await otherAccount(db, me, uid);
  const log = audit(me.uid, action + ":" + uid);
  const clearInvite = q("DELETE FROM invites WHERE uid=?", uid);
  if (action === "user.disable" || action === "user.enable") {
    await setUserEnabled(db, uid, action === "user.enable", log);
  } else if (action === "user.rename") {
    need(validUsername(body.name));
    try {
      await db.batch([
        q("UPDATE users SET username=? WHERE id=?", body.name, uid),
        log,
      ]);
    } catch (e) {
      if (String(e.message).includes("UNIQUE constraint failed"))
        need(false, "conflict");
      throw e;
    }
  } else if (action === "user.password") {
    need(
      validPassword(body.password) && body.password === body.confirm,
      "invalid_password",
    );
    const verifier = await createPassword(body.password, env.PASSWORD_PEPPER);
    await db.batch([
      q(
        "INSERT INTO passwords(uid,verifier) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET verifier=excluded.verifier",
        uid,
        verifier,
      ),
      clearInvite,
      q("DELETE FROM masters WHERE uid=?", uid),
      log,
    ]);
  } else if (action === "user.recovery") {
    const recovery = generateRecoveryKey();
    await db.batch([
      q(
        "INSERT INTO recovery(hash,uid,generated_at) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET hash=excluded.hash,generated_at=excluded.generated_at",
        await hash(recovery),
        uid,
        now(),
      ),
      clearInvite,
      log,
    ]);
    return { recovery, username: user.username };
  } else if (action === "user.avatarRemove") {
    await removeAvatar(env.AVATARS, uid);
    await log.run();
  } else if (action === "user.delete") {
    need(body.confirm === user.username, "conflict");
    const result = await db.batch([
      ...["masters", "keys", "grants", "invites", "recovery"].map((table) =>
        q(
          "DELETE FROM " +
            table +
            " WHERE uid=(SELECT id FROM users WHERE id=? AND username=?)",
          uid,
          body.confirm,
        ),
      ),
      q(
        "DELETE FROM users WHERE id=? AND username=? RETURNING id",
        uid,
        body.confirm,
      ),
      log,
    ]);
    need(result.at(-2).results[0]?.id === uid, "conflict");
    await removeAvatar(env.AVATARS, uid);
    return { next: "/account/admin#accounts" };
  } else need(false);
  return { next: "/account/admin?uid=" + uid + "#accounts" };
}

export async function accountsPanel(env, me, params, form, field, hidden) {
  const q = sql(env.DB);
  const search = (params.get("q") || "").slice(0, 128);
  const offset = Math.max(
    0,
    Math.min(10000000, parseInt(params.get("offset"), 10) || 0),
  );
  const link =
    "/account/admin?q=" + encodeURIComponent(search) + "&amp;offset=";
  const back = link + offset + "#accounts";
  let html =
    '<details class="settings-group accounts" id="accounts"' +
    (params.has("q") || params.has("uid") || params.has("offset")
      ? " open"
      : "") +
    "><summary>账号管理</summary>";
  if (!params.has("uid")) {
    const rows = (
      await q(
        "SELECT id,username,enabled FROM users WHERE id<>? AND instr(lower(username),lower(?))>0 ORDER BY username COLLATE NOCASE,id LIMIT 11 OFFSET ?",
        me.uid,
        search,
        offset,
      ).all()
    ).results;
    html +=
      '<form data-account-search method="get" action="/account/admin#accounts"><label>搜索其他用户<input name="q" type="search" maxlength="128" placeholder="输入全部或部分用户名" value="' +
      esc(search) +
      '"></label><button>搜索</button></form>';
    if (!rows.length) html += "<p>没有匹配的账号。</p>";
    for (const row of rows.slice(0, 10)) {
      html +=
        '<a class="account-row" href="' +
        link +
        offset +
        "&amp;uid=" +
        encodeURIComponent(row.id) +
        '#accounts"><b>@' +
        esc(row.username) +
        "</b><span>" +
        (row.enabled ? "" : "已禁用 · ") +
        "管理 ›</span></a>";
    }
    if (offset)
      html +=
        '<a href="' +
        link +
        Math.max(0, offset - 10) +
        '#accounts">上一页</a> ';
    if (rows.length > 10)
      html += '<a href="' + link + (offset + 10) + '#accounts">下一页</a>';
    return html + "</details>";
  }
  const user = await otherAccount(env.DB, me, params.get("uid"));
  const uid = user.id,
    name = esc(user.username);
  const avatar = !!(await avatarVersion(env.AVATARS, uid));
  const imagePath = "/account/admin/avatar?uid=" + uid;
  const edit = (action, fields, label) =>
    form("user." + action, field("uid", uid) + fields, label);
  html +=
    '<a href="' +
    back +
    '">‹ 返回账号列表</a><div class="account-row">' +
    portrait(user.username, avatar, imagePath) +
    "<b>@" +
    name +
    '</b><span class="service-status' +
    (user.enabled ? ' enabled">已启用' : '">已禁用') +
    "</span></div>";
  html += user.enabled
    ? edit(
        "disable",
        "<div><b>账号状态</b><small>禁用后立即注销所有设备，保留原有应用授权。</small></div>",
        "禁用用户",
      )
    : edit(
        "enable",
        "<div><b>账号状态</b><small>启用后可重新登录，继续使用原有应用授权。</small></div>",
        "启用用户",
      );
  if (me.recent <= now() - 300)
    html +=
      '<p>变更账号状态、重置密码、恢复密钥或删除用户前，请先<a href="/login?next=admin&amp;uid=' +
      uid +
      '">重新验证身份</a>。</p>';
  html += edit(
    "rename",
    '<label>账号名<input name="name" required maxlength="128" autocomplete="off" value="' +
      name +
      '"></label>',
    "保存账号名",
  );
  html +=
    '<form data-avatar method="post" action="' +
    imagePath +
    '">' +
    hidden +
    '<label>更换头像<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp" required><small>PNG、JPG 或 WebP，最大 20 MB，自动压缩。</small></label><button>上传头像</button></form>';
  if (avatar) html += edit("avatarRemove", "", "移除头像");
  html +=
    "<details><summary>重置密码</summary><p>重置后该账号的所有设备将退出登录，未使用的邀请码失效。通行密钥和恢复密钥保留。</p>" +
    edit(
      "password",
      '<label>新密码<input type="password" name="password" autocomplete="new-password" required maxlength="36" placeholder="6–18 个字符"></label><label>确认新密码<input type="password" name="confirm" autocomplete="new-password" required maxlength="36"></label>',
      "确认重置密码",
    ) +
    "</details>";
  html +=
    "<details><summary>重置恢复密钥</summary><p>旧密钥和未使用的邀请码将立即失效。新密钥仅显示一次，请安全交付给该用户。</p>" +
    edit("recovery", "", "生成新恢复密钥") +
    "</details>";
  html +=
    '<details class="account-delete"><summary>删除用户</summary><p>将永久删除账号、头像、登录凭据及全部应用授权。此操作无法撤销。</p>' +
    edit(
      "delete",
      "<label>输入账号名 " +
        name +
        ' 确认删除<input name="confirm" required autocomplete="off" maxlength="128"></label>',
      "永久删除用户",
    ) +
    "</details>";
  return html + "</details>";
}
