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
const skeletonLine = (size = "") =>
  `<span class="skeleton-block skeleton-line ${size}"></span>`;
const skeletonHeading = `<div class="skeleton-heading">${skeletonLine("skeleton-title")}${skeletonLine("skeleton-medium")}</div>`;
const skeletonRow = `<div class="skeleton-row"><span class="skeleton-block skeleton-icon"></span><div>${skeletonLine("skeleton-medium")}${skeletonLine("skeleton-short")}</div><span class="skeleton-block skeleton-action"></span></div>`;
const skeletonCard = (content) => `<div class="skeleton-card">${content}</div>`;
const skeletonService = skeletonCard(
  `${skeletonRow}<div class="skeleton-columns"><div>${skeletonLine("skeleton-short")}${skeletonLine()}</div><div>${skeletonLine("skeleton-short")}${skeletonLine()}</div></div>${skeletonLine("skeleton-medium")}${skeletonLine("skeleton-short")}`,
);
const skeletonViews = {
  profile:
    skeletonHeading +
    skeletonCard(
      `<div class="skeleton-row"><span class="skeleton-block skeleton-avatar"></span><div>${skeletonLine("skeleton-medium")}${skeletonLine("skeleton-short")}</div></div>${skeletonLine()}${skeletonLine("skeleton-medium")}`,
    ),
  security:
    skeletonHeading +
    skeletonCard(skeletonRow) +
    skeletonCard(skeletonRow.repeat(2)) +
    skeletonCard(skeletonRow),
  apps: skeletonHeading + skeletonCard(skeletonRow.repeat(3)),
  admin:
    skeletonHeading +
    skeletonCard(skeletonLine("skeleton-medium")) +
    skeletonCard(skeletonLine("skeleton-medium")) +
    skeletonService.repeat(2),
  login: skeletonCard(
    `${skeletonHeading}${skeletonLine("skeleton-short")}<span class="skeleton-block skeleton-field"></span>${skeletonLine("skeleton-short")}<span class="skeleton-block skeleton-field"></span><span class="skeleton-block skeleton-field"></span>`,
  ),
  result: skeletonCard(
    `<span class="skeleton-block skeleton-avatar"></span>${skeletonLine("skeleton-title")}${skeletonLine()}${skeletonLine("skeleton-medium")}`,
  ),
};
const pageSkeletonTemplate = `<template id="page-skeleton-template"><div class="page-skeleton" role="status"><span class="skeleton-announcement">正在加载页面…</span>${Object.entries(
  skeletonViews,
)
  .map(
    ([view, content]) =>
      `<div data-skeleton-view="${view}" aria-hidden="true" hidden>${content}</div>`,
  )
  .join("")}</div></template>`;
export function layout(body, status, view, logout = "") {
  const result = view === "result";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>1017K 统一通行证</title><link rel="stylesheet" href="/key.css"><script src="/key.js" defer></script></head><body class="${view}"><header>${brand}${logout || '<span class="header-status">' + icon("lock") + " 账号与安全</span>"}</header><main>${result ? '<div class="symbol' + (status >= 400 ? " warning" : "") + '">' + icon(status >= 400 ? "lock" : "security") + "</div>" : ""}${body}</main><footer>1017K 统一通行证</footer>${pageSkeletonTemplate}<div id="toast" class="toast"><span class="toast-icon" aria-hidden="true"></span><div class="toast-body"><output aria-live="polite" aria-atomic="true"></output><a id="toast-reverify" href="/login?next=security" hidden>重新验证</a></div><button id="toast-dismiss" type="button" aria-label="关闭提示" hidden>×</button></div></body></html>`;
}
export function passwordField(name, label, autocomplete, placeholder = "") {
  return `<label for="${name}">${label}</label><div class="password-field"><input id="${name}" name="${name}" type="password" autocomplete="${autocomplete}" minlength="6" maxlength="36" placeholder="${placeholder}"><button type="button" class="password-toggle" data-password-toggle="${name}" data-password-label="${label}" aria-label="显示${label}" aria-pressed="false">显示</button></div>`;
}

export function loginPanel({
  cancel,
  hidden,
  widget,
  button,
  newPasswordFields,
  href,
  appName = "",
  username = "",
  reverify = false,
}) {
  const title = reverify ? "重新验证身份" : "登录 1017K 统一通行证";
  const description = appName
    ? "登录后继续访问 " + escapeHtml(appName)
    : reverify
      ? "验证当前账号后继续修改安全设置。"
      : "输入用户名和密码，或直接使用通行密钥。";
  return `<aside class="auth-intro"><div class="intro-mark" aria-hidden="true">${icon("key")}</div><h1>一个账号，<br>连接你的所有应用</h1><p>登录后访问你有权限使用的服务，统一管理账号和安全设置。</p><div class="intro-security">${icon("security")}<div><b>安全登录</b><small>通行密钥的生物识别信息保留在你的设备上。</small></div></div></aside>
<section class="signin"><h2 id="auth-title">${title}</h2><p id="auth-description" class="auth-description">${description}</p>${hidden}
<div id="auth-flow">
<div id="auth-login-fields"><form id="password-login-form" action="/password" method="post" data-password-login>
<label>用户名<input name="username" autocomplete="username" maxlength="128" autocapitalize="none" spellcheck="false" placeholder="输入用户名" value="${escapeHtml(username)}"></label>
${passwordField("password", "密码", "current-password", "输入密码")}
</form></div>
<div id="auth-enroll-fields" hidden>
<label for="enrollment-code" id="enrollment-code-label">邀请码</label>
<div class="password-field"><input id="enrollment-code" name="invite" type="password" aria-describedby="enrollment-help" maxlength="256" placeholder="粘贴管理员提供的邀请码" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="button" class="password-toggle" data-password-toggle="enrollment-code" data-password-label="邀请码或恢复密钥" aria-label="显示邀请码或恢复密钥" aria-pressed="false">显示</button></div>
<p id="enrollment-help" class="field-help">邀请码由管理员提供，有效期为 24 小时。</p>
<div class="method-label">选择登录方式</div><div class="method-picker" role="group" aria-label="选择登录方式">
<button type="button" data-enroll-method="passkey" aria-pressed="true">${icon("key")} 通行密钥</button>
<button type="button" data-enroll-method="password" aria-pressed="false">${icon("lock")} 密码</button>
</div>
<div id="enroll-passkey-fields" class="enroll-method-fields"><p class="field-help">可使用设备上的 PIN、指纹或面容，也可以使用手机或安全密钥。</p>
<label>保存位置<select name="attachment"><option value="">由浏览器选择（推荐）</option><option value="platform">此设备（Windows Hello 等）</option><option value="cross-platform">手机或外部安全密钥</option></select></label></div>
<form id="password-enroll-form" method="post" action="/password" data-password-enroll hidden>
<label id="enroll-username-label">用户名<input name="register-username" autocomplete="username" maxlength="128" autocapitalize="none" spellcheck="false" placeholder="管理员指定的用户名"></label>
${newPasswordFields}<p class="field-help">密码长度为 6–18 个字符。</p></form>
</div>
<div class="auth-verification">${widget}</div>
<div id="auth-login-actions" class="auth-actions">
<button type="submit" form="password-login-form" data-action="password-login">登录</button>
<div class="auth-divider">或</div>
${button("login", icon("key") + " 使用通行密钥登录")}
<div class="auth-links"><button type="button" data-auth-mode="register">注册账号</button><button type="button" data-auth-mode="recover">忘记密码或恢复账号</button></div>
</div>
<div id="auth-enroll-actions" class="auth-actions" hidden>
${button("register", "创建通行密钥" + icon("arrow"))}
<button type="submit" form="password-enroll-form" data-action="password-register" hidden>创建账号</button>
<div class="auth-links"><button type="button" data-auth-mode="login">返回登录</button><button type="button" data-auth-mode="recover" id="auth-switch-enrollment">使用恢复密钥</button></div>
</div></div>${cancel}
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
export function portrait(name, hasAvatar, src = "/account/avatar") {
  return (
    '<span class="avatar"><span>' +
    escapeHtml(Array.from(name)[0]) +
    "</span>" +
    (hasAvatar ? '<img src="' + escapeHtml(src) + '" alt="" hidden>' : "") +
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
  const descriptions = {
    profile: "管理你的账号信息和头像。",
    security: "管理登录方式、恢复密钥以及已登录的设备。",
    apps: "查看你的应用访问权限。",
    admin: "邀请和管理用户，配置接入服务和应用权限。",
  };
  const current = p.split("/").pop();
  const active = Object.hasOwn(sections, current) ? current : "profile";
  return `<nav aria-label="账号设置"><div class="identity">${portrait(name, hasAvatar)}<div><b>@${escapeHtml(name)}</b><small>${administrator ? "管理员" : "个人账号"}</small></div></div>${Object.entries(
    sections,
  )
    .map(
      ([id, label]) =>
        `<a href="/account/${id}" ${active === id ? 'aria-current="page"' : ""}>${icon(id)}<span>${label}</span></a>`,
    )
    .join(
      "",
    )}</nav><section><div class="page-heading"><h1>${sections[active]}</h1><p>${descriptions[active]}</p></div>`;
}
