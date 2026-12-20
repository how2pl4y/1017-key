export const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");

const paths = {
  key: "M14 14a6 6 0 1 0-4-4L3 17v4h4v-3h3v-3l1-1 M16 8h.01",
  profile:
    "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
  security: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M8 12l3 3 5-6",
  apps: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  admin: "M4 5h16 M7 5v4 M17 5v4 M4 12h16 M7 12v4 M17 12v4 M4 19h16",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 15v2",
  arrow: "M4 12h16m-6-6 6 6-6 6",
};
export const icon = (name) =>
  `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const brand = `<span class="brand"><i>${icon("key")}</i><span>1017K 统一通行证</span></span>`;
export function layout(body, status, view, logout = "") {
  const result = view === "result";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>1017K 统一通行证</title><link rel="stylesheet" href="/key.css"><script src="/key.js" defer></script></head><body class="${view}"><header>${brand}${logout || '<span class="header-status">' + icon("lock") + " 账号与安全</span>"}</header><main>${result ? '<div class="symbol' + (status >= 400 ? " warning" : "") + '">' + icon(status >= 400 ? "lock" : "security") + "</div>" : ""}${body}</main><footer>1017K 统一通行证</footer><div id="toast" class="toast"><span class="toast-icon" aria-hidden="true"></span><div class="toast-body"><output aria-live="polite" aria-atomic="true"></output><a id="toast-reverify" href="/login?next=security" hidden>重新验证</a></div><button id="toast-dismiss" type="button" aria-label="关闭提示" hidden>×</button></div></body></html>`;
}
export function loginPanel({
  cancel,
  hidden,
  widget,
  button,
  newPasswordFields,
  href,
}) {
  return `<aside class="auth-intro"><div class="intro-mark" aria-hidden="true">${icon("key")}</div><h1>一个账号，<br>轻松连接所有应用</h1><p>使用你的统一通行证访问已授权的服务，并在同一处管理账号和登录方式。</p><div class="intro-security">${icon("security")}<div><b>安全登录</b><small>通行密钥的生物识别信息保留在你的设备上。</small></div></div></aside>
<section class="signin"><h2>登录 1017K 统一通行证</h2>${hidden}
<div class="auth-methods"><form action="/password" method="post" data-password-login>
<label>用户名<input name="username" autocomplete="username" maxlength="128" autocapitalize="none" spellcheck="false"></label>
<label>密码<input name="password" type="password" autocomplete="current-password" minlength="6" maxlength="36"></label>
${widget}<button type="submit" data-action="password-login">使用密码登录</button>
</form>
${button("login", icon("key") + "使用通行密钥登录")}</div>
<div class="rule">首次注册或恢复账号</div><div class="enrollment">
<label>邀请码或恢复密钥<input name="invite" type="password" placeholder="粘贴邀请码或恢复密钥" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="code-help"></label>
<p id="code-help">恢复账号时，输入最新的恢复密钥，再设置新密码或创建通行密钥。恢复成功后原登录凭据失效，所有旧会话结束。</p>
<details><summary>设置密码</summary>
<label>用户名（恢复账号可留空）<input name="register-username" autocomplete="username" maxlength="128" autocapitalize="none" spellcheck="false" placeholder="首次注册请填写指定用户名"></label>
${newPasswordFields}<p>密码长度为 6–18 个字符。</p>${button("password-register", "注册或重置密码")}</details>
<details class="passkey-registration" open><summary>创建通行密钥</summary>
<label>保存位置<select name="attachment"><option value="">由浏览器选择</option><option value="platform">此设备（Windows Hello 等）</option><option value="cross-platform">手机或外部安全密钥</option></select></label>
${button("register", "创建通行密钥" + icon("arrow"))}</details></div>${cancel}
${recoveryPanel(href)}</section>`;
}
export function recoveryPanel(href) {
  return `<div id="recovery-panel" class="recovery-card" hidden>
<div class="recovery-print-only recovery-print-brand">1017K 统一通行证<h2>账号恢复密钥</h2></div>
<p class="recovery-guidance">请将这把恢复密钥保存在安全的离线位置。离开页面后将无法再次查看完整密钥。</p>
<dl class="recovery-details"><div><dt>账号</dt><dd id="recovery-account"></dd></div><div><dt>生成时间</dt><dd><time id="recovery-created"></time></dd></div><div class="recovery-print-only"><dt>服务地址</dt><dd id="recovery-print-origin"></dd></div></dl>
<label for="recovery-code">恢复密钥</label><textarea id="recovery-code" rows="3" readonly autocomplete="off" autocapitalize="none" spellcheck="false"></textarea>
<p id="recovery-print-code" class="recovery-print-only"></p>
<div class="recovery-actions">
<button id="copy-recovery" type="button">复制恢复密钥</button>
<button id="print-recovery" type="button">打印</button>
<button id="download-recovery" type="button">下载 PDF</button>
</div>
<p class="recovery-print-only recovery-print-note">仅最新恢复密钥有效，请妥善保管。</p>
<p class="recovery-note">${icon("security")} 恢复密钥无有效期限。每个账号仅最新生成的一把密钥有效，成功恢复账号后须使用新生成的密钥。</p>
</div>
<a class="continue" hidden id="continue" href="${href}">已保存，继续</a>`;
}
export function portrait(name, hasAvatar) {
  return (
    '<span class="avatar"><span>' +
    escapeHtml(Array.from(name)[0]) +
    "</span>" +
    (hasAvatar ? '<img src="/account/avatar" alt="" hidden>' : "") +
    "</span>"
  );
}

export function accountHead(p, name, administrator = false, hasAvatar = false) {
  const sections = {
    profile: "个人资料",
    security: "安全设置",
    apps: "应用授权",
  };
  if (administrator) sections.admin = "服务管理";
  const current = p.split("/").pop();
  const active = Object.hasOwn(sections, current) ? current : "profile";
  return `<nav aria-label="账号设置"><div class="identity">${portrait(name, hasAvatar)}<b>@${escapeHtml(name)}</b></div>${Object.entries(
    sections,
  )
    .map(
      ([id, label]) =>
        `<a href="/account/${id}" ${active === id ? 'aria-current="page"' : ""}>${icon(id)}<span>${label}</span></a>`,
    )
    .join("")}</nav><section><h1>${sections[active]}</h1>`;
}
