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
  // Slow real account navigation shows the destination skeleton while leaving
  // the navigation sidebar available. The real page replaces it after loading.
  const target = key + "/account/apps";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  let recordSkeleton;
  const observed = new Promise((resolve) => {
    recordSkeleton = resolve;
  });
  await page.exposeFunction("recordAccountSkeleton", recordSkeleton);
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const skeleton = document.querySelector(
        '.page-skeleton [data-skeleton-view="apps"]:not([hidden])',
      );
      if (!skeleton) return;
      observer.disconnect();
      requestAnimationFrame(() =>
        window.recordAccountSkeleton({
          skeletonVisible: skeleton.getBoundingClientRect().height > 0,
          navigationVisible:
            document.querySelector("nav").getBoundingClientRect().height > 0,
          busy: document
            .querySelector("main > section")
            .getAttribute("aria-busy"),
          headingHidden:
            getComputedStyle(document.querySelector(".page-heading"))
              .display === "none",
          animation: getComputedStyle(skeleton.querySelector(".skeleton-block"))
            .animationName,
          fits: document.documentElement.scrollWidth <= innerWidth,
        }),
      );
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const delayed = async (route) => {
    await gate;
    await route.continue();
  };
  await page.route(target, delayed);
  const navigation = page
    .getByRole("link", { name: "应用授权" })
    .click({ noWaitAfter: true });
  let observationTimeout;
  try {
    const state = await Promise.race([
      observed,
      new Promise((_, reject) => {
        observationTimeout = setTimeout(
          () => reject(new Error("未显示应用授权加载骨架")),
          5000,
        );
      }),
    ]);
    assert.deepEqual(state, {
      skeletonVisible: true,
      navigationVisible: true,
      busy: "true",
      headingHidden: true,
      animation: "none",
      fits: true,
    });
  } finally {
    clearTimeout(observationTimeout);
    release();
    await navigation;
  }
  await page.waitForURL(target);
  await page.unroute(target, delayed);
  await page.locator(".page-skeleton").waitFor({ state: "detached" });
  assert(await page.getByRole("heading", { name: "应用授权" }).isVisible());
  assert(await page.getByText("1017Pan", { exact: true }).isVisible());
  await page.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  await page.setViewportSize({ width: 1180, height: 820 });
  console.log(
    "PASS account loading skeleton, reduced motion and responsive layout",
  );
  console.log("PASS login keyboard, responsive account pages");
}
