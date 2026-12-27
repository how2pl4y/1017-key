# 1017K 统一通行证业务接入手册 · v1

服务端接入所需文件为 `1017k.js` 和本手册，TypeScript 项目可同时使用 `1017k.d.ts`。需要统一的浏览器登录按钮和账号菜单时，从同一 Git 提交取得可选的 `1017k-ui.js`。服务端 SDK 与浏览器组件均为 ES Module，无额外运行时依赖。接入时保留已有业务代码、账号映射、数据和权限。

## 0. 给 AI Agent 的接入提示词

将本节与同一版本的 `1017k.js`、适用时的 `1017k.d.ts` 和 `1017k-ui.js` 一同交给接入 Agent。后续明确指定目标项目和实施范围时才执行改造；仅要求调研时，只读取指定资料并输出方案。

> **任务：将指定应用的人类 Web 登录接入 1017K 统一通行证。**
>
> 1. 先读目标应用 README，明确已有登录方式、会话、角色/权限组、公开路由、用户数据归属和 API 凭据。实施时再核对实际服务端入口、鉴权中间件、路由、数据库和部署配置。对 README 未说明的规则，标记待核实；勿凭项目名称推断。
> 2. 提交一张路由与权限矩阵，逐项列出访问者、原鉴权、标准权限组及应用端映射的功能权限、业务资源归属或成员资格、对应验证方式。区分公开功能、需要登录的普通功能、管理员功能、外部脚本/API、Webhook、MCP 和长连接。保留原有公开范围、业务限制及管理边界。
> 3. 规划稳定的身份映射。用中心返回的 `user.id` 关联原业务账号 ID，核对既有账号和数据归属，给出明确的映射、冲突和迁移方案。共享工作区按原规则共享，隔离空间按原账号、租户或组织隔离。不得以用户名相同直接合并账号或自动赋予管理权限。
> 4. 按本手册的权限组规范与第 2 节准备应用登记信息和标准组授权清单，由中心管理员登记并授权。只有特殊需求的应用才需中心配置自定义权限组或详细功能权限。普通用户在通行证的应用授权页只读查看授权信息。
> 5. 按第 3 节接入同源认证路由。在实际服务端入口优先调用 `key.handle(request)`；保护页面使用 page 模式，API、文件流和长连接握手使用 API 模式。各应用在 `1017k.js` 接入层自行定义、映射并校验权限组对应的功能权限及资源归属；未登录和无授权用户按 `guest` 处理。浏览器写操作校验 CSRF，受保护入口拒绝权限不足、失效和异常状态，不能依靠前端隐藏按钮实施鉴权。
> 6. 把现有**人类登录**切换为中心登录，核对旧登录入口、旧 Cookie、Basic Auth、客户端角色参数是否会绕过新鉴权；既有机器 Token、Webhook 签名、公开分享密码、服务间调用与客户端协议按原用途保留及单独校验。需要迁移或淘汰的人类旧凭据，应在新登录验收后依据明确方案处理。
> 7. 已有权限组、用户组、会话/群组成员关系、文件或邮箱权限、配额与限流仍由业务层负责，与中心应用授权同时满足。按实际需要加入统一登录入口及 SDK 账号菜单，保持原应用的功能、数据、品牌及页面布局。
> 8. 实测匿名及未授权的 `guest`、显式授予的 `guest`、`user`、`admin`、适用时的自定义组、资源越权、撤权/停用、注销、过期会话、中心不可用、CSRF 和原有公开/机器接口。验收通过后，依据任务明确的提交及发布授权进行交付；记录 Git SHA、部署结果、实际角色权限矩阵和仍需管理员配置的项目。

### 已调研项目的接入画像（仅依据各项目 README.md）

下表的认证现状来自 README，权限名称和角色映射为未来设计参考。开始接入前应核对实际代码与既有业务数据，由管理员确认最终授权方案；此表本身不执行登记、授权、迁移或发布。

| 项目 | README 描述的现有认证与权限 | 未来重点 |
| --- | --- | --- |
| bili-random-worker | 随机播放页面；`/admin` 及视频列表管理 API 使用后台密码（README 示例为 Basic Auth） | 播放继续公开；管理读取、更新视频列表由业务管理员和对应权限控制。脚本 API 另行迁移凭据。 |
| acg-nav-worker | 公开导航；后台用户名密码、签名会话、服务端作废令牌、登录限流；支持脚本调用 API | 区分浏览导航与链接增删改、排序等管理权限；统一浏览器登录后验证旧会话不会绕过中心。脚本会话另行评估。 |
| R2-Explorer | Basic Authentication、Cloudflare Access；文件管理及可选密码、有效期、下载次数的公开分享 | 文件读取、上传/编辑、删除/元数据/分享操作分开授权；保留桶、对象访问边界与分享限制。README 未说明权限组实现，接入前核对实际配置。 |
| Edgechat | 管理员创建账号或邀请；账号密码登录、用户组、会话权限、封禁、WebSocket、WebMCP、Telegram 桥接及移动客户端 | 中心角色只控制应用级功能，群组/私信成员关系与封禁继续在业务端判定；WebSocket、附件、MCP、Bot 与移动端按各自入口验证。 |
| private-ai-chat-worker | admin/user 双账号、共享聊天记录；管理员可删除单条及全部聊天，普通用户无删除权限 | 明确共享聊天资源；为普通用户保留读/发送，单独授予删除和清空权限。模型 API Key 仍由 Worker 保管。 |
| cloud-mail | 管理员管理用户及邮件，README 描述 RBAC 类权限和资源限制，并有开放 API、Turnstile | 保留邮箱归属、功能组、资源配额、附件和邮件读写/发送边界；批量管理 API 单独授权。README 未明确人类登录凭据类型及具体角色结构。 |
| short-link-worker | 公开短链创建有期限和次数上限；后台密码登录可管理短链及使用更高限额 | 短链访问和原公开创建保持原限制；查看全部记录、编辑/删除、自定义短码及解除限制分配明确管理权限。 |
| temp-file-worker | 公开上传受数量、大小、期限及下载次数限制；后台密码登录；管理上传使用 Bearer Token 和 `admin=1` | 下载与公开上传维持原规则；后台/无限期限和次数以服务器验证的权限为准，客户端 `admin` 参数不构成授权。 |
| edgeever | 管理员密码、多账号、管理员创建/停用/重置成员；成员笔记空间完全隔离；API/MCP Token、公开分享密码 | 通过稳定身份映射维护各成员笔记、附件、回收站与 Token 归属；管理账号与分享/MCP 权限独立。Cloudflare 与 Docker 部署分别评估。 |
| seven-language-cf-worker | 固定 learner 账号、`SITE_PASSWORD`，未配置拒绝内容；网页/MP3/ZIP 由 Worker 保护，支持 GET、HEAD、Range | 整个学习站及音频/下载资源默认须获授权；文件读取、HEAD 与 Range 均经过鉴权，防止静态资源直达绕过。 |
| Telegraph-Image-worker | 可选公开上传或上传专用 Basic Auth，后台 Basic Auth/会话；管理员兼有上传权限；公开文件及白名单/审查/防盗链 | 区分上传者与管理者，明确上传、管理记录、删除、审查等权限；保留配置允许的公开上传、历史直链及内容访问规则。 |
| MiSub | Pages 后台密码/会话；公开订阅链接使用可重置的 linkId；外部管理 API 使用 Bearer Token，另有 Cron Secret | 管理面板与公开订阅链接分开保护；保留外部管理 API 和定时任务凭据、链接撤销机制。确认 Pages 服务端入口能使用命名 Service Binding 后再选实施方案。 |

### 统一权限组规范

| 权限组 | 权限范围 |
| --- | --- |
| `admin` | 管理员，拥有全部应用及管理权限，包括中心管理和各应用的管理功能。 |
| `user` | 普通用户，拥有已获授权应用的普通使用权限。 |
| `guest` | 访客，仅拥有应用明确开放的公开访问权限。 |

未登录、无应用授权或被撤销应用授权的访问者统一按该应用的 `guest` 处理。应用可没有公开功能。

- **1017K 中心**默认管理标准权限组的授予、变更及撤销。特殊应用可使用中心保留的自定义权限分组和详细功能权限管理能力。
- **应用端**通过 `1017k.js` 接入层获取可信组名 `user.role`，自行定义、映射、校验各组的功能权限。默认使用标准组即可，详细权限数组 `user.permissions` 可为空。特殊应用可利用中心授予的自定义组及详细权限项，名称大小写精确匹配，每项最多 64 字符，最多 64 个详细权限项。
- 每个应用建立“权限组 → 功能权限 → 操作/路由 → 业务资源校验”矩阵。群组、邮箱、笔记本、文件、租户等资源的 ACL 和归属仍由业务服务校验。未识别的组仅有公开访问权限，缺少功能权限或业务资源校验不通过时拒绝受保护操作。
- `getApps(request)` 按中心保存的服务顺序返回已授权的应用列表；`getUser(request)` 返回当前应用已验证的身份和组名。应用之间不得共用其他应用的权限判定或跨域会话 Cookie。

当前 v1 兼容配置中，中心管理身份和各应用的组名分别存储。为全局 `admin` 配置中心管理身份及所有应用的 `admin` 授权，新增应用时补齐授权。全局 `admin` 变更或撤销时同步更新中心管理身份及全部应用授权。既有角色名称只有在明确的业务映射或自定义组配置中才获得对应权限。SDK 身份接口仍保留原会话、401、403 和 503 语义；应用端据此提供公开功能并拒绝未经有效认证和授权的受保护操作。

## 1. 检查目标业务项目

- 确认 Git 分支及在途改动、Worker 入口、框架、构建根目录、域名和 Cloudflare 发布设置。
- 确定公开页面、受保护页面和 API、写操作及数据归属检查。预留 `/auth/login`、`/auth/callback`、`/auth/me`、`/auth/avatar`、`/auth/apps`、`/auth/csrf`、`/auth/account`、`/auth/logout`、`/auth/logout-global`、`/auth/logout-all`。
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

1. 接入 agent 向管理员提供四项登记信息、待验收账号的中心用户名及所需标准权限组。特殊应用另行提供自定义组、详细权限及映射清单。
2. 管理员登录 `/account`，进入「服务管理」`/account/admin` 并登记服务。应用密钥框留空时由中心生成，成功时仅显示一次；也可由操作者预先生成后输入。重复登记返回 409，既有记录不会覆盖。
3. 有权限的业务操作者在 Worker → Settings → Variables and Secrets 中将匹配的 APP_SECRET 及独立 TX_SECRET 注入为 Secret。两者均须为随机 32 字节的无填充 base64url（43 字符），分别生成，可使用下方命令。原始值通过受控渠道交付，避免进入 Git、日志与浏览器代码。
4. 管理员在当前 v1 服务卡片填写已有用户名、应用角色（例如 `user`），默认将详细权限留空，点击「授予或更新权限」，然后「启用服务」。特殊应用可填写自定义组及逗号分隔的权限（例如 `read,write`）。新服务创建时默认为停用。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

中心只保存 APP_SECRET 摘要。若需轮换，在管理卡片明确填写新的 APP_SECRET，点击「确认轮换密钥」，同步更新业务 Secret。TX_SECRET 由业务端维护，无需交给中心。权限组及当前 v1 全局管理员的授权配置遵循本手册的统一权限组规范，普通用户的中心应用授权页面为只读。

应用更名或更换域名时，由中心全局管理员在服务卡片的「编辑服务信息」中修改显示名称或正式服务地址。中心自动生成新的 `/auth/callback` 地址。仅更名保留现有会话，域名变更使该应用的既有会话、授权码和退出事务失效。业务端同步配置新域名及 `APP_ORIGIN` 并重新发布，继续使用原 `APP_ID`、密钥和用户授权。

## 3. 改造服务端入口

复制 `1017k.js` 到已有 Worker 服务端目录（例如 `src/1017k.js`）。每个请求创建 `create1017Key(env)` 并先调用 `handle(request)`，取得认证路由响应即返回。按原有业务路由继续处理其他请求。

下面的完整 Worker 示例可直接运行，展示公开页、受保护工作区、身份 API 和应用端权限映射。标准组 `admin`、`user` 具有工作区和偏好设置权限，管理接口仅向 `admin` 开放，`guest` 仅可访问公开页。示例还包含特殊应用的自定义 `member` 组及 `write` 权限映射，以说明扩展授权的用法。接入真实业务时替换示例路径和回调中的业务实现。

<!-- worker-example -->
```js
import { create1017Key, AuthError } from "./1017k.js";

const privateHeaders = { "Cache-Control": "no-store" };
const htmlHeaders = {
  ...privateHeaders,
  "Content-Type": "text/html;charset=utf-8",
};

// 应用端定义组对应的功能权限，中心标准组无需额外下发功能权限。
function can(key, user, permission) {
  const standard = {
    admin: ["workspace", "preferences.write", "manage"],
    user: ["workspace", "preferences.write"],
    guest: [],
  };
  if (Object.hasOwn(standard, user.role))
    return standard[user.role].includes(permission);
  // 特殊应用可显式映射中心自定义组及额外授予的权限。
  return user.role === "member" &&
    (permission === "workspace" ||
      (permission === "preferences.write" && key.hasPermission(user, "write")));
}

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
        (user) => can(key, user, "workspace")
          ? new Response(
              '<a href="/auth/account">管理账号</a><h1>我的工作区</h1>',
              { headers: htmlHeaders },
            )
          : key.errorResponse(new AuthError("forbidden")),
        { mode: "page" },
      );
    }
    if (pathname === "/api/profile" && request.method === "GET") {
      return key.protect(request, (user) =>
        can(key, user, "workspace")
          ? Response.json({ user }, { headers: privateHeaders })
          : key.errorResponse(new AuthError("forbidden")),
      );
    }
    if (pathname === "/api/admin" && request.method === "GET") {
      return key.protect(request, (user) =>
        can(key, user, "manage")
          ? Response.json({ allowed: true }, { headers: privateHeaders })
          : key.errorResponse(new AuthError("forbidden")),
      );
    }
    if (pathname === "/api/preferences" && request.method === "POST") {
      return key.protect(
        request,
        async (user) => {
          if (!can(key, user, "preferences.write") || !(await key.verifyCsrf(request)))
            return key.errorResponse(new AuthError("forbidden"));
          // 这里继续校验 user.id 对应的业务记录归属与租户。
          const preference = await request.text();
          if (!["list", "grid"].includes(preference))
            return key.errorResponse(new AuthError("invalid_request"));
          // 在这里调用原业务写入逻辑，按 user.id 保存设置。
          return Response.json({ saved: preference }, { headers: privateHeaders });
        },
      );
    }
    return new Response("Not found", { status: 404 });
  },
};
```

实际项目可继续分发到原 handler，例如 `return original.fetch(request, env, ctx)`。将受保护页面包在 `key.protect(..., { mode: "page" })` 中，API 默认返回 JSON 认证错误。使用 `key.requireUser(request)` 时，判断返回的 `ok`，失败立即返回 `response`；成功使用 `user` 继续原业务逻辑。直接使用 `getUser()` 时，认证异常可交给 `key.errorResponse(error)`，业务异常沿用原项目处理方式。

### 服务端角色、权限及资源保护

| API | 用法 |
| --- | --- |
| `key.requireUser(request, { mode: "page" })` | 验证身份，仅顶层 GET 页面导航在缺少会话时跳转登录 |
| `key.requireUser(request, { role: "admin" })` | 校验已登录账号的标准管理员组，API 默认返回 JSON 错误 |
| `key.requireUser(request, { role: "editor", permission: "write" })` | 特殊应用校验中心授予的自定义组及详细权限，两者均须满足 |
| `key.requireRole(request, role)` / `key.requirePermission(request, permission)` | 验证单个角色或权限，并检查返回的 `ok` |
| `key.hasRole(user, role)` / `key.hasPermission(user, permission)` | 对已验证用户的中心组名或详细权限执行精确匹配 |
| `key.hasAnyPermission(user, permissions)` / `key.hasAllPermissions(user, permissions)` | 任一或全部明确权限匹配（传入非空数组） |
| `key.protect(request, handler, options)` | 验证后执行原业务 handler，业务异常由原应用处理 |

标准组权限由应用接入层映射；SDK 的 `requireUser` 和 `hasRole` 等方法执行身份验证和精确组名匹配，详细权限匹配方法用于特殊应用的中心授权项。公开路由可直接提供公开功能，缺少会话时有效权限组为 `guest`；受保护入口须先验证身份并检查有效组的功能权限。已登录的 `guest` 同样不能访问受保护的普通或管理功能。

例如特殊应用要求中心授予明确的文件写权限时，应先取得已验证用户，再判断详细权限及本地业务资源：

```js
const guard = await key.requireUser(request);
if (!guard.ok) return guard.response;
const { user } = guard;
if (
  user.role !== "admin" &&
  !(user.role === "editor" &&
    key.hasAllPermissions(user, ["files.read", "files.write"]))
)
  return key.errorResponse(new AuthError("forbidden"));
if (!(await key.verifyCsrf(request)))
  return key.errorResponse(new AuthError("forbidden"));
// 此处继续用 user.id 对应的本地账号检查文件归属、租户、ACL 与配额，
// 全部通过后才调用原业务写入方法。
```

上述权限名仅为示例。对于 WebSocket、SSE、MCP 或其他持久连接，在建立连接前验证身份和授权，并按业务需要重新验证后续访问和权限撤销；SDK 的 Request 级验证缓存不会持续为连接授权。静态资源、文件预览与 Range 下载的受保护入口也应走服务端校验，保留原 HTTP 状态、Range 和流式行为。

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

账号管理使用链接 `/auth/account`。首次注册、密码、通行密钥与 Turnstile 均由认证中心负责。账号菜单提供仅退出此应用和退出此浏览器中的全部应用。全局退出使用 CSRF POST 请求 `/auth/logout-global`，将返回的 `data.continueUrl` 用于浏览器顶层导航，并在中心确认。SDK 的 `/auth/logout-all` 接口仍支持程序化发起全部设备的退出事务，需用密码或通行密钥重新验证，并完成 Turnstile。

身份及个性化响应使用 `Cache-Control: no-store`。应用 Cookie 由 SDK 管理，每个应用保留独立的 HTTPS Host-only 会话。

`user.avatar` 是应用同源头像 URL，未设置时为 `null`。头像由中心存储，SDK 的 `/auth/avatar` 路由验证应用会话后返回图片。展示账号时使用 `@` + `user.username`，头像为空或加载失败时使用用户名首字符。

### 浏览器账号 UI 组件

将 [`1017k-ui.js`](1017k-ui.js) 放在业务应用的公开静态资源目录，并通过同源 HTTPS 加载模块。页面可在需要登录入口或账号菜单的位置使用以下 Web Components。

```html
<script type="module" src="/assets/1017k-ui.js"></script>
<key1017-login-button return-to="/workspace">使用 1017K 统一通行证 登录</key1017-login-button>
<key1017-account></key1017-account>
```

通常登录入口和导航栏账号菜单按页面需要选择。作为本地 npm 包依赖使用时，也可在业务前端入口中导入 `@hyp0selenia/1017key/ui`。

| 组件或属性 | 用途 |
| --- | --- |
| `key1017-login-button` | 显示登录链接 |
| `key1017-account` | 自动检查当前会话，已登录时显示用户名、头像和账号菜单，401 时显示登录链接 |
| `return-to` | 登录成功后返回的站内路径，缺省为当前路径及查询串 |
| `label` | 自定义登录入口文案，也可使用组件内的文字 |
| `theme="light"` / `theme="dark"` | 指定浅色或深色主题，缺省跟随浏览器配色 |
| `compact` | 导航栏账号菜单紧凑模式 |
| `--key-accent` | 通过宿主元素的 CSS 自定义属性调整强调色 |
| `refresh()` | 业务会话状态变化后，可主动刷新组件 |

组件使用 Shadow DOM 隔离样式，需要支持 Web Components、构造样式表及 Popover API 的现代浏览器。业务页面负责组件的位置和整体导航布局。

### SDK 与 UI 开发规范

- 服务端 SDK 和 UI 使用同一版本。业务 SDK 负责认证路由、会话、权限及 CSRF 校验，UI 只通过业务应用同源的 `/auth/*` 路由交互。业务服务端仍须保护每个需要授权的页面和 API。
- 公开的 `/signed-out` 页面用于本应用退出后的落地提示。账号菜单中的全局退出进入中心确认流程，设备管理入口位于中心安全设置。
- UI 模块从业务应用同源静态资源目录加载。内容安全策略应允许同源脚本、API 请求和头像图片，业务应用按实际用途保留其他必要的策略。
- 登录、加载、无权限、限流、服务不可用、网络断开和超时等状态需要对应的用户提示。操作反馈使用固定在视口顶部的 Toast，支持手动关闭和自动消失，避免依赖用户滚动至页面末尾。只有确认为 401 时才显示登录入口，写操作失败时按实际结果提示并允许重新检查登录状态。
- 使用「1017K 统一通行证」品牌名称、`@用户名` 和同源头像；头像未设置或加载失败时显示用户名首字符。用户 ID 仅用于内部身份关联，界面上的用户数据通过文本节点安全渲染。
- 账号组件采用 Prism UI 的视觉体系，使用 Vivid 蓝色强调色、按层级区分页面和卡片表面、连续圆角、胶囊控件和半透明菜单。随系统切换亮暗主题，保留键盘焦点和减少动态效果设置。
- 组件保持无框架依赖，通过公开属性和方法定制。重复挂载、卸载、跨标签页会话变更、键盘操作以及窄屏布局均应保持可用。
- SDK 对外行为或 UI 组件能力变更时，同步本手册、对应类型声明和测试。在仓库根目录运行 `npm run check`；本地 UI 状态预览可通过 `npm run dev` 启动。测试页面位于 `tests/e2e/fixtures`。

## 4. 通过 Cloudflare 发布业务 Worker

在业务仓库完成验证并提交改动。Cloudflare Worker 的 Settings → Build 连接该仓库，配置实际生产分支（例如 `main`）、Worker 所在构建根目录、安装/构建命令（例如 `npm ci && npm run build`）以及 Cloudflare 构建环境执行的 `npx wrangler deploy`。校验该 Worker 自己的域名、业务绑定、AUTH 命名入口和运行时 Secrets，合入生产分支触发 Git 构建。核对 Cloudflare Builds 中实际部署的 Git SHA。

## 5. 验收与交接

| 验收步骤 | 预期结果 |
| --- | --- |
| 未登录、无应用授权或显式 `guest` 访问公开功能 | 允许访问应用明确开放的内容 |
| 未登录、无应用授权或显式 `guest` 访问保护 API | 拒绝，按身份与授权状态返回 401 或 403 |
| 从 `/workspace/deep?q=1` 登录 | 返回相同路径与查询串 |
| 授权账号读写原业务数据 | 保留数据归属和权限校验；无写权限、错误 CSRF、跨 Origin 403 |
| 未授权账号、错误回调或 APP_SECRET | 拒绝登录，无法建立应用会话 |
| 标准 `admin`、`user`、`guest` | `admin` 拥有全部应用及管理功能，`user` 仅有普通使用权限，`guest` 仅有公开访问权限，逐项验证各应用权限映射 |
| 特殊应用的自定义组及详细权限 | 按应用定义的映射验证，未映射权限拒绝受保护操作 |
| 存量账号与业务资源 | 身份映射正确，其他用户资源、群组、邮箱及租户访问仍受原 ACL 限制 |
| 原公开页面、分享、机器 API、Webhook 与长连接 | 保留原验证和资源限制，受保护入口的撤权及失效处理可验证 |
| 退出本应用 | 随后保护 API 401；公开退出页可访问 |
| 变更权限组、撤销授权、停用服务 | 更新有效权限；撤销授权后按 `guest` 处理并拒绝后续受保护访问；停用服务拒绝后续会话验证及重新登录 |
| 使用浏览器账号 UI | 登录入口、头像回退、账号菜单及退出操作正常；桌面、窄屏和异常状态均可操作 |

交付时填写实际仓库、生产分支、业务 Git SHA、Cloudflare 构建和部署 SHA、实际 HTTPS 地址及逐项实测结果。缺少目标仓库访问、管理后台权限、实际运行时 Secrets 或绑定时，说明具体所需的操作者和操作，按实现、发布、验证状态交接。
