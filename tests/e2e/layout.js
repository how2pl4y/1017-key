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
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.emulateMedia({ colorScheme: "light" });
  assert.equal(await page.locator("input[name=invite]").inputValue(), "");
  assert.equal(await page.locator("aside").isVisible(), true);
  await page.screenshot({ path: out + "/login.png", fullPage: true });
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").getAttribute("name"), "username");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ colorScheme: "dark" });
  await fit(page);
  await page.screenshot({ path: out + "/login-dark.png", fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1180, height: 820 });
}
export async function settingsLayout(page, key) {
  for (const route of ["security", "devices", "apps", "profile"]) {
    await page.goto(key + "/account/" + route);
    assert.equal(
      await page.locator("nav [aria-current]").getAttribute("href"),
      "/account/" + route,
    );
    await fit(page);
    if (route === "apps") {
      await page.getByText("1017Pan", { exact: true }).waitFor();
      await page.screenshot({ path: out + "/apps.png", fullPage: true });
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await fit(page);
    await page.setViewportSize({ width: 1180, height: 820 });
  }
  console.log("PASS login keyboard, responsive account pages");
}
