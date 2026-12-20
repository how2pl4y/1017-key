# 1017Key 业务接入手册 · v1

交付给目标业务项目的文件只有 `1017k.js` 和本手册。SDK 为服务端 ES Module，无运行时依赖。保留已有业务代码、账号映射、数据和权限，仅在业务 Worker 的服务端入口接入认证。

## 1. 检查目标业务项目

- 确认 Git 分支及在途改动、Worker 入口、框架、构建根目录、域名和 Cloudflare 发布设置。
- 确定公开页面、受保护页面和 API、写操作及数据归属检查。预留 `/auth/login`、`/auth/callback`、`/auth/me`、`/auth/apps`、`/auth/csrf`、`/auth/account`、`/auth/logout`、`/auth/logout-global`、`/auth/logout-all`。
- 使用中心返回的稳定 `user.id` 关联原业务账号，建立明确的映射关系。避免仅凭可变用户名合并账号，保留现有资源、租户和权限校验。
- 纯静态前端须增加同源服务端 Worker 或框架服务端入口。认证路由、受保护页面和 API 必须经过该入口；公开静态资源可继续由 Assets 提供。配置 Assets 时确保相关路径优先经过 Worker，例如 `assets.run_worker_first`。

## 2. 应用登记与运行配置

接入 agent 将以下信息交给中心管理员。表中域名和 ID 均为示例，生产替换成实际值。

| 登记字段 | 示例 |
| --- | --- |
| 应用标识 APP_ID | `notes`，唯一，格式 `[a-z][a-z0-9-]{0,31}` |
| 显示名称 | 工作笔记 |
| 正式服务地址 | `https://notes.example.com/`，HTTPS 首页 |
| 精确回调地址 | `https://notes.example.com/auth/callback`，与 SDK 回调逐字相同 |

业务 Worker 的全部认证配置如下。

| 配置 | Cloudflare 位置 | 来源及对应关系 |
| --- | --- | --- |
| `APP_ID` | 运行变量 | 与中心登记标识一致 |
| `APP_ORIGIN` | 运行变量 | `https://notes.example.com`，正式服务地址的 origin，无末尾 `/` |
| `AUTH_ORIGIN` | 运行变量 | 真实中心 origin，例如 `https://key.example.com`，无末尾 `/` |
| `AUTH` | Service Binding | 指向中心 Worker，如 `1017-key` 的 `AuthService` 命名入口 |
| `APP_SECRET` | 运行时 Secret | 与中心登记时使用的应用密钥一致 |
| `TX_SECRET` | 运行时 Secret | 业务端独立生成，仅供事务加密与 CSRF 使用 |

将以下字段合并到目标仓库实际的 Wrangler 配置，保留原 Worker 名称、main、兼容性设置、域名、Assets 和业务绑定。
公开仓库可保留示例域名，在实际构建或运行配置中注入正式 `APP_ORIGIN` 和 `AUTH_ORIGIN`。

```jsonc
{
  "name": "notes-worker",
  "main": "src/index.js",
  "compatibility_date": "2026-06-01",
  "vars": {
    "APP_ID": "notes",
    "APP_ORIGIN": "https://notes.example.com",
    "AUTH_ORIGIN": "https://key.example.com"
  },
  "services": [
    { "binding": "AUTH", "service": "1017-key", "entrypoint": "AuthService" }
  ]
}
```

### 交接顺序

1. 接入 agent 向管理员提供四项登记信息、待验收账号的中心用户名、应用角色和权限。
2. 管理员登录 `/account`，进入「服务管理」`/account/admin` 并登记服务。应用密钥框留空时由中心生成，成功时仅显示一次；也可由操作者预先生成后输入。重复登记返回 409，既有记录不会覆盖。
3. 有权限的业务操作者在 Worker → Settings → Variables and Secrets 中将匹配的 APP_SECRET 及独立 TX_SECRET 注入为 Secret。两者均须为随机 32 字节的无填充 base64url（43 字符），分别生成，可使用下方命令。原始值通过受控渠道交付，避免进入 Git、日志与浏览器代码。
4. 管理员在服务卡片填写已有用户名、应用角色及逗号分隔的权限（例如 `read,write`），点击「授予或更新权限」，然后「启用服务」。新服务创建时默认为停用。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

中心只保存 APP_SECRET 摘要。若需轮换，在管理卡片明确填写新的 APP_SECRET，点击「确认轮换密钥」，同步更新业务 Secret。TX_SECRET 由业务端维护，无需交给中心。应用角色仅用于业务权限；全局管理身份由中心独立授权。

## 3. 改造服务端入口

复制 `1017k.js` 到已有 Worker 服务端目录（例如 `src/1017k.js`）。每个请求创建 `create1017Key(env)` 并先调用 `handle(request)`，取得认证路由响应即返回。按原有业务路由继续处理其他请求。

下面的完整 Worker 示例可直接运行，展示公开页、受保护工作区、身份 API 和写操作。接入真实业务时替换示例路径和回调中的业务实现。

<!-- worker-example -->
```js
import { create1017Key, AuthError } from "./1017k.js";

const privateHeaders = { "Cache-Control": "no-store" };
const htmlHeaders = {
  ...privateHeaders,
  "Content-Type": "text/html;charset=utf-8",
};

export default {
  async fetch(request, env) {
    let key;
    try {
      key = create1017Key(env);
    } catch {
      return Response.json(
        { error: "authentication unavailable" },
        { status: 503, headers: privateHeaders },
      );
    }
    const authResponse = await key.handle(request);
    if (authResponse) return authResponse;

    const { pathname } = new URL(request.url);
    if (pathname === "/" || pathname === "/signed-out") {
      return new Response(
        '<a href="/auth/login?returnTo=%2Fworkspace">登录</a> <a href="/workspace">工作区</a>',
        { headers: htmlHeaders },
      );
    }
    if (pathname === "/workspace" || pathname.startsWith("/workspace/")) {
      return key.protect(
        request,
        () => new Response(
          '<a href="/auth/account">管理账号</a><h1>我的工作区</h1>',
          { headers: htmlHeaders },
        ),
        { mode: "page" },
      );
    }
    if (pathname === "/api/profile" && request.method === "GET") {
      return key.protect(request, (user) =>
        Response.json({ user }, { headers: privateHeaders }),
      );
    }
    if (pathname === "/api/preferences" && request.method === "POST") {
      return key.protect(
        request,
        async (user) => {
          if (!(await key.verifyCsrf(request)))
            return key.errorResponse(new AuthError("forbidden"));
          // 这里继续校验 user.id 对应的业务记录归属与租户。
          const preference = await request.text();
          if (!["list", "grid"].includes(preference))
            return key.errorResponse(new AuthError("invalid_request"));
          // 在这里调用原业务写入逻辑，按 user.id 保存设置。
          return Response.json({ saved: preference }, { headers: privateHeaders });
        },
        { permission: "write" },
      );
    }
    return new Response("Not found", { status: 404 });
  },
};
```

实际项目可继续分发到原 handler，例如 `return original.fetch(request, env, ctx)`。将受保护页面包在 `key.protect(..., { mode: "page" })` 中，API 默认返回 JSON 认证错误。使用 `key.requireUser(request)` 时，判断返回的 `ok`，失败立即返回 `response`；成功使用 `user` 继续原业务逻辑。直接使用 `getUser()` 时，认证异常可交给 `key.errorResponse(error)`，业务异常沿用原项目处理方式。

| 状态码 | 处理 |
| --- | --- |
| 401 | 缺少会话、过期或已撤销；API 提示登录 |
| 403 | 服务禁用、用户没有授权或权限、Origin/CSRF 不符 |
| 503 | 中心不可用或应用凭据配置错误；停止当前操作 |

浏览器顶层 GET 受保护页面会保存原路径和查询串，登录后返回。手动登录可使用 `/auth/login?returnTo=` 加 `encodeURIComponent(location.pathname + location.search)`。returnTo 使用站内路径，最多 512 字节。

### 浏览器写操作、账户页与退出

将以下方法放入原同源客户端脚本，绑定到业务写入和退出按钮。业务写操作在服务端先确认应用权限、资源归属及 CSRF，再处理正文。退出后跳到公开 `/signed-out`，避免立即重新登录。

```js
async function authenticatedPost(path, body) {
  const csrf = await fetch("/auth/csrf", { cache: "no-store" });
  if (!csrf.ok) throw new Error(`身份验证失败 (${csrf.status})`);
  const { data } = await csrf.json();
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-CSRF-Token": data.csrfToken },
    body,
  });
  if (!response.ok) throw new Error(`操作失败 (${response.status})`);
  return response.json();
}
// 写入：await authenticatedPost("/api/preferences", "grid");
async function signOut() {
  await authenticatedPost("/auth/logout");
  location.assign("/signed-out");
}
```

账号管理使用链接 `/auth/account`。首次注册、密码、通行密钥与 Turnstile 均由认证中心负责。全局退出当前浏览器或全部设备，使用相同的 CSRF POST 请求 `/auth/logout-global` 或 `/auth/logout-all`，将返回的 `data.continueUrl` 用于浏览器顶层导航，并在中心确认。退出所有设备需用密码或通行密钥重新验证，并完成 Turnstile。

身份及个性化响应使用 `Cache-Control: no-store`。应用 Cookie 由 SDK 管理，每个应用保留独立的 HTTPS Host-only 会话。

## 4. 通过 Cloudflare 发布业务 Worker

在业务仓库完成验证并提交改动。Cloudflare Worker 的 Settings → Build 连接该仓库，配置实际生产分支（例如 `main`）、Worker 所在构建根目录、安装/构建命令（例如 `npm ci && npm run build`）以及 Cloudflare 构建环境执行的 `npx wrangler deploy`。校验该 Worker 自己的域名、业务绑定、AUTH 命名入口和运行时 Secrets，合入生产分支触发 Git 构建。核对 Cloudflare Builds 中实际部署的 Git SHA。

## 5. 验收与交接

| 验收步骤 | 预期结果 |
| --- | --- |
| 匿名访问保护 API | 401 |
| 从 `/workspace/deep?q=1` 登录 | 返回相同路径与查询串 |
| 授权账号读写原业务数据 | 保留数据归属和权限校验；无写权限、错误 CSRF、跨 Origin 403 |
| 未授权账号、错误回调或 APP_SECRET | 拒绝登录，无法建立应用会话 |
| 退出本应用 | 随后保护 API 401；公开退出页可访问 |
| 管理员停用服务、撤销授权 | 拒绝后续会话验证及重新登录 |

交付时填写实际仓库、生产分支、业务 Git SHA、Cloudflare 构建和部署 SHA、实际 HTTPS 地址及逐项实测结果。缺少目标仓库访问、管理后台权限、实际运行时 Secrets 或绑定时，说明具体所需的操作者和操作，按实现、发布、验证状态交接。
