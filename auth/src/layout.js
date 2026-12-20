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
  devices: "M3 4h18v13H3z M8 21h8 M12 17v4",
  apps: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 15v2",
  arrow: "M4 12h16m-6-6 6 6-6 6",
};
export const icon = (name) =>
  `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const brand = `<span class="brand"><i>${icon("key")}</i>1017Key</span>`;
export function layout(body, status, view) {
  const result = view === "result";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>1017Key</title><link rel="stylesheet" href="/key.css"><script src="/key.js" defer></script></head><body class="${view}"><header>${brand}<span>${icon("lock")} 身份中心</span></header><main>${result ? '<div class="symbol">' + icon(status >= 400 ? "lock" : "security") + "</div>" : ""}${body}<output aria-live="polite" aria-atomic="true"></output></main><footer>1017Key <span>·</span> 账号与安全</footer></body></html>`;
}
const ripples = Array.from(
  { length: 13 },
  (_, i) =>
    `<path d="M-10 ${145 + 5 * i} C90 ${90 + 10 * i},245 ${305 - 3 * i},380 ${120 + 7 * i}" stroke="white" stroke-opacity="0.60" stroke-width="1.2"/>`,
).join("");
export function loginPanel({
  cancel,
  hidden,
  widget,
  button,
  newPasswordFields,
  href,
}) {
  return `<aside><div class="eyebrow">1017 / IDENTITY</div><h1>一个账号，<br>访问你的应用</h1><p>使用密码或设备的通行密钥验证身份。</p>
<svg class="art" viewBox="0 0 360 254" fill="none" aria-hidden="true">
<defs>
<linearGradient id="blue" x1="0" x2=".9" y1="0" y2="1"><stop stop-color="#40d6ff"/><stop offset="1" stop-color="#005fc9"/></linearGradient>
<linearGradient id="glass" x1=".2" x2=".65" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="#ffffff" stop-opacity=".22"/></linearGradient>
</defs>
<path fill="#16aee8" opacity=".12" d="M0 155 Q95 236 200 168T360 125V245Q230 183 130 217T0 234Z"/>
${ripples}
<g transform="translate(180 121)">
<circle r="103" stroke="#149ddd" stroke-opacity=".32" stroke-dasharray="3 5"/>
<circle r="85" fill="url(#glass)" stroke="white" stroke-opacity=".84"/>
<circle r="65" fill="url(#blue)" stroke="white" stroke-width="2"/>
<path d="M0-39 32-26v25Q32 26 0 42-32 26-32-1v-25Z" fill="none" stroke="white" stroke-width="4.5" stroke-linejoin="round"/>
<path d="M-4 3a10 10 0 1 1 8 0l2 15H-6Z" fill="white"/>
<g fill="#0e9adb" stroke="white" stroke-width="3"><circle cx="-88" cy="-54" r="6"/><circle cx="94" cy="-42" r="7"/><circle cx="70" cy="76" r="5"/></g>
</g></svg>
<small>${icon("security")} 生物识别信息保留在你的设备上</small></aside>
<section class="signin"><h2>登录 1017Key</h2>${hidden}
<form action="/password" method="post" data-password-login>
<label>用户名<input name="username" autocomplete="username" maxlength="128" autocapitalize="none" spellcheck="false"></label>
<label>密码<input name="password" type="password" autocomplete="current-password" minlength="6" maxlength="36"></label>
${widget}<button type="submit" data-action="password-login">使用密码登录</button>
</form>
${button("login", icon("key") + "使用通行密钥登录")}
<div class="rule">首次注册或恢复账号</div>
<label>邀请码或恢复码<input name="invite" type="password" placeholder="粘贴 43 位代码" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="code-help"></label>
<p id="code-help">使用恢复码会重置原有登录凭据并退出所有设备。</p>
<details><summary>设置密码</summary>
<label>用户名<input name="register-username" autocomplete="username" maxlength="128" autocapitalize="none" spellcheck="false"></label>
${newPasswordFields}<p>密码长度为 6–18 个字符。</p>${button("password-register", "注册或重置密码")}</details>
<details class="passkey-registration" open><summary>创建通行密钥</summary>
<label>保存位置<select name="attachment"><option value="">由浏览器选择</option><option value="platform">此设备（Windows Hello 等）</option><option value="cross-platform">手机或外部安全密钥</option></select></label>
${button("register", "创建通行密钥" + icon("arrow"))}</details>${cancel}
<a class="continue" hidden id="continue" href="${href}">已保存，继续</a></section>`;
}
export function accountHead(p, name, administrator = false) {
  const sections = {
    profile: "个人资料",
    security: "安全设置",
    devices: "设备",
    apps: "应用授权",
  };
  if (administrator) sections.admin = "服务管理";
  const current = p.split("/").pop();
  const active = Object.hasOwn(sections, current) ? current : "profile";
  return `<nav aria-label="账号设置"><div class="identity">${icon("profile")}<b>${name}</b></div>${Object.entries(
    sections,
  )
    .map(
      ([id, label]) =>
        `<a href="/account/${id}" ${active === id ? 'aria-current="page"' : ""}>${icon(id === "admin" ? "security" : id)}${label}</a>`,
    )
    .join("")}</nav><section><h1>${sections[active]}</h1>`;
}
