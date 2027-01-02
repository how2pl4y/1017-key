# 1017K 统一通行证

1017K 统一通行证是一个运行在 Cloudflare 上的统一认证服务。用户可以用一个账号和多种登录凭据访问已授权的应用，应用通过服务端 SDK 接入统一登录，无需各自维护密码和登录会话。

- 用户支持密码、WebAuthn 通行密钥、恢复密钥和多设备会话。
- 管理员可以邀请用户、登记应用、编辑服务信息、管理权限组授予、变更及撤销、停用服务及轮换应用密钥。
- 认证中心使用 Cloudflare Workers、D1、R2 和 Turnstile，业务 Worker 通过 Service Binding 调用认证服务。

本仓库包含认证中心、业务接入 SDK（服务端 SDK 和浏览器账号组件）以及本地验收测试。使用自己的 Cloudflare 账户即可部署。

[权限组规范](#权限组规范) · [部署认证中心](#部署认证中心) · [首次注册](#首次注册) · [账号与安全设置](#账号与安全设置) · [接入业务应用](#接入业务应用) · [本地开发](#本地开发) · [更新和维护](#更新和维护)

## 权限组规范

1017K 默认采用以下三种标准权限组。

| 权限组 | 权限范围 |
| --- | --- |
| `admin` | 管理员，拥有全部应用及管理权限，包括 1017K 中心管理和各应用的管理功能。 |
| `user` | 普通用户，拥有已获授权应用的普通使用权限。 |
| `guest` | 访客，仅拥有应用明确开放的公开访问权限。 |

未登录用户、没有获得应用授权的用户以及应用授权被撤销的用户，均按该应用的 `guest` 权限处理。应用可以完全不开放任何公开功能。未验证的身份只允许公开访问，认证失败和中心异常时受保护操作仍须拒绝。

### 权限管理职责

- 1017K 中心默认仅负责标准权限组的授予、变更和撤销。
- 各应用自行定义每个标准权限组对应的具体功能权限，通过 `1017k.js` 接入层取得可信身份和权限组，在应用服务端完成权限映射和校验。具体路由、操作、资源归属、租户、ACL、配额等业务规则由应用定义并执行。
- 对有特殊需求的应用，1017K 中心保留自定义权限分组及详细功能权限的管理能力。应用可按需使用自定义组及权限项，并在接入层定义其映射和校验规则。标准组的基本权限范围仍适用。
- 权限组名称与自定义权限项均区分大小写。未识别的组只允许已明确公开的访问。

当前 v1 兼容配置中，中心管理身份由 `administrators` 维护，应用授权中的 `role` 和 `permissions` 分别保存组名和可选的详细权限。落实全局 `admin` 时，需同时配置中心管理身份及所有应用的 `admin` 授权，并在新增应用时补齐授权。全局 `admin` 变更或撤销时需同步更新中心管理身份及全部应用授权。已有自定义角色应依据确认后的业务权限映射处理。SDK 的身份认证接口保留原有会话和错误语义，`guest` 是应用侧的有效访问级别。

## 部署认证中心

### 1. 准备资源

部署前需要一个 Cloudflare 账户、已经接入 Cloudflare 且处于 Active 状态的域名、Git 和 Node.js 24.18.0 或更新的兼容版本。

打开 [Cloudflare Dashboard](https://dash.cloudflare.com/)，准备以下资源。如果已经创建了同名资源，可以直接使用。

| 资源 | 配置 |
| --- | --- |
| Worker | 创建一个名为 `1017-key` 的 Worker，可先部署 Hello World 模板 |
| D1 数据库 | 创建名为 `1017-key` 的空数据库，记录数据库 UUID，认证中心绑定名为 `DB` |
| R2 存储桶 | 创建或复用私有存储桶 `1017-key`，Worker 通过 `AVATARS` 绑定读写头像 |
| 自定义域名 | 选择一个正式的认证中心子域名，例如 `key.example.com`，部署时替换为自己的实际域名 |
| Turnstile | 创建 Managed Widget，并将实际认证中心主机名添加到 Hostnames，记录 Site Key 和 Secret Key |

在首次发布时，Wrangler 会为认证中心配置自定义域名和 HTTPS。若已经在 Worker 的 Domains & Routes 中关联了相同域名，可以复用现有配置。 [自定义域名配置](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Turnstile 配置](https://developers.cloudflare.com/turnstile/get-started/)

### 2. 下载项目并登录 Cloudflare

以下命令以 Windows PowerShell 7 为例。在此终端继续执行后续步骤，环境变量会在当前会话中保留。

如果打算自己维护项目版本，可以先在 GitHub Fork 本仓库，再将 clone 地址换成自己的仓库地址。

```powershell
git clone https://github.com/hyp0selenia/1017-key.git
cd 1017-key/auth
npm ci
npx wrangler login
npx wrangler whoami
```

已有 Cloudflare API Token 的操作者可以跳过 `wrangler login`，在当前终端隐藏输入 Token，再确认认证身份。

```powershell
$env:CLOUDFLARE_API_TOKEN = Read-Host 'Cloudflare API Token' -MaskInput
npx wrangler whoami
```

Token 需要对应账户的 Workers、D1 和域名部署权限。如果该登录身份可访问多个 Cloudflare 账户，请设置 `CLOUDFLARE_ACCOUNT_ID` 为目标账户 ID。

### 3. 生成生产配置和首位管理员邀请

在 `auth/` 目录中执行。中心地址填写完整的 HTTPS origin，例如 `https://key.your-domain.tld`，末尾无需斜线。请填写实际域名及真实的 Turnstile Site Key。

```powershell
$env:AUTH_ORIGIN = Read-Host '认证中心 HTTPS 地址'
$env:D1_DATABASE_ID = Read-Host 'D1 数据库 UUID'
$env:TURNSTILE_SITE_KEY = Read-Host 'Turnstile Site Key'

$owner = Read-Host '首位管理员用户名'
$delivery = Join-Path $env:LOCALAPPDATA ('1017-key-setup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))

node prepare-production.js $env:D1_DATABASE_ID $owner $delivery
npm run build:production
```

`prepare-production.js` 会在用户目录下创建一个新的交付目录，并生成以下文件。

| 文件 | 用途 |
| --- | --- |
| `auth/wrangler.production.jsonc` | 根据实际域名、D1 UUID 和 Site Key 生成的生产配置，用于构建和部署 |
| `$delivery/owner.txt` | 首位全局管理员的 43 位一次性邀请码 |
| `$delivery/seed.sql` | 创建首位管理员和邀请记录的初始化 SQL |

请妥善保管交付目录，并确保以上文件中的敏感内容留在本地。生产 Wrangler 配置已加入 `.gitignore`。

`npm run build:production` 执行生产配置校验和构建预检，成功后继续初始化数据库。

### 4. 初始化生产 D1

仅在首次部署到空数据库时执行本节。若 D1 已存在用户或业务记录，先保留现有数据库并核对其结构。

```powershell
npx wrangler d1 execute 1017-key --remote --config wrangler.production.jsonc --command "SELECT name FROM sqlite_master WHERE type='table' AND name<>'_cf_KV' ORDER BY name"
```

确认数据库中尚无项目表后，依次导入数据库结构和首位管理员记录。

```powershell
npx wrangler d1 execute 1017-key --remote --config wrangler.production.jsonc --file './schema.sql'
npx wrangler d1 execute 1017-key --remote --config wrangler.production.jsonc --file (Join-Path $delivery 'seed.sql')
```

两条命令均须执行成功。`owner.txt` 对应的邀请从第二条命令成功导入时起有效 24 小时，管理员可在认证中心上线后使用它注册。[D1 建库说明](https://developers.cloudflare.com/d1/get-started/)

可以在 D1 中确认管理员已创建且邀请有效。

```powershell
npx wrangler d1 execute 1017-key --remote --config wrangler.production.jsonc --command "SELECT u.username, i.exp > unixepoch() AS invitation_active FROM users u JOIN administrators a ON a.uid = u.id JOIN invites i ON i.uid = u.id"
```

查询应返回前面指定的用户名，`invitation_active` 为 `1`。

### 5. 设置运行时密钥并发布

认证中心需要以下两个运行时 Secret。密钥值由具有管理权限的操作者保管。

| Secret 名称 | 来源 |
| --- | --- |
| `TURNSTILE_SECRET` | 创建 Turnstile Widget 时得到的 Secret Key |
| `PASSWORD_PEPPER` | 独立生成的 32 字节随机值，以无填充 base64url 表示，共 43 字符 |

可以在首次部署时使用 Wrangler 的 `--secrets-file` 同时上传代码与密钥。以下命令生成新的密码密钥，将它备份到交付目录，并以隐藏输入方式读取 Turnstile Secret Key。

```powershell
$pepper = node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
$turnstileSecret = Read-Host 'Turnstile Secret Key' -MaskInput
$secretFile = Join-Path $delivery 'secrets.json'

Set-Content -LiteralPath (Join-Path $delivery 'password-pepper.txt') -Value $pepper -NoNewline
@{
    PASSWORD_PEPPER = $pepper
    TURNSTILE_SECRET = $turnstileSecret
} | ConvertTo-Json | Set-Content -LiteralPath $secretFile -Encoding utf8NoBOM

npx wrangler deploy --config wrangler.production.jsonc --secrets-file $secretFile
```

发布完成后，Wrangler 会显示自定义域名、Cron Trigger 和 Worker 版本 ID。在 Dashboard 中打开 `1017-key` 的 Settings → Variables and Secrets，确认 `PASSWORD_PEPPER` 和 `TURNSTILE_SECRET` 的类型均为 Secret。随后可以删除临时的 `secrets.json`，并将 `password-pepper.txt` 保存在受控的密钥备份位置。

运行一段时间后的认证中心必须继续使用已有的 `PASSWORD_PEPPER`。更换该值会使原有密码验证值失效，需要重置用户密码。[Workers Secrets 文档](https://developers.cloudflare.com/workers/configuration/secrets/)

### 6. 配置 GitHub 自动构建和发布

首次发布成功后，可以在 Cloudflare Dashboard 中打开 Worker `1017-key` → Settings → Build（Workers Builds），连接 GitHub 仓库。

GitHub Actions 的 [CI](.github/workflows/ci.yml) 在 `main` 推送、PR 和手动触发时运行完整 `npm run check`。正式发布由 Cloudflare Workers Builds 执行，发布后可分别在 GitHub Actions 和 Cloudflare 的 Builds、Deployments 中核对结果及 Git 提交。

| 设置项 | 填写内容 |
| --- | --- |
| GitHub 仓库 | `hyp0selenia/1017-key`，或你的 Fork |
| Production branch | `main` |
| Root directory | `auth` |
| Build command | `npm ci && npm test && npm run build:production` |
| Deploy command | `npx wrangler deploy --config wrangler.production.jsonc` |
| 非生产分支的自动发布 / Previews | 关闭 |

在 Build variables and secrets 中配置下列**构建变量**。这些值在每次 GitHub 构建时用于生成 `wrangler.production.jsonc`。

| 构建变量 | 值 |
| --- | --- |
| `NODE_VERSION` | `24.18.0` |
| `D1_DATABASE_ID` | 实际 D1 数据库 UUID |
| `AUTH_ORIGIN` | 认证中心实际 HTTPS origin |
| `TURNSTILE_SITE_KEY` | 实际 Turnstile Site Key |

Cloudflare 会为构建流程使用相应的部署 Token。`TURNSTILE_SECRET` 和 `PASSWORD_PEPPER` 已在上一步存入 Worker 的运行时 Secrets，后续普通发布会保留它们。关闭非生产分支的自动发布可以避免分支构建直接访问生产身份数据库。

保存配置后，从 Workers Builds 手动触发一次主分支构建，或者合入一次正常的 `main` 分支提交。确认 Build 显示成功，并检查当前 Worker 发布版本及正式域名。[Workers Builds 配置](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)

## 首次注册

1. 使用浏览器打开正式认证中心的 `/account` 页面。
2. 选择首页的「注册账号」，打开前面生成的 `owner.txt`，粘贴 43 位邀请码。
3. 选择「通行密钥」并创建通行密钥，或选择「密码」填写管理员指定用户名及 6–18 字符的密码。
4. 完成 Turnstile 安全验证，注册成功后离线保存页面给出的恢复密钥。
5. 登录后进入 `/account/admin` 的「服务管理」。现在可以邀请其他用户和登记业务应用。

如果仍在部署时使用的 PowerShell 窗口，可运行 `notepad (Join-Path $delivery 'owner.txt')` 打开邀请码文件。

## 账号与安全设置

认证中心中的主要页面如下。

| 路径 | 功能 |
| --- | --- |
| `/account` | 登录、注册及账号管理 |
| `/account/profile` | 个人资料 |
| `/account/security` | 密码、通行密钥、恢复密钥、设备与登录会话管理 |
| `/account/apps` | 查看已授权应用、权限组及可选的详细权限（普通用户只读） |
| `/account/admin` | 全局管理员的用户邀请及服务管理 |

常规登录使用用户名和密码，也可直接使用设备通行密钥。密码输入支持显示或隐藏。

管理员在「服务管理」展开「邀请用户」，输入用户名并创建一次性邀请码。将用户名和邀请码交给用户，在 24 小时内完成注册。注册账号后，用户须获得对应应用的有效授权才能使用非公开功能。无授权时按 `guest` 访问公开功能。

「安全设置」提供密码、通行密钥、恢复密钥和设备管理的快捷入口。设置或修改密码的表单按需展开，添加或移除通行密钥、修改密码及生成恢复密钥要求最近 5 分钟内完成身份验证。超过时限时，点击「重新验证」并完成验证后继续操作。至少保留一种可用的登录方式，增加密码或其他通行密钥后才可移除唯一的通行密钥。修改密码会使其他设备的会话失效，恢复账号会重新设置登录凭据并结束所有会话。

恢复账号时，选择登录页的「忘记密码或恢复账号」，粘贴最新恢复密钥，再选择密码或通行密钥作为新的登录方式。恢复时无需再次填写用户名。恢复密钥由 25 位字母数字组成，按 5 组排列，输入时可以忽略分隔符和字母大小写。

恢复密钥无有效期限，每个账号仅最新生成的一把密钥有效。成功恢复账号时会自动生成新的恢复密钥，也可以在「安全设置」中主动生成。安全设置以 UTC 显示上一次生成时间。生成时需要近期身份验证，页面仅在生成时展示完整密钥，可复制、打印或下载包含账号、生成时间、服务地址及密钥的 PDF。文件名为 `1017-key-用户名.pdf`，去除账号展示使用的 `@` 前缀，采用 Times New Roman 与宋体优先的衬线字体排版。下载和打印均在浏览器中完成。

个人资料页可上传、替换或删除头像，支持 PNG、JPG、WebP，原图最大 20 MB。浏览器在上传前保留宽高比，将最长边缩小至 384 像素以内并压缩至 128 KB 以内，优先使用 WebP 格式。压缩后的头像保存在私有 R2 存储桶，授权的业务应用可通过同源 `/auth/avatar` 获取当前用户的头像。已有头像可正常读取，重新上传时应用压缩。未上传或头像加载失败时显示用户名首字符，界面以 `@用户名` 展示账号。

### 应用授权与退出登录

「应用授权」显示已授予的应用、权限组、可选的详细权限及启用状态。已启用的服务可以通过「打开应用」访问。普通用户的应用授权页面为只读，授权及撤销操作由中心全局管理员在「服务管理」完成。

| 操作 | 影响范围 |
| --- | --- |
| 通行证页面右上角「退出登录」 | 当前浏览器的中心会话及关联业务会话 |
| 安全设置「注销设备」 | 指定设备的中心会话及关联业务会话 |
| 业务应用「仅退出此应用」 | 当前应用会话 |
| 业务应用「退出此浏览器中的全部应用」 | 当前浏览器的中心会话及关联业务会话 |
| SDK `/auth/logout-all` 接口 | 账号全部设备的会话，需要重新验证及 Turnstile |
| 全局管理员在中心应用授权页「退出应用」 | 该管理员账号在指定应用的所有设备会话，保留应用授权 |
| 管理员「撤销授权」或「停用服务」 | 分别撤销指定用户对该应用的授权（恢复为 `guest`），或停用该应用。对应业务会话失效 |

### 用户界面规范

- 品牌名称统一使用「1017K 统一通行证」，保留 `1017K` 与中文之间的空格。账号显示为 `@用户名`，稳定用户 ID 仅用于内部身份映射。
- 登录首页同时提供密码和通行密钥入口。在注册、恢复界面按需显示相应凭据与登录方式，保留用户名自动填充、密码显示切换和键盘操作。
- 账号页面采用桌面侧边导航、移动端底部导航，支持浅色与深色主题。站内页面切换时显示与目标内容匹配的加载骨架，账号页面保留导航区域；系统开启减少动态效果时使用静态骨架。网页采用随平台适配的系统字体栈，恢复密钥 PDF 使用独立的衬线字体栈。安全设置先展示当前状态，复杂表单按需展开。服务管理仅对全局管理员开放。
- 表单操作反馈使用顶部 Toast，支持关闭。身份验证过期的提示应提供重新验证入口，Turnstile、CSRF、通行密钥挑战过期和其他错误分别给出对应的处理信息。
- 修改登录、账号管理或恢复 PDF 时，检查桌面和移动端布局、深色模式、键盘操作、真实凭据流程及打印下载。业务账号 UI 组件的开发要求见 [SDK 手册](sdk/readme.md)。

## 接入业务应用

从同一 Git 提交中取得业务接入文件。

- [sdk/1017k.js](sdk/1017k.js) — 必需的服务端 SDK，无额外运行时依赖。
- [sdk/readme.md](sdk/readme.md) — 业务接入手册，含 AI Agent 接入提示词、可运行 Worker 示例、标准权限组及应用端权限映射、浏览器账号 UI 开发及验收规范。
- [sdk/1017k.d.ts](sdk/1017k.d.ts) — TypeScript 项目可同时使用类型声明。
- [sdk/1017k-ui.js](sdk/1017k-ui.js) — 可选的浏览器账号 UI，提供登录按钮、用户头像、账号菜单和退出操作。

### 使用 AI Agent 接入

将 SDK 文件与同版本的接入手册交给业务项目的 Agent，并提供实际的业务域名及认证中心 HTTPS origin。Agent 负责核对实际业务入口、原登录方式、权限组、账号与数据归属，完成 SDK 接入并交付应用登记信息、标准组与业务权限映射清单及验收结果。已有账号通过中心返回的稳定 `user.id` 与原业务账号关联。业务权限、租户、ACL 和既有机器 API 凭据按应用实际规则进行校验。SDK 手册中的「已调研项目的接入画像」记录已阅读的各项目 README、原有认证方式及未来接入重点，可作为实际改造前的参考。

业务 Worker 与认证中心 Worker 使用同一 Cloudflare 账户。两者通过命名 Service Binding 连接，浏览器通过各自 HTTPS 域名完成登录跳转。新增应用的管理流程在已部署的中心页面完成，业务代码及运行变量、Secret 和 Service Binding 配置由对应业务 Worker 发布。

### 登记应用与授权

以一个名为 `notes` 的应用为例，业务 Agent 应提供下列登记信息，示例域名均需替换为实际部署域名。

| 服务管理字段 | 示例 |
| --- | --- |
| 应用标识 APP_ID | `notes`，格式 `[a-z][a-z0-9-]{0,31}` |
| 显示名称 | 工作笔记 |
| 正式服务地址 | `https://notes.example.com/` |
| 精确回调地址 | `https://notes.example.com/auth/callback` |
| 应用密钥 APP_SECRET | 留空自动生成，或由操作者提供独立随机密钥 |

在「服务管理」的「邀请用户」下方展开「账号管理」，可以按用户名搜索其他账号、修改账号名、上传或移除头像。修改账号名保留原有应用授权。各应用独立管理授权，角色预填 `user`，权限框提示 `user`，留空表示无额外权限。

在账号详情中可禁用或启用用户。禁用会立即注销该用户所有设备的会话，保留登录凭据和各应用授权。重新启用后用户需重新登录，旧会话不会恢复。在各应用的「授予或更新用户权限」中，输入部分用户名可搜索已启用账号，点击候选项或用方向键和回车补齐。

变更账号状态、重置密码、重置恢复密钥和删除用户需要在管理员身份验证后的 5 分钟内完成。重置密码会注销目标用户的全部会话，保留通行密钥和恢复密钥。重置恢复密钥会使旧密钥失效，新密钥只显示一次。两种重置都会作废未使用的邀请码。删除用户须输入完整账号名并确认弹窗，删除后无法撤销。

管理员可以按以下顺序开通服务。

1. 登录认证中心，在 `/account/admin` 展开「登记新服务」，登记应用 ID、名称、正式 HTTPS 首页及精确回调地址。重复登记返回 409。
2. 生成应用密钥 `APP_SECRET`，将其保存为业务 Worker 的运行时 Secret。由认证中心生成的原始密钥仅在创建时显示一次。
3. 根据下表配置业务 Worker，并按接入手册在服务端处理认证路由、保护需要登录的页面与 API，校验业务的数据归属以及权限。
4. 在当前 v1 中心服务卡片展开「授予或更新用户权限」，填写已存在的用户名和标准组名（通常为 `user`），详细权限留空。特殊应用可另外填写自定义组名或逗号分隔的功能权限（例如 `read,write`）。保存后点击「启用服务」，新登记的服务初始为停用状态。
5. 发布业务 Worker，验证首次登录、已登录用户跨应用访问、未授权访问、注销和撤销授权。

| 业务 Worker 配置 | 类型 | 示例或来源 |
| --- | --- | --- |
| `APP_ID` | 运行变量 | `notes`，与中心登记一致 |
| `APP_ORIGIN` | 运行变量 | `https://notes.example.com`，无末尾斜线 |
| `AUTH_ORIGIN` | 运行变量 | `https://key.example.com`，实际认证中心 origin，无末尾斜线 |
| `AUTH` | Service Binding | `1017-key` Worker 的 `AuthService` 命名入口 |
| `APP_SECRET` | 运行时 Secret | 与中心登记时的应用密钥一致 |
| `TX_SECRET` | 运行时 Secret | 业务端独立生成，用于认证事务与 CSRF |

合并以下配置至业务 Worker 的 Wrangler 配置，并保留其现有业务绑定。

```jsonc
{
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

`APP_SECRET` 和 `TX_SECRET` 均为独立的随机 32 字节值，以无填充 base64url 表示（43 字符）。需要生成其中一项时，可执行 `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`，并在业务 Worker 的 Variables and Secrets 中配置为 Secret。轮换应用密钥时，在中心服务卡片提交新密钥，并同步更新业务 Worker 的 `APP_SECRET`。

应用按照[权限组规范](#权限组规范)在 `1017k.js` 接入层自行定义并校验功能权限。自定义组名和详细权限项最多 64 字符，每次授权最多 64 个权限项，填写时使用逗号分隔且无空格。各业务应用使用独立的会话 Cookie，业务认证通过服务端 `AUTH` 绑定完成。完整代码示例、权限矩阵和验收步骤见 [SDK 接入手册](sdk/readme.md)。

### 修改应用名称或域名

中心全局管理员可以在 `/account/admin` 的已登记服务卡片中展开「编辑服务信息」，修改显示名称或正式服务地址并保存。保存成功后原地更新服务卡片，保留当前滚动位置、已展开的表单及其他尚未保存的输入，便于连续编辑。

- 仅修改名称时，既有应用会话继续有效。
- 更换域名时，填写新的 HTTPS 服务首页地址（例如 `https://memo.example.com/`），中心会自动生成精确回调地址 `https://memo.example.com/auth/callback`，并使该应用的既有会话、授权码和退出事务失效。
- 域名变更时，须同步更新业务 Worker 的自定义域名及 `APP_ORIGIN`（例如 `https://memo.example.com`），发布后验证新域名的登录和退出流程。
- 应用标识 `APP_ID`、`APP_SECRET`、应用启用状态、用户授权、角色和权限均保持原值。业务端继续使用原有 `TX_SECRET` 和 `AUTH` Service Binding。

### 调整服务显示顺序

中心全局管理员可在「已登记服务」中按住服务卡片左侧的排序手柄上下拖动，松开后自动保存。鼠标、触屏和键盘上下方向键均可操作。此顺序同时用于中心的应用授权列表及 SDK `getApps()` 返回的授权应用列表，新登记的服务会出现在已排序服务之后。排序不会影响应用启用状态、权限或会话。

## 本地开发

在仓库根目录安装依赖并执行完整检查。

```sh
npm ci
npm ci --prefix auth
npx playwright install chromium
npm run check
```

在 Linux CI 环境中需要 Chromium 系统依赖时，可使用 `npx playwright install --with-deps chromium`。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 认证中心、初始化 SQL 和 SDK 单元测试 |
| `npm run build` | 浏览器脚本语法检查、认证中心 dry-run、服务端 SDK 和 UI 语法检查 |
| `npm run e2e` | D1、Service Binding、登录、权限、退出、SDK 接入和账号 UI 端到端测试 |
| `npm run check` | 依次执行上述测试及构建 |
| `npm run dev` | 启动带本地持久化数据的认证中心和两个测试应用，并打开专用测试浏览器 |

构建检查在内存或临时构建位置完成，生产发布由 Wrangler 从 Worker 源码打包。

运行 `npm run dev` 后，可以通过专用浏览器访问以下地址。

| 本地页面 | 地址 |
| --- | --- |
| 认证中心管理 | `https://key.sso.test:8443/account/admin` |
| Pan 测试应用 | `https://pan.sso.test:8443/files` |
| Chat 测试应用 | `https://chat.sso.test:8443/files` |
| 账号 UI 状态预览 | `https://pan.sso.test:8443/ui/demo/` |

本地管理员邀请码位于 `.local/invite`，数据库位于 `auth/.local/db`，R2 数据位于 `auth/.local/r2`，本地密码密钥位于 `auth/.local/password-pepper`。测试使用临时数据库，截图位于 `test-results/screens/`。生产环境持续启用 Turnstile，本地专用演练允许关闭它，自动测试另使用模拟 Siteverify 检查验证失败和重放行为。

<details>
<summary>本地 CLI 管理命令</summary>

先停止本地演练，再进入 `auth/` 执行。本组命令操作本地数据库，交付文件保存在 `auth/.local/delivery-*`。

| 命令 | 用途 |
| --- | --- |
| `npm run admin -- owner 用户名` | 初始化本地全局管理员并授权已登记应用 |
| `npm run admin -- administrator 用户名` | 将已有本地用户提升为全局管理员 |
| `npm run admin -- invite 用户名` | 创建邀请 |
| `npm run admin -- register pan` | 登记并启用测试应用 |
| `npm run admin -- grant 用户名 pan user` | 授予或更新标准权限组 |
| `npm run admin -- grant 用户名 pan editor read,write` | 特殊应用的自定义权限组及详细权限 |
| `npm run admin -- revoke 用户名 pan` | 撤销应用授权，访问级别恢复为 `guest` |
| `npm run admin -- disable 用户名` | 禁用本地用户并注销所有会话 |
| `npm run admin -- enable 用户名` | 重新启用本地用户 |
| `npm run admin -- rotate pan` | 轮换本地应用密钥 |

</details>

## 更新和维护

### 发布新版本

日常更新时，在仓库根目录执行 `npm run check`，通过后可使用 GitHub Desktop 提交并推送到 `main`。Cloudflare Workers Builds 会使用保存的构建变量重新生成生产配置并发布。已经初始化的 D1 和首位管理员只需保留原有数据，数据库结构有变更时使用与所发布版本匹配的数据库迁移方案。

从尚未支持服务排序的版本升级时，先在 `auth/` 目录使用现有生产配置执行以下迁移，再发布新 Worker。迁移可重复执行，新数据库的完整 `schema.sql` 已包含该表。

```powershell
npx wrangler d1 execute 1017-key --remote --config wrangler.production.jsonc --file './migrations/0001_app_order.sql'
```

需要手动重新发布既有实例时，在 `auth/` 目录配置当前生产环境的 `D1_DATABASE_ID`、`AUTH_ORIGIN` 和 `TURNSTILE_SITE_KEY`，使用已有运行时 Secrets，执行构建预检和发布命令。

```powershell
npm run build:production
npx wrangler deploy --config wrangler.production.jsonc
```

`auth/wrangler.production.jsonc` 由构建配置生成并受 `.gitignore` 保护。生产地址、资源 UUID 和运行时密钥通过 Cloudflare 配置维护，仓库文档和模板使用示例值。

发布完成后，请确认 Worker 当前版本、正式域名、Git 提交及构建记录，并实际检查以下操作。

- 认证中心页面和 Turnstile 正常加载。
- 管理员可以邀请用户、登记和授权服务，普通用户无法访问管理功能。
- 密码及通行密钥可以注册、登录和恢复，验证过期后可重新验证，Turnstile 完成后可继续操作。
- 恢复密钥的生成时间、最新密钥的唯一有效性、PDF 下载和打印正常，头像上传压缩及跨应用读取正常。
- 已授权用户按权限组映射访问对应功能，未登录和无授权用户仅可访问公开功能，受保护功能拒绝错误凭据、越权及无效 CSRF 请求。
- 停用服务、撤销授权和退出后，业务会话按预期失效。

### 常见问题

| 现象 | 检查位置 |
| --- | --- |
| 正式域名显示占位页面 | Workers Deployments、Domains & Routes 以及当前发布版本 |
| GitHub 自动构建失败 | Root directory 是否为 `auth`，Node 版本和四项构建变量是否齐全，Build 和 Deploy 命令是否正确 |
| 页面无法登录或注册 | `DB` 绑定是否指向正确的已初始化 D1，Turnstile 是否为 Managed，主机名和两项运行时 Secret 是否匹配 |
| 提示需要重新验证身份 | 安全设置的 5 分钟验证时限已到，点击 Toast 中的「重新验证」并继续原操作 |
| 显示安全验证过期、失效或已使用 | 等待新的 Turnstile 验证完成后再次操作，核对 widget 主机名、Site Key、Secret 和 action |
| 页面登录状态变化或超时 | 刷新页面，使用当前会话的 CSRF 表单重新操作 |
| 首次注册邀请码无效 | D1 是否已导入 `seed.sql`，邀请码是否过期或已使用，密码注册的用户名是否与初始化时相同 |
| 恢复密钥无法使用 | 在账号恢复入口使用最新的 25 位恢复密钥，核对该账号是否已再次生成密钥或完成恢复 |
| 头像上传失败或业务页面无头像 | `AVATARS` 是否绑定私有 R2 存储桶，源图片格式和大小是否合规，业务 `/auth/avatar` 是否经过 SDK |
| 业务应用返回 401 | 会话缺失、过期或已撤销，重新登录 |
| 业务应用返回 403 | 服务是否启用、用户是否已获得应用授权，检查角色权限和 Origin/CSRF |
| 业务应用返回 503 | 检查中心是否可用、`APP_SECRET` 是否匹配、`AUTH` Service Binding 是否指向同一账户内的命名入口 |
| 授权后仍无法完成登录 | 核对 `APP_ID`、两个 HTTPS origin、精确的 `/auth/callback` 地址与业务 Worker 认证路由 |

### 数据与安全

- 保留生产 D1、私有 R2 头像数据和有效的 `PASSWORD_PEPPER` 备份，以便恢复账号数据。头像对象按稳定用户 ID 存储在 `avatars/` 前缀下，恢复时保持身份记录与头像对象对应。在处理已有数据时，避免再次执行首位管理员初始化 SQL。
- `auth/schema.sql` 定义当前完整数据库结构，用于新数据库初始化。既有数据库的结构检查及迁移需与目标版本配套，保留 `users`、`administrators`、应用登记、授权、登录凭据和头像对应关系。恢复密钥表只保存哈希、用户 ID 与 `generated_at`，`recovery_one_per_user` 唯一索引保证每个账号最多存在一条记录。
- 生产环境的密码验证使用独立随机盐、5,000 次 PBKDF2-HMAC-SHA256 和独立服务端 HMAC 密钥。当前工作因子针对个人项目与 Workers Free CPU 预算设定，登录另有 Turnstile 和 IP/用户名限流。正式运行时请检查实际 CPU 时间和账号安全需求。[Workers CPU 限制](https://developers.cloudflare.com/workers/platform/limits/)
- 认证中心独占身份数据库。应用密钥仅保存摘要，应用使用独立的 HTTPS Host-only Cookie。审计记录默认保留 30 天，每小时限量清理过期记录。
- 生产环境的登录、注册、恢复、修改密码、添加通行密钥和全设备退出均受 Turnstile 保护。服务端验证 hostname、action 和 token 的一次性使用。

可在 D1 控制台用下列只读 SQL 核对恢复密钥表及其约束。

```sql
PRAGMA table_info(recovery);
PRAGMA index_list(recovery);
SELECT COUNT(*) AS invalid_generated_at FROM recovery WHERE generated_at IS NULL OR generated_at <= 0;
SELECT uid, COUNT(*) AS total FROM recovery GROUP BY uid HAVING COUNT(*) > 1;
```

当前结构包含 `generated_at` 字段和 `recovery_one_per_user` 唯一索引。无效生成时间的数量应为 0，重复记录查询应返回空结果。

后续需要增加全局管理员时，应先由受信任的 D1 操作者核实目标用户的稳定 ID，再操作 `administrators` 表。当前 v1 中全局管理身份与应用组名分别存储。授予全局 `admin` 后需配置全部应用的 `admin` 授权。

```sql
SELECT id, username, enabled FROM users WHERE username = '<核实的用户名>';

INSERT INTO administrators(uid)
SELECT id FROM users WHERE id = '<已核验的用户 ID>' AND enabled = 1;
```

如需撤销该用户的中心管理身份，可执行以下 SQL，并同步变更或撤销该用户在各应用的 `admin` 授权。

```sql
DELETE FROM administrators WHERE uid = '<已核验的用户 ID>';
```

安全漏洞可通过 [GitHub 私密漏洞报告](https://github.com/hyp0selenia/1017-key/security/advisories/new) 联系维护者，提供受影响版本和脱敏复现步骤。请勿在公开 Issue、PR、日志或截图中提交邀请码、恢复密钥、Cookie、认证请求、数据库导出、Secrets 和真实用户信息。

## 项目结构

```text
auth/                  认证中心 Worker、账户页面和 D1 数据库
  src/                 认证、RPC、管理与页面模板
    assets/            浏览器脚本、恢复密钥 PDF 生成器和样式
    layout.js          通用页面、登录界面、账号导航与恢复密钥模板
    web.js             页面路由、验证流程、账号设置和会话管理
    management.js      服务管理界面与管理操作
  schema.sql           数据库表和索引
  prepare-production.js  生产初始化及首次邀请
  configure-build.js     从构建变量生成生产配置
  wrangler.jsonc       Worker 配置模板
sdk/                   业务 SDK 与开发规范
  1017k.js             服务端认证 SDK
  1017k.d.ts           服务端 SDK 类型声明
  1017k-ui.js          可选的浏览器账号组件
  readme.md            接入、UI 开发与验收规范
tests/                 SDK、RPC 契约和端到端测试
  e2e/fixtures/        仅供本地开发、账号 UI 预览及端到端测试的业务页面
.github/workflows/     GitHub CI
```

认证中心的主要入口位于 [auth/src/1017key.js](auth/src/1017key.js)，业务 SDK 位于 [sdk/1017k.js](sdk/1017k.js)，账号 UI 组件位于 [sdk/1017k-ui.js](sdk/1017k-ui.js)。认证中心网页设计与交互脚本随仓库保存于 `auth/src/layout.js`、`auth/src/web.js`、`auth/src/management.js`、`auth/src/assets/style.txt` 和 `auth/src/assets/browser.txt`。协议及安全行为由 [v1 RPC 契约](#v1-rpc-契约) 和现有测试共同定义。修改 SDK 或 UI 对外行为时，应同步对应的类型声明、[SDK 开发规范](sdk/readme.md)和回归测试。接入手册中的 `<!-- worker-example -->` 标记供端到端测试执行完整示例。

## v1 RPC 契约

<details>
<summary>展开协议字段与错误码</summary>

1017K 统一通行证采用自有 v1 协议，支持下文定义的授权、会话及退出接口。使用 Unix 秒，到点失效。ID 为不透明的 1–128 字符；应用 ID 格式 `[a-z][a-z0-9-]{0,31}`。token、state、verifier、challenge、code、应用密钥、CSRF 均为 32 字节随机值或等长摘要的无填充 base64url。URL ≤ 2048 字符；除另有注明，字段均必填非空。所有身份响应为 `no-store`、`no-referrer`。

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
- `GET /auth/account?section=profile|security|devices|apps` 303 跳转中心对应 `/account/` 页面，默认 `profile`。原 `devices` 入口跳转至 `/account/security#devices`。
- 无授权时中心可以显示 403 拒绝页，由「返回应用」携带 `access_denied` 和原 state，禁止直接重启授权；取消登录时通过一次性 `/resume` 事务返回 `cancelled`。

### 同源 JSON 与内部 Service Binding

业务端仅经 `AUTH` Service Binding 调用 `1017-key.AuthService`，每个调用传入 `version: 1`、`clientId` 和 `clientSecret`，以及下表追加字段。成功响应为 HTTP 200 `{ok:true,data}`，失败响应为 `{ok:false,error:{code,message}}`，安全错误文案不超过 160 字符。

| 业务路由 | RPC | 追加输入 | data |
| --- | --- | --- | --- |
| 回调内部 | `exchangeCode` | code, redirectUri, verifier | `{sessionToken,user}` |
| GET `/auth/me` | `verifySession` | sessionToken | `{user}` |
| GET `/auth/avatar` | `getAvatar` | sessionToken | `{image:{type,bytes}｜null}`，业务路由返回图片或 HTTP 404 |
| GET `/auth/apps` | `getAuthorizedApps` | sessionToken | `{apps}` |
| POST `/auth/logout` | `revokeAppSession` | sessionToken | `{signedOut:true}` |
| POST `/auth/logout-global` 或 `/auth/logout-all` | `createLogoutTransaction` | sessionToken, scope=`global` 或 `all` | `{continueUrl}` |

`GET /auth/csrf` 验证应用会话后返回 `data={csrfToken}`。

- `user` 包含 `id, username, displayName, avatar, appId, role, permissions, sessionExpiresAt`。姓名、用户名最多 128 字符；`role` 为组名字符串，`permissions` 为详细权限数组（默认标准组可用空数组），组名和权限项最多 64 字符，权限数组最多 64 项。匿名或无授权访问的 `guest` 级别由应用端处理，当前 v1 不为匿名请求返回虚构的用户对象。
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

</details>
