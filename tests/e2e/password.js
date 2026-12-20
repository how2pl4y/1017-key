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
          "  reset() { window.__token = window.__action + '.' + crypto.randomUUID(); }",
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
  await page.locator("[name=invite]").fill(code);
  await page.locator("summary").filter({ hasText: "设置密码" }).click();
  await page.locator("[name=register-username]").fill(user);
  await page.locator("[name=new-password]").fill(password);
  await page.locator("[name=confirm-password]").fill(password);
  await page.locator("[data-action=password-register]").click();
  await page.locator("#continue:visible").waitFor();
  const recovery = (await page.locator("output").textContent())
    .split("：")
    .at(-1);
  assert.match(recovery, /^[\w-]{43}$/);
  await page.locator("#continue").click();
  await page.waitForURL(deep);
  return recovery;
}
async function login(page, password, success = true) {
  await page.goto(deep);
  await page.waitForFunction(() => !!window.__token);
  await page.locator("[name=username]").fill(username);
  await page.locator("[name=password]").fill(password);
  const token = await page.evaluate(() => window.__token);
  await page.locator("[data-action=password-login]").click();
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
    (await l.db.prepare("SELECT count(*) n FROM invites").first()).n,
    1,
  );
  const recovery = await register(page, l.invite, firstPassword);
  assert.equal(await api(page), 200);
  const verifier = (
    await l.db.prepare("SELECT verifier FROM passwords").first()
  ).verifier;
  assert.match(verifier, /^pbkdf2-sha256-5000-hmac-v1\$/);
  assert(!verifier.includes(firstPassword));
  await page.goto(key + "/account/admin");
  await page.getByRole("heading", { name: "服务管理" }).waitFor();
  const inviteForm = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "创建邀请码" }) });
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
  await service
    .locator("input[name=username]:not([type=hidden])")
    .fill("普通用户");
  await service.locator("[name=role]").fill("reader");
  await service.getByRole("button", { name: "授予或更新权限" }).click();
  await service.getByText("普通用户", { exact: true }).waitFor();
  const { page: member } = await open();
  await member.goto(deep);
  await member.waitForFunction(() => !!window.__token);
  await register(member, memberInvite, firstPassword, "普通用户");
  assert.equal(await api(member), 200);
  assert.equal((await member.goto(key + "/account/admin")).status(), 403);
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

  await other.goto(key + "/account/security");
  await other.waitForFunction(() => !!window.__token);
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
  await register(page, recovery, restoredPassword);
  assert.equal(await api(page), 200);
  assert.equal(
    await l.db
      .prepare("SELECT uid FROM recovery WHERE hash=?")
      .bind(await hash(recovery))
      .first(),
    null,
  );
  await login(other, secondPassword, false);
  await login(other, restoredPassword);
  assert.equal(await api(other), 200);
  console.log("PASS one-time password recovery");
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
} finally {
  await l.close();
}
