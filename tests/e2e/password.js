import assert from "node:assert/strict";
import { local, url } from "./local.js";
import { hash } from "../../auth/src/common.js";

const l = await local(false, true);
const key = url("key"),
  pan = url("pan"),
  chat = url("chat"),
  deep = pan + "/files/password?q=1";
const username = "测试用户";
const firstPassword = "Flow42";
const secondPassword = "Cloud-forest-2026!";
const restoredPassword = "MoonRiver!2026";
const recoveryPattern = /^[A-HJ-NP-Z2-9]{5}(?:-[A-HJ-NP-Z2-9]{5}){4}$/;

// With the network deliberately disabled, exercise the production widget
// lifecycle using a browser mock and the Worker's Siteverify fetch mock.
async function open() {
  const context = await l.browser.newContext();
  await context.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js**",
    (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: [
          "window.turnstile = {",
          "  render(element, options) {",
          "    window.__action = options.action;",
          "    this.reset();",
          "    element.textContent = '安全验证（测试）';",
          "    return 'test-widget';",
          "  },",
          "  getResponse() { return window.__token; },",
          "  isExpired() { return window.__expired === true; },",
          "  reset() { window.__expired = false; window.__token = window.__action + '.' + crypto.randomUUID(); }",
          "};",
          "window.on1017TurnstileReady();",
        ].join("\n"),
      }),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  return { context, page };
}
const api = async (page) => (await page.goto(pan + "/auth/me")).status();
async function register(page, code, password, user = username) {
  const recovering = recoveryPattern.test(code);
  await page
    .locator(
      "#auth-login-actions [data-auth-mode=" +
        (recovering ? "recover" : "register") +
        "]",
    )
    .click();
  await page.locator("[name=invite]").fill(code);
  await page.locator("[data-enroll-method=password]").click();
  if (!recovering) await page.locator("[name=register-username]").fill(user);
  await page.locator("[name=new-password]").fill(password);
  await page.locator("[name=confirm-password]").fill(password);
  await page.locator("[name=confirm-password]").press("Enter");
  await page.locator("#continue:visible").waitFor();
  const recovery = await page.locator("#recovery-code").inputValue();
  assert.match(recovery, recoveryPattern);
  await page.locator("#continue").click();
  await page.waitForURL(deep);
  return recovery;
}
async function login(page, password, success = true, account = username) {
  await page.goto(deep);
  await page.waitForFunction(() => !!window.__token);
  await page.locator("[name=username]").fill(account);
  await page.locator("[name=password]").fill(password);
  const token = await page.evaluate(() => window.__token);
  await page.locator("[name=password]").press("Enter");
  if (success) await page.waitForURL(deep);
  else {
    await page
      .locator("output")
      .filter({ hasText: "身份验证未通过" })
      .waitFor();
    await page.waitForFunction(
      (previous) => window.__token !== previous,
      token,
    );
  }
}
const post = (page, input) =>
  page.evaluate(async (data) => {
    const r = await fetch("/password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...data,
        csrf: document.querySelector("[name=csrf]").value,
      }),
    });
    return r.status;
  }, input);

try {
  const { page } = await open();
  await page.goto(deep);
  await page.waitForFunction(() => !!window.__token);
  const originalToken = await page.evaluate(() => window.__token);
  const registration = {
    action: "password-register",
    username,
    invite: l.invite,
    password: firstPassword,
    confirm: firstPassword,
  };
  for (const token of [
    "",
    "invalid",
    "security.wrong-action",
    "auth.wrong-host",
  ])
    assert.equal(await post(page, { ...registration, turnstile: token }), 403);
  assert.equal(
    await post(page, { ...registration, turnstile: "auth.network-failure" }),
    503,
  );
  for (const password of ["12345", "a".repeat(19)]) {
    assert.equal(
      await post(page, {
        ...registration,
        password,
        confirm: password,
        turnstile: "auth.length-" + password.length,
      }),
      400,
    );
  }
  assert.equal(
    await post(page, {
      ...registration,
      username: "",
      turnstile: "auth.registration-needs-username",
    }),
    403,
  );
  assert.equal(
    (await l.db.prepare("SELECT count(*) n FROM invites").first()).n,
    1,
  );
  const initialRecovery = await register(page, l.invite, firstPassword);
  assert.equal(await api(page), 200);
  const verifier = (
    await l.db.prepare("SELECT verifier FROM passwords").first()
  ).verifier;
  assert.match(verifier, /^pbkdf2-sha256-5000-hmac-v1\$/);
  assert(!verifier.includes(firstPassword));

  const keySecurity = key + "/account/security";
  await page.goto(keySecurity);
  await page.waitForFunction(() => !!window.__token);
  await page.getByRole("button", { name: "生成新的恢复密钥" }).click();
  await page.locator("#recovery-code:visible").waitFor();
  const manuallyRotated = await page.locator("#recovery-code").inputValue();
  assert.match(manuallyRotated, recoveryPattern);
  assert.notEqual(manuallyRotated, initialRecovery);
  await Promise.all([
    page.waitForNavigation(),
    page.locator("#continue").click(),
  ]);
  await page.waitForURL(keySecurity);
  await page.waitForFunction(() => !!window.__token);
  const rotations = await page.evaluate(async () =>
    Promise.all(
      ["security.rotate-a", "security.rotate-b"].map(async (turnstile) => {
        const response = await fetch("/account/recovery", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            csrf: document.querySelector("[name=csrf]").value,
            turnstile,
          }),
        });
        return {
          status: response.status,
          key: (await response.json()).recovery,
        };
      }),
    ),
  );
  assert(
    rotations.every(
      (result) => result.status === 200 && recoveryPattern.test(result.key),
    ),
  );
  const activeKeys = (
    await l.db.prepare("SELECT hash,generated_at FROM recovery").all()
  ).results;
  assert.equal(activeKeys.length, 1);
  assert(activeKeys[0].generated_at > 0);
  const rotatedDigests = await Promise.all(
    rotations.map((result) => hash(result.key)),
  );
  assert(rotatedDigests.includes(activeKeys[0].hash));
  const recovery = rotations[rotatedDigests.indexOf(activeKeys[0].hash)].key;
  const obsolete = rotations.find((result) => result.key !== recovery).key;
  assert.notEqual(await hash(initialRecovery), activeKeys[0].hash);
  assert.notEqual(await hash(manuallyRotated), activeKeys[0].hash);
  console.log(
    "PASS manual and concurrent recovery key rotation, only latest is valid",
  );

  await page.goto(key + "/account/admin");
  await page.getByRole("heading", { name: "服务管理" }).waitFor();
  const inviteForm = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "创建邀请码" }) });
  await page.locator(".admin-invite > summary").click();
  await inviteForm.locator("[name=username]").fill("普通用户");
  await inviteForm.getByRole("button", { name: "创建邀请码" }).click();
  const memberInvite = await page.locator("input[readonly]").inputValue();
  const invited = await l.db
    .prepare(
      "SELECT i.hash FROM invites i JOIN users u ON i.uid=u.id WHERE u.username=?",
    )
    .bind("普通用户")
    .first();
  assert.equal(invited.hash, await hash(memberInvite));
  await page.getByRole("link", { name: "已保存，返回服务管理" }).click();
  const service = page
    .locator("article.service")
    .filter({ hasText: "1017Pan" });
  await service.locator(".grant-editor > summary").click();
  const lookup = service.getByRole("combobox");
  await lookup.fill("普通");
  await service.getByRole("option", { name: "普通用户" }).click();
  assert.equal(await lookup.inputValue(), "普通用户");
  await lookup.fill("通用");
  await service.getByRole("option", { name: "普通用户" }).waitFor();
  await lookup.press("ArrowDown");
  await lookup.press("Enter");
  assert.equal(await lookup.inputValue(), "普通用户");
  assert.equal(await service.locator("[name=role]").inputValue(), "user");
  assert.equal(
    await service.locator("[name=permissions]").getAttribute("placeholder"),
    "user",
  );
  await service.locator("[name=role]").fill("reader");
  await service.getByRole("button", { name: "授予或更新权限" }).click();
  await service.getByText("@普通用户", { exact: true }).waitFor();
  const { page: member } = await open();
  await member.goto(deep);
  await member.waitForFunction(() => !!window.__token);
  await register(member, memberInvite, firstPassword, "普通用户");
  assert.equal(await api(member), 200);
  assert.equal((await member.goto(key + "/account/admin")).status(), 403);
  assert.equal(
    (await member.goto(key + "/account/admin/usernames?q=test")).status(),
    403,
  );
  console.log(
    "PASS web user invitation, explicit app access and ordinary user isolation",
  );
  await page.goto(chat + "/files");
  assert.equal(new URL(page.url()).origin, chat);
  console.log("PASS password invitation registration, SSO and administration");

  const { page: other } = await open();
  await other.goto(deep);
  await other.waitForFunction(() => !!window.__token);
  assert.equal(
    await post(other, {
      action: "password-login",
      username,
      password: firstPassword,
      turnstile: originalToken,
    }),
    403,
  );
  await login(other, "wrongPass42", false);
  await login(other, firstPassword);
  assert.equal(await api(other), 200);
  console.log(
    "PASS Turnstile missing, invalid, wrong hostname/action, replay, password login and retry",
  );

  await page.goto(key + "/account/security#devices");
  assert.equal(await page.locator("input[name=device]").count(), 2);
  const otherDevice = page
    .locator("form")
    .filter({ hasText: /设备 [A-Za-z0-9_-]{6}/ });
  await otherDevice.getByRole("button", { name: "注销设备" }).click();
  await page.waitForFunction(
    () =>
      location.hash === "#devices" &&
      document.querySelectorAll("input[name=device]").length === 1,
  );
  assert.equal(await api(other), 401);
  assert.equal(await api(page), 200);
  await login(other, firstPassword);
  console.log("PASS device revocation from security settings");

  await other.goto(key + "/account/security");
  await other.waitForFunction(() => !!window.__token);
  await other.locator("#password-editor > summary").click();
  await other.locator("[name=new-password]").fill(secondPassword);
  await other.locator("[name=confirm-password]").fill(secondPassword);
  const changed = other.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/password" &&
      r.request().method() === "POST",
  );
  await other.locator("[data-action=password-change]").click();
  assert.equal((await changed).status(), 200);
  assert.notEqual(
    (
      await l.db
        .prepare(
          "SELECT p.verifier FROM passwords p JOIN users u ON p.uid=u.id WHERE u.username=?",
        )
        .bind(username)
        .first()
    ).verifier,
    verifier,
  );
  assert.equal(await api(page), 401);
  await login(page, firstPassword, false);
  await login(page, secondPassword);
  assert.equal(await api(page), 200);
  console.log(
    "PASS password change invalidates previous credentials and sessions",
  );

  await page.goto(deep);
  const exit = await page.evaluate(async () => {
    const { data } = await (await fetch("/auth/csrf")).json();
    return (
      await (
        await fetch("/auth/logout-all", {
          method: "POST",
          headers: { "X-CSRF-Token": data.csrfToken },
        })
      ).json()
    ).data.continueUrl;
  });
  await page.goto(exit);
  await page.waitForFunction(() => !!window.__token);
  await page.locator("[name=password]").fill(secondPassword);
  await page.locator("[data-action=password-all]").click();
  await page.waitForURL(key + "/done");
  assert.equal(await api(page), 401);
  assert.equal(await api(other), 401);
  assert.equal(await api(member), 200);
  console.log("PASS password-confirmed logout on all devices");

  await page.goto(deep);
  await page.waitForFunction(() => !!window.__token);
  assert.equal(
    await post(page, {
      ...registration,
      invite: obsolete,
      turnstile: "auth.obsolete-recovery",
    }),
    403,
  );
  assert.equal(
    await post(page, {
      ...registration,
      invite: recovery,
      username: "另一个用户",
      turnstile: "auth.wrong-recovery-username",
    }),
    403,
  );
  const replacementRecovery = await register(
    page,
    recovery,
    restoredPassword,
    "",
  );
  assert.notEqual(replacementRecovery, recovery);
  assert.equal(await api(page), 200);
  assert.equal(
    await l.db
      .prepare("SELECT uid FROM recovery WHERE hash=?")
      .bind(await hash(recovery))
      .first(),
    null,
  );
  assert(
    await l.db
      .prepare("SELECT uid FROM recovery WHERE hash=? AND generated_at>0")
      .bind(await hash(replacementRecovery))
      .first(),
  );
  const { page: replay } = await open();
  await replay.goto(deep);
  await replay.waitForFunction(() => !!window.__token);
  await replay.locator("#auth-login-actions [data-auth-mode=recover]").click();
  await replay.locator("[name=invite]").fill(recovery);
  await replay.locator("[data-enroll-method=password]").click();
  await replay.locator("[name=new-password]").fill(restoredPassword);
  await replay.locator("[name=confirm-password]").fill(restoredPassword);
  await replay.locator("[data-action=password-register]").click();
  await replay
    .locator("output")
    .filter({ hasText: "恢复密钥已失效" })
    .waitFor();
  await login(other, secondPassword, false);
  await login(other, restoredPassword);
  assert.equal(await api(other), 200);
  console.log("PASS one-time password recovery");

  await l.db.prepare("DELETE FROM limits").run();
  const cdp = await other.context().newCDPSession(other);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const security = key + "/account/security";
  await other.goto(security);
  await other.waitForFunction(() => !!window.__token);
  const masterCookie = (await other.context().cookies(key)).find(
    (cookie) => cookie.name === "__Host-1017k",
  );
  await l.db
    .prepare("UPDATE masters SET recent=unixepoch()-301 WHERE hash=?")
    .bind(await hash(masterCookie.value))
    .run();
  const add = other.locator("[data-action=add]");
  const previousViewport = other.viewportSize();
  await other.setViewportSize({ width: 320, height: 640 });
  await add.click();
  await other
    .locator("output")
    .filter({ hasText: "请点击“重新验证”" })
    .waitFor();
  const notification = other.locator("#toast[data-visible]");
  assert(
    await notification.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom < innerHeight && rect.top < 40;
    }),
  );
  assert.equal(await other.locator("#toast-reverify").isVisible(), true);
  await notification.getByRole("link", { name: "重新验证" }).click();
  if (previousViewport) await other.setViewportSize(previousViewport);
  await other.waitForFunction(() => !!window.__token);
  assert.equal(
    await other.locator("#auth-title").textContent(),
    "重新验证身份",
  );
  assert.equal(await other.locator("[name=username]").inputValue(), username);
  await other.locator("[name=username]").fill(username);
  await other.locator("[name=password]").fill(restoredPassword);
  await other.locator("[data-action=password-login]").click();
  await other.waitForURL(security);
  await other.waitForFunction(() => !!window.__token);

  const expiredToken = await other.evaluate(() => {
    window.__expired = true;
    return window.__token;
  });
  await add.click();
  await other.locator("output").filter({ hasText: "安全验证已失效" }).waitFor();
  await other.waitForFunction(
    (token) => window.__token !== token,
    expiredToken,
  );
  await other.evaluate(() => {
    window.__token = "security.expired";
  });
  await add.click();
  await other.locator("output").filter({ hasText: "失效或已使用" }).waitFor();
  await other.waitForFunction(() => window.__token !== "security.expired");
  await other.evaluate(() => {
    window.__token = "security.wrong-host";
  });
  await add.click();
  await other
    .locator("output")
    .filter({ hasText: "与当前页面不匹配" })
    .waitFor();
  await other.waitForFunction(() => window.__token !== "security.wrong-host");
  const began = other.waitForResponse(
    (r) => new URL(r.url()).pathname === "/begin" && r.status() === 200,
  );
  const finished = other.waitForResponse(
    (r) => new URL(r.url()).pathname === "/finish" && r.status() === 200,
  );
  await add.click();
  assert.equal(
    (await (await began).json()).options.rp.name,
    "1017K 统一通行证",
  );
  await finished;
  await other.getByRole("button", { name: "移除", exact: true }).waitFor();
  console.log(
    "PASS fresh verification after expiry and successful passkey enrollment with Turnstile",
  );

  await other.goto(pan + "/files");
  await other.goto(chat + "/files");
  await other.goto(key + "/account/profile");
  const profileId = (
    await l.db
      .prepare("SELECT id FROM users WHERE username=?")
      .bind(username)
      .first()
  ).id;
  assert.equal(await other.title(), "1017K 统一通行证");
  assert(!(await other.locator("main").textContent()).includes(profileId));
  assert(!(await other.locator("main").textContent()).includes("用户 ID"));
  assert.equal(
    await other.evaluate(async () => (await fetch("/account/logout")).status),
    405,
  );
  assert.equal(
    await other.evaluate(
      async () =>
        (
          await fetch("/account/logout", {
            method: "POST",
            body: new URLSearchParams({ csrf: "invalid" }),
          })
        ).status,
    ),
    403,
  );
  await other.getByRole("button", { name: "退出登录", exact: true }).click();
  await other.getByRole("heading", { name: "登录 1017K 统一通行证" }).waitFor();
  assert(
    !(await other.context().cookies(key)).some(
      (c) => c.name === "__Host-1017k",
    ),
  );
  assert.equal(await api(other), 401);
  assert.equal((await other.goto(chat + "/auth/me")).status(), 401);
  assert.equal(await api(page), 200);

  await other.goto(deep);
  await other.waitForFunction(() => !!window.__token);
  await other.locator("[data-action=login]").click();
  await other.waitForURL(deep);
  assert.equal(await api(other), 200);
  console.log(
    "PASS account logout revokes this browser only and fresh passkey login",
  );

  await l.db.prepare("DELETE FROM limits").run();
  await other.goto(key + "/login");
  await other.waitForFunction(() => !!window.__token);
  await other.locator("#auth-login-actions [data-auth-mode=recover]").click();
  await other.locator("[name=invite]").fill(replacementRecovery);
  await other.locator("[data-action=register]").click();
  await other.locator("#recovery-code:visible").waitFor();
  const finalRecovery = await other.locator("#recovery-code").inputValue();
  assert.match(finalRecovery, recoveryPattern);
  assert.notEqual(finalRecovery, replacementRecovery);
  await other.locator("#continue").click();
  await other.waitForURL(key + "/account");
  assert.equal(
    (
      await l.db
        .prepare(
          "SELECT count(*) n FROM passwords p JOIN users u ON u.id=p.uid WHERE u.username=?",
        )
        .bind(username)
        .first()
    ).n,
    0,
  );
  assert.equal(await api(page), 401);
  console.log(
    "PASS rotated recovery code replaces password with passkey on an existing device",
  );

  const memberUid = (
    await l.db.prepare("SELECT id FROM users WHERE username='普通用户'").first()
  ).id;
  await member.goto(key + "/account/security");
  await member.waitForFunction(() => !!window.__token);
  await member.getByRole("button", { name: "生成新的恢复密钥" }).click();
  await member.locator("#recovery-code:visible").waitFor();
  const latestMemberKey = await member.locator("#recovery-code").inputValue();
  assert.match(latestMemberKey, recoveryPattern);
  assert.equal(
    (
      await l.db
        .prepare("SELECT generated_at FROM recovery WHERE uid=?")
        .bind(memberUid)
        .first()
    ).generated_at * 1000,
    Date.parse(
      await member.locator("#recovery-created").getAttribute("datetime"),
    ),
  );
  assert.equal(
    (
      await l.db
        .prepare("SELECT count(*) n FROM recovery WHERE uid=?")
        .bind(memberUid)
        .first()
    ).n,
    1,
  );
  console.log("PASS recovery key records generation time");

  const contenders = await Promise.all([open(), open()]);
  await Promise.all(
    contenders.map(async ({ page }) => {
      await page.goto(key + "/login");
      await page.waitForFunction(() => !!window.__token);
    }),
  );
  const attempts = await Promise.all(
    contenders.map(({ page }, index) =>
      page.evaluate(
        async ({ key, password }) => {
          const response = await fetch("/password", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action: "password-register",
              username: "",
              password,
              confirm: password,
              invite: key,
              csrf: document.querySelector("[name=csrf]").value,
              turnstile: window.__token,
            }),
          });
          return {
            status: response.status,
            key: (await response.json()).recovery,
          };
        },
        { key: latestMemberKey, password: "RacePassword" + index },
      ),
    ),
  );
  assert.deepEqual(
    attempts.map((attempt) => attempt.status).sort(),
    [200, 403],
  );
  const winner = attempts.find((attempt) => attempt.status === 200).key;
  const memberKeys = (
    await l.db
      .prepare("SELECT hash,generated_at FROM recovery WHERE uid=?")
      .bind(memberUid)
      .all()
  ).results;
  assert.equal(memberKeys.length, 1);
  assert.equal(memberKeys[0].hash, await hash(winner));
  assert(memberKeys[0].generated_at > 0);
  console.log("PASS simultaneous recovery attempts consume one key only once");

  await l.db.prepare("DELETE FROM limits").run();
  const { page: limited } = await open();
  await limited.goto(key + "/account");
  for (let attempt = 0; attempt < 13; attempt++) {
    const status = await post(limited, {
      action: "password-login",
      username: "rate-test",
      password: "short",
      turnstile: "auth.rate-test-" + attempt,
    });
    assert.equal(status, attempt < 12 ? 403 : 429);
  }
  console.log("PASS password rate limit");
  await l.db.prepare("DELETE FROM limits").run();
  await other.goto(key + "/account/admin");
  const panel = other.locator("#accounts");
  await panel.locator("> summary").click();
  await panel.locator("[name=q]").fill("普通");
  await panel.getByText("搜索", { exact: true }).click();
  await other.waitForURL(/q=.+#accounts/);
  await panel.locator("a.account-row").click();
  const submit = async (label) => {
    await Promise.all([
      other.waitForEvent("load"),
      panel.getByRole("button", { name: label, exact: true }).click(),
    ]);
  };
  const owner = (await l.db.prepare("SELECT uid FROM administrators").first())
    .uid;
  const mutate = (uid, confirm) =>
    other.evaluate(
      async (data) =>
        (
          await fetch("/account/admin", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...data,
              action: "user.delete",
              csrf: document.querySelector("[name=csrf]").value,
            }),
          })
        ).status,
      { uid, confirm },
    );
  await panel.locator("[name=name]").fill("新账号");
  assert.equal(await mutate(owner, username), 403);
  assert.equal(await mutate(memberUid, "错误名称"), 409);
  await submit("保存账号名");
  assert.equal(await panel.locator("[name=name]").inputValue(), "新账号");
  await panel.locator("[name=avatar]").setInputFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      await other.evaluate(
        () => document.createElement("canvas").toDataURL().split(",")[1],
      ),
      "base64",
    ),
  });
  await submit("上传头像");
  await panel.locator(".avatar img").waitFor();
  await submit("移除头像");
  assert.equal(await panel.locator(".avatar img").count(), 0);
  await panel.getByText("重置密码", { exact: true }).click();
  await panel.locator("[name=password]").fill(firstPassword);
  await panel.locator("[name=confirm]:visible").fill(firstPassword);
  await panel.getByText("确认重置密码").click();
  await other.locator("output").filter({ hasText: "密码已重置" }).waitFor();
  assert.equal(
    (
      await l.db
        .prepare("SELECT count(*) n FROM masters WHERE uid=?")
        .bind(memberUid)
        .first()
    ).n,
    0,
  );
  const devices = [(await open()).page, (await open()).page];
  for (const device of devices) {
    await login(device, firstPassword, true, "新账号");
    assert.equal(await api(device), 200);
  }
  const grants = async () =>
    (
      await l.db
        .prepare("SELECT * FROM grants WHERE uid=? ORDER BY app")
        .bind(memberUid)
        .all()
    ).results;
  const before = await grants();
  assert.ok(before.length);
  await submit("禁用用户");
  await panel.getByText("已禁用", { exact: true }).waitFor();
  assert.deepEqual(await grants(), before);
  assert.equal(
    (
      await l.db
        .prepare("SELECT count(*) n FROM masters WHERE uid=?")
        .bind(memberUid)
        .first()
    ).n,
    0,
  );
  for (const device of devices) assert.equal(await api(device), 401);
  await login((await open()).page, firstPassword, false, "新账号");
  const suggestions = () =>
    other.evaluate(async () =>
      (await fetch("/account/admin/usernames?q=新账号")).json(),
    );
  assert.deepEqual(await suggestions(), []);
  await submit("启用用户");
  await panel.getByText("已启用", { exact: true }).waitFor();
  assert.deepEqual(await suggestions(), ["新账号"]);
  assert.deepEqual(await grants(), before);
  for (const device of devices) assert.equal(await api(device), 401);
  await login(devices[0], firstPassword, true, "新账号");
  assert.equal(await api(devices[0]), 200);
  console.log(
    "PASS grant lookup, multi-device disable, preserved grants and fresh login after re-enable",
  );
  await panel.getByText("重置恢复密钥", { exact: true }).click();
  await panel.getByText("生成新恢复密钥").click();
  const reset = await other.locator("input[readonly]").inputValue();
  assert.match(reset, recoveryPattern);
  assert.equal(
    (
      await l.db
        .prepare("SELECT hash FROM recovery WHERE uid=?")
        .bind(memberUid)
        .first()
    ).hash,
    await hash(reset),
  );
  await other.getByText("已保存，返回服务管理").click();
  await panel.getByText("删除用户", { exact: true }).click();
  await panel.locator(".account-delete input[name=confirm]").fill("新账号");
  other.once("dialog", (dialog) => dialog.dismiss());
  await panel.getByText("永久删除用户").click();
  assert.ok(
    await l.db
      .prepare("SELECT id FROM users WHERE id=?")
      .bind(memberUid)
      .first(),
  );
  other.once("dialog", (dialog) => dialog.accept());
  await submit("永久删除用户");
  assert.equal(
    await l.db
      .prepare("SELECT id FROM users WHERE id=?")
      .bind(memberUid)
      .first(),
    null,
  );
  console.log(
    "PASS admin search, self protection, rename, avatar, credentials and confirmed deletion",
  );
} finally {
  await l.close();
}
