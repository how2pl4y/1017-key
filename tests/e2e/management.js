import assert from "node:assert/strict";
import { hash, rand } from "../../auth/src/common.js";
import { url } from "./local.js";

export async function management(page, context, local, uid) {
  const key = url("key"),
    notes = url("notes"),
    admin = key + "/account/admin";
  const db = local.db;
  const secret = local.credentials.notes.APP_SECRET;
  await db.prepare("DELETE FROM limits").run();
  const api = await context.newPage();
  assert.equal((await api.goto(notes + "/api/profile")).status(), 401);
  await page.goto(key + "/account");
  await page.getByRole("link", { name: "服务管理" }).click();
  await page.waitForURL(admin);
  assert.equal(page.url(), admin);
  const register = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "登记服务" }) });
  await page.locator(".admin-register > summary").click();
  await register.locator("[name=id]").fill("notes");
  await register.locator("[name=name]").fill("工作笔记");
  await register.locator("[name=url]").fill(notes + "/");
  await register.locator("[name=redirect]").fill(notes + "/auth/callback");
  await register.locator("[name=secret]").fill(secret);
  await register.getByRole("button", { name: "登记服务" }).click();
  await page.waitForURL(admin);
  await page.getByRole("heading", { name: "工作笔记" }).waitFor();
  const app = async () =>
    db.prepare("SELECT * FROM apps WHERE id='notes'").first();
  assert.equal((await app()).enabled, 0);
  assert.equal((await app()).digest, await hash(secret));
  assert(!(await page.content()).includes(secret));
  const orderedIds = () =>
    page
      .locator("[data-service-list] > [data-app-id]")
      .evaluateAll((cards) => cards.map((card) => card.dataset.appId));
  const savedOrder = () =>
    page.getByText("服务顺序已保存。", { exact: true }).waitFor();
  assert.deepEqual(await orderedIds(), ["chat", "notes", "pan"]);
  const panHandle = page.getByRole("button", { name: "调整 1017Pan 的排序" });
  await panHandle.press("ArrowUp");
  await savedOrder();
  await page.reload();
  assert.deepEqual(await orderedIds(), ["chat", "pan", "notes"]);

  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1280, height: 1800 });
  await panHandle.scrollIntoViewIfNeeded();
  const source = await panHandle.boundingBox();
  const target = await page.locator('[data-app-id="chat"]').boundingBox();
  await page.mouse.move(
    source.x + source.width / 2,
    source.y + source.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(target.x + 40, target.y + 20, { steps: 12 });
  await page.mouse.up();
  await savedOrder();
  await page.setViewportSize(viewport);
  await page.reload();
  assert.deepEqual(await orderedIds(), ["pan", "chat", "notes"]);
  const postOrder = (order, csrfOverride) =>
    page.evaluate(
      async ({ order, csrfOverride }) => {
        const csrf =
          csrfOverride ?? document.querySelector("[name=csrf]").value;
        const response = await fetch("/account/admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reorder", order, csrf }),
        });
        return response.status;
      },
      { order, csrfOverride },
    );
  assert.equal(await postOrder(["pan", "pan", "notes"]), 409);
  assert.equal(await postOrder(["pan", "chat"]), 409);
  assert.equal(await postOrder(["pan", "chat", "missing"]), 409);
  assert.equal(await postOrder(["chat", "notes", "pan"], rand()), 403);
  assert.deepEqual(
    (
      await db.prepare("SELECT app FROM app_order ORDER BY position").all()
    ).results.map(({ app }) => app),
    ["pan", "chat", "notes"],
  );
  const post = (values, options = {}) =>
    page.evaluate(
      async ({ values, options }) => {
        const csrf = document.querySelector("[name=csrf]").value;
        const r = await fetch("/account/admin", {
          method: "POST",
          body: new URLSearchParams({ csrf, ...values }),
          redirect: "manual",
          ...options,
        });
        return r.status;
      },
      { values, options },
    );
  const duplicate = {
    action: "register",
    id: "notes",
    name: "duplicate",
    url: notes + "/",
    redirect: notes + "/auth/callback",
    secret: rand(),
  };
  assert.equal(await post(duplicate), 409);
  assert.equal((await app()).digest, await hash(secret));
  assert.equal(
    await post({ action: "enable", id: "notes", csrf: rand() }),
    403,
  );
  const csrf = await page.locator("[name=csrf]").first().inputValue();
  const cookies = await context.cookies(key);
  const request = (origin) =>
    local.mf.dispatchFetch(admin, {
      method: "POST",
      redirect: "manual",
      headers: {
        origin,
        cookie: cookies.map((c) => c.name + "=" + c.value).join("; "),
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ action: "enable", id: "notes", csrf }),
    });
  assert.equal((await request("https://evil.example")).status, 403);
  await db.prepare("DELETE FROM administrators WHERE uid=?").bind(uid).run();
  assert.equal(await post({ action: "enable", id: "notes" }), 403);
  assert.equal(await postOrder(["chat", "notes", "pan"]), 403);
  assert.equal(
    await post({ action: "update", id: "notes", name: "未经授权", url: notes }),
    403,
  );
  assert.equal((await page.goto(admin)).status(), 403);
  await page.goto(key + "/account/apps");
  assert.equal(await page.getByRole("link", { name: "服务管理" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "退出应用" }).count(), 0);
  assert.deepEqual(
    await page
      .locator(".app-authorization .app-launch")
      .evaluateAll((links) => links.map((link) => link.href)),
    [url("pan") + "/", url("chat") + "/"],
  );
  const authorized = page
    .locator(".app-authorization")
    .filter({ hasText: "1017Pan" });
  await authorized.waitFor();
  assert.match(await authorized.innerText(), /owner/);
  assert.match(await authorized.innerText(), /权限/);
  assert.equal(
    await authorized
      .getByRole("link", { name: "打开 1017Pan" })
      .getAttribute("href"),
    url("pan") + "/",
  );
  // An application owner role does not grant center administration.
  for (const route of [
    "/account/apps",
    "/account/profile",
    "/account/security",
  ]) {
    assert.equal(
      await page.evaluate(async (route) => {
        const csrf = document.querySelector("[name=csrf]").value;
        const response = await fetch(route, {
          method: "POST",
          body: new URLSearchParams({ csrf, app: "pan" }),
          redirect: "manual",
        });
        return response.status;
      }, route),
      403,
    );
  }
  await db.prepare("INSERT INTO administrators VALUES(?)").bind(uid).run();
  await page.goto(key + "/account/apps");
  assert(
    await page.getByRole("button", { name: "退出应用" }).first().isVisible(),
  );
  await page.goto(admin);
  const service = page
    .locator("article.service")
    .filter({ has: page.locator('input[name="id"][value="notes"]') });
  await service.getByRole("button", { name: "启用服务" }).click();
  await service.getByRole("button", { name: "停用服务" }).waitFor();
  // No grant yet, even though there is a current center session.
  await api.goto(notes + "/workspace/deep?q=1");
  await api.getByText("此账号尚未获准使用该应用").waitFor();
  await api.getByText("返回应用").click();
  assert.equal(new URL(api.url()).pathname, "/auth/callback");
  await service.locator(".grant-editor > summary").click();
  await service.locator("[name=username]").fill("测试用户");
  await service.locator("[name=role]").fill("member");
  await service.locator("[name=permissions]").fill("write");
  await service.getByRole("button", { name: "授予或更新权限" }).click();
  await service.getByRole("button", { name: "撤销授权" }).waitFor();
  const auth = (await local.mf.getBindings("notes")).AUTH;
  const verifier = rand();
  const params = {
    client_id: "notes",
    redirect_uri: notes + "/auth/callback",
    response_type: "code",
    state: rand(),
    code_challenge: await hash(verifier),
    code_challenge_method: "S256",
  };
  const authorize = (values) =>
    local.mf.dispatchFetch(key + "/authorize?" + new URLSearchParams(values), {
      redirect: "manual",
      headers: {
        cookie: cookies.map((c) => c.name + "=" + c.value).join("; "),
      },
    });
  assert.equal(
    (await authorize({ ...params, redirect_uri: notes + "/wrong" })).status,
    400,
  );
  const approval = await authorize(params);
  assert.equal(approval.status, 303);
  const code = new URL(approval.headers.get("Location")).searchParams.get(
    "code",
  );
  const exchange = {
    version: 1,
    clientId: "notes",
    clientSecret: secret,
    code,
    redirectUri: params.redirect_uri,
    verifier,
  };
  assert.equal(
    (await auth.exchangeCode({ ...exchange, clientSecret: rand() })).error.code,
    "invalid_client",
  );
  assert.equal(
    (await auth.exchangeCode({ ...exchange, redirectUri: notes + "/wrong" }))
      .error.code,
    "invalid_grant",
  );
  const deep = notes + "/workspace/deep?q=1";
  await api.goto(deep);
  await api.waitForURL(deep);
  const operation = (path, csrf = true) =>
    api.evaluate(
      async ({ path, csrf }) => {
        const token = csrf
          ? (await (await fetch("/auth/csrf")).json()).data.csrfToken
          : "";
        const r = await fetch(path, {
          method: "POST",
          headers: { "X-CSRF-Token": token },
          body: "grid",
        });
        return r.status;
      },
      { path, csrf },
    );
  assert.equal(await operation("/api/preferences", false), 403);
  assert.equal(await operation("/api/preferences"), 200);
  assert.equal((await api.goto(notes + "/api/profile")).status(), 200);
  const editor = service.locator(".service-editor");
  const otherEditor = page.locator('[data-app-id="pan"] .service-editor');
  await otherEditor.locator("summary").click();
  await otherEditor.locator("[name=name]").fill("尚未保存的服务名称");
  await page.evaluate(() => {
    window.serviceEditContext = "preserved";
  });
  const saveInfo = async (name, address) => {
    if (!(await editor.locator("[name=url]").isVisible()))
      await editor.locator("summary").click();
    await editor.locator("[name=name]").fill(name);
    await editor.locator("[name=url]").fill(address);
    const save = editor.getByRole("button", { name: "保存服务信息" });
    await save.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => scrollY);
    await save.click();
    await service.getByRole("heading", { name }).waitFor();
    await page.getByText("服务信息已保存。", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => window.serviceEditContext),
      "preserved",
    );
    assert(await editor.locator("[name=url]").isVisible());
    assert(await save.isEnabled());
    assert.equal(await editor.locator("[name=name]").inputValue(), name);
    assert.equal(
      await editor.locator("[name=url]").inputValue(),
      new URL(address).origin + "/",
    );
    assert.equal(
      await service.locator("[data-app-url]").textContent(),
      new URL(address).origin + "/",
    );
    assert.equal(
      await service.locator("[data-app-redirect]").textContent(),
      new URL(address).origin + "/auth/callback",
    );
    assert.equal(
      await otherEditor.locator("[name=name]").inputValue(),
      "尚未保存的服务名称",
    );
    assert(await otherEditor.locator("[name=name]").isVisible());
    assert(Math.abs((await page.evaluate(() => scrollY)) - scrollBefore) <= 4);
  };
  const beforeEdit = await app();
  const sessionToken = (await context.cookies(notes)).find(
    (cookie) => cookie.name === "__Host-1017s",
  ).value;
  assert.equal(
    (
      await auth.createLogoutTransaction({
        version: 1,
        clientId: "notes",
        clientSecret: secret,
        sessionToken,
        scope: "global",
      })
    ).ok,
    true,
  );
  const pendingCount = async (table) =>
    (
      await db
        .prepare(`SELECT count(*) n FROM ${table} WHERE app='notes'`)
        .first()
    ).n;
  await saveInfo("云笔记", notes + "/");
  assert.deepEqual(await app(), { ...beforeEdit, name: "云笔记" });
  await editor.locator("[name=name]").fill("待修正的名称");
  await editor.locator("[name=url]").fill(url("pan"));
  await editor.getByRole("button", { name: "保存服务信息" }).click();
  await page
    .getByText("用户名、应用标识、服务地址或回调已登记，原记录未覆盖。", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    await editor.locator("[name=name]").inputValue(),
    "待修正的名称",
  );
  assert.equal(await editor.locator("[name=url]").inputValue(), url("pan"));
  assert.equal(
    await service.locator("[data-app-name]").textContent(),
    "云笔记",
  );
  assert.equal(
    await page.evaluate(() => window.serviceEditContext),
    "preserved",
  );
  assert.equal((await api.goto(notes + "/api/profile")).status(), 200);
  assert((await pendingCount("exits")) > 0);
  const pending = await authorize(params);
  const pendingCode = new URL(pending.headers.get("Location")).searchParams.get(
    "code",
  );
  const update = { action: "update", id: "notes", name: "云笔记" };
  assert.equal(await post({ ...update, url: url("pan") }), 409);
  assert.equal(await post({ ...update, url: key }), 400);
  assert.equal(await post({ ...update, url: notes + "/wrong" }), 400);
  assert.equal(await post({ ...update, url: notes, csrf: rand() }), 403);
  assert.deepEqual(await app(), { ...beforeEdit, name: "云笔记" });
  assert((await pendingCount("codes")) > 0);
  assert((await pendingCount("exits")) > 0);
  assert.equal((await api.goto(notes + "/api/profile")).status(), 200);

  const newOrigin = "https://memo.example.test";
  await saveInfo("迁移笔记", newOrigin);
  assert.deepEqual(await app(), {
    ...beforeEdit,
    name: "迁移笔记",
    url: newOrigin + "/",
    redirect: newOrigin + "/auth/callback",
  });
  for (const table of ["codes", "sessions", "exits"])
    assert.equal(await pendingCount(table), 0);
  assert.equal((await api.goto(notes + "/api/profile")).status(), 401);
  assert.equal((await authorize(params)).status, 400);
  assert.equal(
    (await auth.exchangeCode({ ...exchange, code: pendingCode })).error.code,
    "invalid_grant",
  );
  const migrated = await authorize({
    ...params,
    redirect_uri: newOrigin + "/auth/callback",
  });
  assert.equal(migrated.status, 303);
  const newCallback = new URL(migrated.headers.get("Location"));
  assert.equal(newCallback.origin, newOrigin);
  const migratedSession = await auth.exchangeCode({
    ...exchange,
    redirectUri: newOrigin + "/auth/callback",
    code: newCallback.searchParams.get("code"),
  });
  assert.equal(migratedSession.ok, true);
  assert.equal(migratedSession.data.user.id, uid);
  assert.equal(migratedSession.data.user.role, "member");
  assert.deepEqual(migratedSession.data.user.permissions, ["write"]);
  const sortedApps = await auth.getAuthorizedApps({
    version: 1,
    clientId: "notes",
    clientSecret: secret,
    sessionToken: migratedSession.data.sessionToken,
  });
  assert.deepEqual(
    sortedApps.data.apps.map(({ id }) => id),
    ["pan", "chat", "notes"],
  );
  await saveInfo("工作笔记", notes + "/");
  await api.goto(deep);
  await api.waitForURL(deep);
  assert.equal((await api.goto(notes + "/api/profile")).status(), 200);
  console.log(
    "PASS service rename, domain migration, preserved grants and revoked sessions",
  );
  assert.equal(await operation("/auth/logout"), 200);
  assert.equal((await api.reload()).status(), 401);
  await api.goto(deep);
  await api.waitForURL(deep);
  await service.getByRole("button", { name: "停用服务" }).click();
  await service.getByRole("button", { name: "启用服务" }).waitFor();
  assert.equal((await api.goto(notes + "/api/profile")).status(), 403);
  await service.getByRole("button", { name: "启用服务" }).click();
  await service.getByRole("button", { name: "停用服务" }).waitFor();
  await api.goto(deep);
  await api.waitForURL(deep);
  await service.getByRole("button", { name: "撤销授权" }).click();
  await service
    .getByRole("button", { name: "撤销授权" })
    .waitFor({ state: "detached" });
  assert.equal((await api.goto(notes + "/api/profile")).status(), 401);
  assert.equal(
    (
      await auth.verifySession({
        version: 1,
        clientId: "notes",
        clientSecret: rand(),
        sessionToken: rand(),
      })
    ).error.code,
    "invalid_client",
  );
  // Generated secret is shown exactly on creation, and is never in the list.
  await page.locator(".admin-register > summary").click();
  await register.locator("[name=id]").fill("generated");
  await register.locator("[name=name]").fill("生成密钥服务");
  await register.locator("[name=url]").fill("https://new.example.test/");
  await register
    .locator("[name=redirect]")
    .fill("https://new.example.test/auth/callback");
  await register.getByRole("button", { name: "登记服务" }).click();
  const generated = await page.locator("input[readonly]").inputValue();
  assert.equal(
    (await db.prepare("SELECT digest FROM apps WHERE id='generated'").first())
      .digest,
    await hash(generated),
  );
  await page.getByRole("link", { name: "已保存，返回服务管理" }).click();
  await page.locator("[data-service-list]").waitFor();
  assert(!(await page.content()).includes(generated));
  assert.deepEqual(await orderedIds(), ["pan", "chat", "notes", "generated"]);
  const audit = JSON.stringify(
    (await db.prepare("SELECT event FROM audit").all()).results,
  );
  assert.equal(audit.match(/app\.update:notes/g)?.length, 3);
  assert.equal(audit.match(/app\.reorder/g)?.length, 2);
  assert(!audit.includes(secret) && !audit.includes(generated));
  await api.close();
  await db.prepare("DELETE FROM limits").run();
  console.log(
    "PASS two-file handoff, administrator registration, authorization, CSRF, disable and revoke",
  );
}
