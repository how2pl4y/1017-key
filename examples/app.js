import { create1017Key, AuthError } from "../sdk/1017k.js";
export default {
  async fetch(r, env) {
    const k = create1017Key(env),
      result = await k.handle(r);
    if (result) return result;
    const p = new URL(r.url).pathname,
      headers = {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      };
    const product =
      env.APP_ID === "pan"
        ? "Pan"
        : env.APP_ID === "chat"
          ? "Chat"
          : env.APP_ID;
    function page(text) {
      const cards = [
        [
          "profile",
          "个人资料",
          "查看账号与身份信息",
          "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
        ],
        [
          "security",
          "安全设置",
          "管理密码和通行密钥",
          "M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M8 12l3 3 5-6",
        ],
        [
          "devices",
          "登录设备",
          "查看和注销活跃会话",
          "M3 4h18v13H3z M8 21h8 M12 17v4",
        ],
      ];
      const details =
        p === "/signed-out"
          ? "<p>其他应用的登录状态保持不变。</p>"
          : '<p>通过 1017Key 管理个人资料、登录凭据和设备。</p><div class="tiles">' +
            cards
              .map(
                ([id, title, desc, path]) =>
                  '<a href="/auth/account?section=' +
                  id +
                  '"><i><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
                  path +
                  '"/></svg></i><b>' +
                  title +
                  "</b><small>" +
                  desc +
                  "</small></a>",
              )
              .join("") +
            "</div>";

      return new Response(
        '<!doctype html><html lang="zh"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/site.css"><script type=module src="/assets/1017k-ui.js"></script><title>1017' +
          product +
          '</title><header><a href="/">1017' +
          product +
          '</a> <a href="/files">工作区</a> <key1017-account></key1017-account></header><main><h1>' +
          text +
          "</h1>" +
          details +
          "</main></html>",
        { headers: { ...headers, "Content-Type": "text/html;charset=utf-8" } },
      );
    }
    if (p === "/") return page("欢迎访问 1017" + product);
    if (p === "/signed-out")
      return page("已退出此应用。再次访问工作区可能自动登录。");
    if (p === "/api/profile")
      return k.protect(r, (user) => Response.json(user, { headers }));
    if (p === "/api/write" && r.method === "POST")
      return k.protect(
        r,
        async () => {
          if (!(await k.verifyCsrf(r)))
            return k.errorResponse(new AuthError("forbidden"));
          const preference = await r.text();
          if (!["list", "grid"].includes(preference))
            return k.errorResponse(new AuthError("invalid_request"));
          return Response.json(
            { saved: preference },
            {
              headers: {
                ...headers,
                "Set-Cookie":
                  "__Host-view=" +
                  preference +
                  "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400",
              },
            },
          );
        },
        { permission: "write" },
      );
    if (p === "/files" || p.startsWith("/files/"))
      return k.protect(r, () => page("我的工作区"), { mode: "page" });
    return new Response("未找到", { status: 404 });
  },
};
