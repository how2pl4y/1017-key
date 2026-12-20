import assert from "node:assert/strict";
export async function states(browser, pan) {
  const context = await browser.newContext(),
    p = await context.newPage();
  p.setDefaultTimeout(4000);
  let calls = 0,
    status = 200;
  const name = "<img onerror=alert(1)>" + "长".repeat(80);
  await p.route("**/auth/me", async (r) => {
    calls++;
    await new Promise((ok) => setTimeout(ok, 180));
    await r.fulfill({
      status,
      json:
        status === 200
          ? {
              ok: true,
              data: {
                user: {
                  id: "x",
                  appId: "notes-client",
                  displayName: name,
                  username: name,
                  avatar: pan + "/fail",
                  role: "owner",
                  permissions: [],
                  sessionExpiresAt: 2e9,
                },
              },
            }
          : { ok: false, error: { code: "unavailable", message: "test" } },
    });
  });
  let appListRequests = 0;
  p.on("request", (request) => {
    if (new URL(request.url()).pathname === "/auth/apps") appListRequests++;
  });
  async function checkAccountOnly() {
    assert.equal(await p.locator("key1017-app-launcher").count(), 0);
    assert.equal(
      await p.evaluate(() => !!customElements.get("key1017-app-launcher")),
      false,
    );
    assert.equal(await p.getByRole("button", { name: "切换应用" }).count(), 0);
  }
  await p.goto(pan + "/");
  await p.evaluate(() => {
    const a = document.createElement("key1017-account");
    document.body.append(a);
    a.remove();
    document.body.append(a);
    const b = document.createElement("key1017-login-button");
    b.setAttribute("return-to", "/%2Fevil");
    document.body.append(b);
  });
  const account = p.locator("key1017-account").first();
  await account.locator(".trigger").waitFor();
  assert.equal(calls, 1);
  assert.equal(await account.locator(".label").textContent(), "@" + name);
  assert.equal(await account.locator("img").count(), 0);
  assert.equal(
    await p.locator("key1017-login-button a").getAttribute("href"),
    "/auth/login?returnTo=%2F",
  );
  await checkAccountOnly();
  await account.locator(".trigger").click();
  await account.getByText("应用授权").waitFor();
  await p.keyboard.press("Escape");
  status = 503;
  await p.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  await account
    .locator(".sdk-toast output")
    .filter({ hasText: "服务暂不可用" })
    .waitFor();
  assert.equal(await account.locator("a").count(), 0);
  status = 429;
  await account.getByText(/重试/).click();
  await account
    .locator(".sdk-toast output")
    .filter({ hasText: "请求过多" })
    .waitFor();
  await p.goto(pan + "/ui/demo/");
  await account.locator(".trigger").waitFor();
  assert.equal(await p.title(), "1017K 统一通行证 · 状态演示");
  assert.equal(
    await p.locator("key1017-login-button a").innerText(),
    "使用 1017K 统一通行证 登录",
  );
  await checkAccountOnly();
  assert.equal(appListRequests, 0);
  await p.selectOption("select", "离线");
  await account
    .locator(".sdk-toast output")
    .filter({ hasText: "网络已断开" })
    .waitFor();
  await p.selectOption("select", "超时");
  await account
    .locator(".sdk-toast output")
    .filter({ hasText: "请求超时" })
    .waitFor();
  await p.selectOption("select", "撤销未确认");
  await account.locator(".trigger").click();
  await account.getByRole("button", { name: "仅退出此应用" }).click();
  await account.getByRole("button", { name: "确认退出" }).click();
  await account
    .locator(".sdk-toast output")
    .filter({ hasText: "远程撤销未确认" })
    .waitFor();
  assert(
    await account.locator(".sdk-toast").evaluate((e) => {
      const rect = e.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom < innerHeight;
    }),
  );
  await account.getByRole("button", { name: "关闭提示" }).click();
  assert.equal(await account.locator(".sdk-toast").count(), 0);
  await context.close();
  console.log(
    "PASS UI slow coalescing remount malicious input restored-page event 503 429",
  );
}
