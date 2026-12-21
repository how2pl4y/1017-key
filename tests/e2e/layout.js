import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const out = "test-results/screens";
async function fit(page) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "页面产生横向滚动",
  );
}
export async function loginLayout(page, key) {
  mkdirSync(out, { recursive: true });
  await page.goto(key + "/account");
  assert.equal(await page.title(), "1017K 统一通行证");
  assert.equal(
    await page.locator("header .brand").innerText(),
    "1017K 统一通行证",
  );
  assert(!(await page.locator("body").innerText()).includes("1017Key"));
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.emulateMedia({ colorScheme: "light" });
  assert.equal(await page.locator("input[name=invite]").inputValue(), "");
  assert.equal(await page.locator("#auth-enroll-fields").isVisible(), false);
  assert.equal(await page.locator("aside").isVisible(), true);
  await page.screenshot({ path: out + "/login.png", fullPage: true });
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").getAttribute("name"), "username");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ colorScheme: "dark" });
  await fit(page);
  await page.screenshot({
    path: out + "/login-dark.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.locator("[name=password]").fill("example-password");
  await page.locator("[data-password-toggle=password]").click();
  assert.equal(
    await page.locator("[name=password]").getAttribute("type"),
    "text",
  );
  await page.locator("[data-password-toggle=password]").click();
  assert.equal(
    await page.locator("[name=password]").getAttribute("type"),
    "password",
  );

  await page.locator("#auth-login-actions [data-auth-mode=register]").click();
  assert.equal(await page.locator("#auth-title").textContent(), "注册账号");
  assert(await page.locator("[data-action=register]").isVisible());
  assert.equal(await page.locator("[name=password]").inputValue(), "");
  await page.locator("[data-enroll-method=password]").click();
  assert(await page.locator("[name=register-username]").isVisible());
  assert(await page.locator("[data-action=password-register]").isVisible());
  await fit(page);
  await page.locator("[name=invite]").fill("ABCDE-FGHJK-LMNPQ-RSTUV-WXYZ2");
  await page.locator("[name=register-username]").fill("测试用户");
  await page.locator("[name=new-password]").fill("example-password");
  await page.locator("[name=confirm-password]").fill("example-password");
  await page.locator("[data-action=password-register]").click();
  await page
    .locator("#toast output")
    .filter({ hasText: "这是恢复密钥" })
    .waitFor();
  await page.locator("#auth-switch-enrollment").click();
  assert.equal(await page.locator("#auth-title").textContent(), "恢复账号");
  assert.equal(
    await page.locator("[name=invite]").inputValue(),
    "ABCDE-FGHJK-LMNPQ-RSTUV-WXYZ2",
  );
  assert(!(await page.locator("[name=register-username]").isVisible()));
  assert.equal(await page.locator("[name=new-password]").inputValue(), "");
  await fit(page);
  await page.screenshot({
    path: out + "/recovery-entry-dark.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.locator("#auth-enroll-actions [data-auth-mode=login]").click();
  assert(await page.locator("[name=username]").isVisible());
  assert.equal(await page.locator("[name=invite]").inputValue(), "");
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1180, height: 820 });
}
export async function settingsLayout(page, key) {
  await page.goto(key + "/account/devices");
  assert.equal(page.url(), key + "/account/security#devices");
  for (const route of ["security", "apps", "profile", "admin"]) {
    await page.goto(key + "/account/" + route);
    assert.equal(await page.title(), "1017K 统一通行证");
    assert(!(await page.locator("body").innerText()).includes("1017Key"));
    assert.equal(
      await page.locator("nav [aria-current]").getAttribute("href"),
      "/account/" + route,
    );
    assert(await page.getByRole("button", { name: "退出登录" }).isVisible());
    assert.equal(
      await page.locator('nav a[href="/account/devices"]').count(),
      0,
    );
    if (route === "security") {
      await page.getByRole("heading", { name: "设备管理" }).waitFor();
      assert(await page.locator("#verification-status").isVisible());
      assert(
        !(await page
          .locator("#password-editor [name=new-password]")
          .isVisible()),
      );
      await page.locator("#password-editor > summary").click();
      assert(
        await page.locator("#password-editor [name=new-password]").isVisible(),
      );
      await page.locator("#password-editor > summary").click();
      await page.getByText("当前浏览器", { exact: true }).waitFor();
      assert(await page.getByRole("button", { name: "注销设备" }).isVisible());
    }
    await fit(page);
    if (route === "apps") {
      await page.getByText("1017Pan", { exact: true }).waitFor();
      await page.screenshot({ path: out + "/apps.png", fullPage: true });
    }
    if (route !== "apps") {
      await page.screenshot({
        path: out + "/" + route + ".png",
        fullPage: true,
        animations: "disabled",
      });
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme: "dark" });
    await fit(page);
    if (route === "profile") {
      await page.screenshot({
        path: out + "/profile-dark.png",
        fullPage: false,
        animations: "disabled",
      });
    }
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1180, height: 820 });
  }
  console.log("PASS login keyboard, responsive account pages");
}
