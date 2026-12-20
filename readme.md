# 1017Key

基于 Cloudflare Workers 与 D1 的统一通行证。用户通过用户名密码或 WebAuthn 通行密钥登录，Cloudflare Turnstile 验证身份操作。认证中心维护用户、登录凭据、会话及应用授权，业务 Worker 通过服务端 SDK 接入。

**项目导航**：[业务接入](#业务接入) · [账户与服务管理](#账户与服务管理) · [项目结构](#项目结构) · [本地开发](#本地开发) · [生产部署](#生产部署) · [v1 RPC 契约](#v1-rpc-契约) · [认证时序](#认证时序) · [开发与验收](#开发与验收)

## 业务接入

从同一次 Git 提交复制以下两个文件，作为业务接入包交给可访问目标业务仓库的开发者或 agent。

| 文件 | 用途 |
| --- | --- |
| [sdk/1017k.js](sdk/1017k.js) | 独立服务端 ES Module，无运行时依赖 |
| [sdk/readme.md](sdk/readme.md) | 自包含接入手册，包含代码、运行配置、授权、发布及验收方法 |

接入时确定真实 HTTPS 服务地址、APP_ID 和完整回调地址。管理员在中心 `/account/admin` 登记服务、配置应用密钥、授权用户并启用服务。业务 Worker 配置匹配的运行时 Secrets 和指向 `1017-key.AuthService` 的 Service Binding，再通过自己的 GitHub 仓库发布。

## 账户与服务管理

中心账号页面为 `/account`。拥有全局管理员身份的用户可在「服务管理」`/account/admin` 中邀请用户、登记服务、启停应用、轮换应用密钥和授予或撤销用户权限。全局管理员身份依据 `administrators.uid`，新建服务默认为停用。

- 管理员创建用户名和一次性邀请，用户可选择设置密码（6–18 个字符）或创建通行密钥。邀请有效期为 24 小时。
- 登录成功后可在 `/account/security` 配置另一种登录方式。密码使用独立随机盐、PBKDF2-HMAC-SHA256（5,000 次迭代）和服务端密钥 `PASSWORD_PEPPER` 产生 HMAC 验证值，校验采用恒定时间比较；密码登录限制按 IP 和用户名计算。
- 首次注册发放一次性恢复码，账号恢复会重新设置登录凭据并结束所有会话。修改密码后其他会话失效。
- 生产环境的登录、注册、恢复、修改密码、添加通行密钥和全设备退出均须通过 Turnstile。服务端验证 Siteverify 的 hostname、action、成功状态与 token 的一次性使用。
- 应用密钥仅保存摘要，生成的原始值只在创建时显示一次；业务 Worker 使用对应的 APP_SECRET 进行认证。

## 项目结构

```text
auth/                  认证中心 Worker、管理员后台与 D1 数据库
  src/                 认证、RPC、管理页面和浏览器逻辑
  schema.sql           完整的 D1 建库结构
  tests/               中心管理、密码存储与认证测试
  wrangler.jsonc       中心 Worker 构建配置
sdk/                   双文件接入包及 SDK 类型声明
examples/              Pan、Chat 本地业务验证示例
ui/                    可选浏览器账号组件及演示
tests/                 SDK 单元、RPC 契约及浏览器端到端测试
.github/workflows/     GitHub CI
```

| 功能 | 源码 |
| --- | --- |
| RPC 凭据、授权码、应用会话 | [auth/src/1017key.js](auth/src/1017key.js) |
| 登录、注册、恢复、账号与退出 | [auth/src/web.js](auth/src/web.js) |
| 邀请用户、服务管理与授权 | [auth/admin.js](auth/admin.js)、[auth/src/management.js](auth/src/management.js) |
| 登录页面及浏览器交互 | [auth/src/layout.js](auth/src/layout.js)、[browser.txt](auth/src/browser.txt)、[style.txt](auth/src/style.txt) |
| 密码存储与 Turnstile | [auth/src/password.js](auth/src/password.js)、[turnstile.js](auth/src/turnstile.js) |
| D1 建库与本地初始化 | [auth/schema.sql](auth/schema.sql)、[schema.js](auth/schema.js) |
| 生产配置与首位管理员 | [auth/configure-build.js](auth/configure-build.js)、[prepare-production.js](auth/prepare-production.js) |

## 本地开发

使用 Node.js 24.18.0 或更新的兼容版本。从仓库根目录执行以下命令。根目录与认证中心各自维护锁文件，Cloudflare 构建根目录为 `auth/`。

```sh
npm ci
npm ci --prefix auth
npx playwright install chromium
npm run check
```

| 命令 | 作用 |
| --- | --- |
| `npm test` | 中心单元测试、初始化 SQL 校验及 SDK 单元测试 |
| `npm run build` | 中心 Worker dry-run、业务示例打包、UI 语法检查 |
| `npm run e2e` | 临时 D1、真实 Service Binding、通行密钥、密码、模拟 Turnstile 与双文件接入测试 |
| `npm run check` | 一次完成以上三项检查，与 CI 一致 |
| `npm run dev` | 启动持久化本地演练并打开专用测试浏览器 |

独立验证认证中心时，在 `auth/` 执行 `npm ci`、`npm test` 和 `npm run build`。

### 本地演练与 CLI 管理

运行 `npm run dev` 后，可在专用浏览器访问以下地址。

- Pan — `https://pan.sso.test:8443/files`
- Chat — `https://chat.sso.test:8443/files`
- 服务管理 — `https://key.sso.test:8443/account/admin`

首次邀请位于 `.local/invite`，本地数据库位于 `auth/.local/db`，本地密码密钥自动生成并保存于 `auth/.local/password-pepper`，后续演练复用。自动测试使用临时数据库，界面截图位于 `test-results/screens/`。本地专用测试中心可关闭 Turnstile，端到端测试另使用模拟 Siteverify 验证 token、hostname、action 和重放行为。

先停止本地演练，再进入 `auth/` 运行以下 CLI 命令。这些命令只操作本地数据库 `auth/.local/db`，敏感交付文件位于 `auth/.local/delivery-*`。

| 命令 | 用途 |
| --- | --- |
| `npm run admin -- owner 用户名` | 初始化全局管理员并授权已登记应用 |
| `npm run admin -- administrator 用户名` | 将指定本地用户提升为全局管理员 |
| `npm run admin -- invite 用户名` | 创建受邀用户 |
| `npm run admin -- register pan` | 登记并启用测试应用 |
| `npm run admin -- grant 用户名 pan editor read,write` | 授予或更新应用权限 |
| `npm run admin -- revoke 用户名 pan` | 撤销授权 |
| `npm run admin -- disable 用户名` | 禁用用户 |
| `npm run admin -- rotate pan` | 轮换本地应用密钥 |

## 生产部署

认证中心 Worker 名为 `1017-key`，同账号业务 Worker 通过 `AuthService` 命名入口调用中心。认证中心与业务应用分别通过各自的 GitHub 仓库构建发布。

### 1. 准备 Cloudflare 资源

- 在 Cloudflare 创建 Worker `1017-key`、同名 D1 数据库及正式 HTTPS 自定义域名，记录数据库 UUID 和域名。
- [auth/wrangler.jsonc](auth/wrangler.jsonc) 中的中心地址采用示例 `https://key.example.com`。在 Cloudflare Workers Builds 中单独设置真实 `AUTH_ORIGIN`（HTTPS origin，无末尾 `/`），构建脚本会生成正式域名和对应路由。正式域名保存在部署配置中。
- 在 Cloudflare Dashboard 的 Turnstile 页面创建 Managed Widget，Hostname 填写实际中心主机名。将 Site Key 放入构建变量 `TURNSTILE_SITE_KEY`，将 Secret Key 注入 Worker 的运行时 Secret `TURNSTILE_SECRET`。生产强制开启安全验证。[Turnstile 配置](https://developers.cloudflare.com/turnstile/get-started/)
- 在 Worker 的 Variables and Secrets 中新增运行时 Secret `PASSWORD_PEPPER`，使用随机 32 字节的无填充 base64url 值。密码验证值存于 D1，密钥独立保存。请妥善备份此密钥，更换密钥后现有密码需要重置。[OWASP 密码存储规范](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- 密码计算采用面向个人项目和 Workers Free CPU 预算的低工作因子配置。使用原生 Web Crypto 减少 CPU 开销，借助独立密钥、Turnstile 和限流保护账号。正式部署后检查实际 CPU 时间；Free 套餐每次请求的 CPU 时间上限为 10 ms。[Workers CPU 限制](https://developers.cloudflare.com/workers/platform/limits/)

生成 `PASSWORD_PEPPER` 的命令如下，执行后将随机值保存为 Worker 运行时 Secret。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

### 2. 初始化 D1 与首位管理员

从 `auth/` 执行以下 PowerShell 命令，需要实际 D1 UUID 和远端数据库操作权限。交付目录须为仓库外的新目录，仅供受信任的操作者访问。

```powershell
npm ci
$env:AUTH_ORIGIN = Read-Host '正式中心 HTTPS origin'
node prepare-production.js '<真实 D1 UUID>' '<首位用户名>' '<交付目录>'
npx wrangler d1 execute 1017-key --remote --config wrangler.production.jsonc --file './schema.sql'
npx wrangler d1 execute 1017-key --remote --config wrangler.production.jsonc --file '<交付目录>\seed.sql'
```

`prepare-production.js` 生成生产配置、管理员初始化 SQL 与一次性邀请；`schema.sql` 定义数据库的完整表与索引。首次建立空库时依次执行两个 SQL 文件一次。[Cloudflare D1 建库说明](https://developers.cloudflare.com/d1/get-started/)

中心发布后，首位管理员使用 `owner.txt` 的一次性邀请在 24 小时内注册密码或通行密钥，并离线保存恢复码。注册密码时使用生成邀请时指定的用户名。随后可从管理页面邀请其他用户、登记业务服务并授权。

后续由受信任的 D1 操作者显式授予全局管理员身份，须先核验账号的稳定用户 ID。

```sql
SELECT id,username,enabled FROM users WHERE username = '<核实的用户名>';
INSERT INTO administrators(uid)
SELECT id FROM users WHERE id = '<已核验的用户 ID>' AND enabled=1;
```

取消全局管理员权限可执行 `DELETE FROM administrators WHERE uid='<已核验的用户 ID>';`。普通用户直接访问或提交 `/account/admin` 应被拒绝。

### 3. Cloudflare GitHub 自动构建

进入 Workers & Pages，创建或选择目标 Worker，在 Settings → Build 连接 GitHub 并配置以下内容。

| 构建项 | 值 |
| --- | --- |
| GitHub 仓库 | `hyp0selenia/1017key` |
| Production branch | `main` |
| Root directory | `auth` |
| Build variables | `NODE_VERSION=24.18.0`、`D1_DATABASE_ID=<实际 UUID>`、`AUTH_ORIGIN=<正式中心 HTTPS origin>`、`TURNSTILE_SITE_KEY=<真实 Site Key>` |
| Build command | `npm ci && npm test && npm run build:production` |
| Deploy command | `npx wrangler deploy --config wrangler.production.jsonc` |
| 非生产分支 | 关闭自动发布，避免预览 Worker 访问生产身份库 |

`build:production` 根据构建变量生成 Git 忽略的生产配置并执行 dry-run 构建，最终发布由 Cloudflare Workers Builds 的 Deploy command 完成。正式中心域名、实际数据库 UUID 及 Site Key 均通过部署配置提供；`TURNSTILE_SECRET` 和 `PASSWORD_PEPPER` 在 Worker 的 Variables and Secrets 单独配置。

合入生产分支触发部署，检查 Cloudflare Builds 记录的 Git SHA 与实际 Worker 发布版本。[Workers Builds 配置](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Service Binding RPC](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/)

### 4. 开通业务服务

在正式中心登录 `/account`，通过 `/account/admin` 邀请用户、登记真实业务域名和回调、配置 Secret、授权及启用。各业务 Worker 按 [双文件接入手册](sdk/readme.md) 接入并发布，核对域名、运行时 Secrets 和 `AUTH` 绑定。

生产环境须记录中心及业务 Git SHA、Cloudflare 部署记录和正式域名，并完成下文[开发与验收](#开发与验收)中的业务验证。审计默认保留 30 天，每小时限量清理过期记录。身份验证失败时检查 Turnstile hostname、运行密钥、D1 绑定和 Worker CPU 用量。

## v1 RPC 契约

1017Key 采用自有 v1 协议，支持下文定义的授权、会话及退出接口。使用 Unix 秒，到点失效。ID 为不透明的 1–128 字符；应用 ID 格式 `[a-z][a-z0-9-]{0,31}`。token、state、verifier、challenge、code、密钥、CSRF 均为 32 字节随机值或等长摘要的无填充 base64url。URL ≤ 2048 字符；除另有注明，字段均必填非空。所有身份响应为 `no-store`、`no-referrer`。

| Cookie | 有效期 |
| --- | --- |
| 中心 `__Host-1017k` | 30 天 |
| 应用 `__Host-1017s` | 最长 7 天 |
| 事务 `__Host-t-` + state | 300 秒，最多 4 份 |

以上 Cookie 均为 `Secure; HttpOnly; SameSite=Lax; Path=/` 的 Host-only Cookie，省略 Domain。

### 顶层导航

- `GET /auth/login` 可带 `returnTo`，接受不超过 512 字节的站内路径与查询串，默认 `/`。拒绝网络路径、反斜线和认证路径。
- SDK 303 跳转中心 `/authorize`，参数为 `client_id`、`redirect_uri`（逐字登记的业务 origin + `/auth/callback`）、`response_type=code`、`state`、`code_challenge`（SHA256(verifier) 的 base64url）及 `code_challenge_method=S256`。`prompt` 可省（自动后交互）、`none`（禁止交互）、`login`（强制交互）。重复参数、停用应用或回调不符返回 400。
- 有效中心主会话和显式授权才能返回 `/auth/callback?state=原值`，并追加互斥的 `code` 或 `error`（`access_denied` 403、`login_required` 401、`cancelled` 400）。授权码绑定应用、主会话、回调与挑战，60 秒内单次兑换。成功 303 回原路径，失败停止跳转。
- `GET /auth/account?section=profile|security|devices|apps` 303 跳转中心对应 `/account/` 页面，默认 `profile`。
- 无授权时中心可以显示 403 拒绝页，由「返回应用」携带 `access_denied` 和原 state，禁止直接重启授权；取消登录时通过一次性 `/resume` 事务返回 `cancelled`。

### 同源 JSON 与内部 Service Binding

业务端仅经 `AUTH` Service Binding 调用 `1017-key.AuthService`，每个调用传入 `version: 1`、`clientId` 和 `clientSecret`，以及下表追加字段。成功响应为 HTTP 200 `{ok:true,data}`，失败响应为 `{ok:false,error:{code,message}}`，安全错误文案不超过 160 字符。

| 业务路由 | RPC | 追加输入 | data |
| --- | --- | --- | --- |
| 回调内部 | `exchangeCode` | code, redirectUri, verifier | `{sessionToken,user}` |
| GET `/auth/me` | `verifySession` | sessionToken | `{user}` |
| GET `/auth/apps` | `getAuthorizedApps` | sessionToken | `{apps}` |
| POST `/auth/logout` | `revokeAppSession` | sessionToken | `{signedOut:true}` |
| POST `/auth/logout-global` 或 `/auth/logout-all` | `createLogoutTransaction` | sessionToken, scope=`global` 或 `all` | `{continueUrl}` |

`GET /auth/csrf` 验证应用会话后返回 `data={csrfToken}`。

- `user` 包含 `id, username, displayName, avatar, appId, role, permissions, sessionExpiresAt`。姓名、用户名最多 128 字符；role 为字符串，permissions 为数组，均使用最多 64 字符的角色或权限项，权限数组最多 64 项。
- `apps` 的元素包含 `{id,name,url,icon}`，name 最多 128 字符，url 为登记的 HTTPS 首页。avatar 和 icon 可以为 null 或可信 HTTPS URL。
- 认证类 POST 均需应用会话、精确 Origin、`X-CSRF-Token`（会话 HMAC），忽略正文。本地退出会清除应用凭据，远端异常返回 503 `revoke_unknown`。
- 全局退出须顶层导航到中心 `/logout?t=token`，事务有效期 120 秒，绑定应用、当前主会话及操作。GET 仅显示确认页；POST 验证同一主会话、Origin 和表单 CSRF。`all` 还需当次密码或通行密钥验证及 Turnstile。完成、取消、过期、拒绝或故障均进入对应的公开结果页（200/200/400/403/503）。

| HTTP 状态 | 错误码 |
| --- | --- |
| 400 | invalid_request / invalid_grant（含重放） |
| 401 | unauthenticated（缺少、过期或撤销；清应用 Cookie） |
| 403 | forbidden（禁用、未授权或 CSRF 失败） |
| 405 | method |
| 429 | rate_limited |
| 503 | invalid_client（配置错误）、unavailable（格式异常或默认 3 秒超时）、revoke_unknown（撤销未确认） |

只读调用可在限流或临时故障后退避重试；写操作超时结果未确认，禁止自动重试；授权码兑换失败重新登录。

## 认证时序

### 首次登录

```mermaid
sequenceDiagram
应用->>中心: authorize S256
中心->>用户: 邀请和验证
用户->>中心: 用户名密码或通行密钥
中心->>Turnstile: Siteverify
Turnstile-->>中心: 安全验证结果
中心->>应用: code 与 state
应用->>中心: exchangeCode
应用->>用户: 303 原路径
```

### 自动登录

```mermaid
sequenceDiagram
用户->>应用: 深层链接
应用->>中心: 顶层 authorize
中心->>应用: 主会话有效且授权，返回 code
应用->>中心: 兑换独立会话
```

### 退出

```mermaid
sequenceDiagram
用户->>应用: POST CSRF
应用->>中心: 本地撤销或创建事务
用户->>中心: 全局确认 POST；全设备另验证密码或通行密钥及 Turnstile
中心->>用户: 结果页
```

### 故障

```mermaid
sequenceDiagram
应用->>中心: verifySession
中心-->>应用: 拒绝或超时
应用->>用户: 403 或 503，停止跳转
```

## 开发与验收

- 修改前检查 `git status`，以 [v1 RPC 契约](#v1-rpc-契约) 和现有消费者测试为准。对外行为变化须同步 SDK、类型声明、契约、接入手册及回归验证。
- 数据库表与索引统一定义在 `auth/schema.sql`，确保本地测试、初始化步骤与数据库定义一致。
- 端到端测试直接执行接入手册中 `<!-- worker-example -->` 标记的 Worker 代码块，修改手册时保留标记和可运行示例。
- 应用和中心使用独立 Host-only Cookie，中心独占身份 D1 绑定。授权码必须单次兑换。服务停用及撤权须在下一次校验生效，服务端按需重新验证身份状态。
- 管理写操作须验证中心会话、管理员权限、Origin 和 CSRF。应用密钥只保存摘要。

提交说明应记录变更及原因，验收与发布时逐项核对：

- [ ] 从干净检出执行 `npm run check`，独立验证 SDK 双文件，记录测试结果和未覆盖范围。
- [ ] 验证管理员邀请、登记、授权、重复登记、密钥交付、停用与撤权，确认普通用户被拒绝管理。
- [ ] 验证密码注册、登录、修改、恢复，通行密钥注册及登录，以及安全验证 token 缺失、错误和重放。
- [ ] 验证匿名 API 401、深层页面返回、业务写入、CSRF、未授权、错误回调与凭据，以及各类退出和跨应用登录。
- [ ] SDK 行为改动已同步 v1 契约、类型声明与双文件手册；未提交敏感数据或本机构建产物。
- [ ] 涉及发布时，记录项目 Git SHA、双文件路径、管理入口、中心和业务实际发布的 Git SHA、Cloudflare 构建记录与正式域名实测结果，标明实现、发布和验证状态。

本地实验使用虚拟认证器及模拟 Siteverify。正式 Turnstile Widget、物理通行密钥、生产发布及真实业务操作须在实际环境验证。

### 安全问题报告

发现可能泄露账号、会话或应用凭据的问题，通过 [GitHub 私密漏洞报告](https://github.com/hyp0selenia/1017key/security/advisories/new) 联系维护者。若入口未启用，请通过维护者公开联系方式索取私密通道。

提交受影响版本、影响范围和脱敏复现步骤。邀请码、恢复码、Cookie、认证请求、数据库导出、Secrets 及真实用户信息均不得进入公开 Issue、PR、日志或截图。测试使用独立临时库与虚拟认证器。
