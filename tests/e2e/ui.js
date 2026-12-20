import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

export async function avatar(p, pan, chat, key) {
  const profile = key + "/account/profile";
  await p.goto(profile);
  assert.equal(
    await p.locator(".profile-summary dd").textContent(),
    "@测试用户",
  );
  assert.equal(await p.locator(".profile-summary .avatar").textContent(), "测");
  const upload = async (color) => {
    const png = await p.evaluate((color) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 16;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 16, 16);
      return canvas.toDataURL("image/png").split(",")[1];
    }, color);
    await p.locator("[name=avatar]").setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
    await Promise.all([
      p.waitForNavigation(),
      p.getByRole("button", { name: "上传头像" }).click(),
    ]);
    await p.locator(".profile-summary img:visible").waitFor();
  };
  const post = (csrf, type, body) =>
    p.evaluate(
      async ({ csrf, type, body }) => {
        const headers = { "Content-Type": type };
        if (csrf)
          headers["X-CSRF-Token"] =
            document.querySelector("input[name=csrf]").value;
        return (
          await fetch("/account/avatar", { method: "POST", headers, body })
        ).status;
      },
      { csrf, type, body },
    );
  assert.equal(await post(false, "image/png", "invalid"), 403);
  assert.equal(await post(true, "image/png", "invalid"), 415);
  assert.equal(await post(true, "image/svg+xml", "<svg/>"), 415);
  assert.equal(
    await p.evaluate(
      async () =>
        (
          await fetch("/account/avatar", {
            method: "POST",
            headers: {
              "Content-Type": "image/png",
              "X-CSRF-Token": document.querySelector("input[name=csrf]").value,
            },
            body: new Uint8Array(2 * 1024 * 1024 + 1),
          })
        ).status,
    ),
    413,
  );
  await upload("#0055ff");
  const appUser = async (origin) => {
    await p.goto(origin + "/files");
    await p.locator("key1017-account .trigger .portrait img").waitFor();
    assert.equal(
      await p.locator("key1017-account .label").textContent(),
      "@测试用户",
    );
    const user = await p.evaluate(
      async () => (await (await fetch("/auth/me")).json()).data.user,
    );
    assert.equal(new URL(user.avatar).origin, origin);
    assert.match(user.avatar, /\/auth\/avatar\?v=/);
    assert.equal(
      await p.evaluate(async (url) => {
        const response = await fetch(url);
        return (
          response.status === 200 &&
          response.headers.get("content-type") === "image/png"
        );
      }, user.avatar),
      true,
    );
    return user.avatar;
  };
  const first = await appUser(pan);
  await appUser(chat);
  await p.goto(profile);
  await upload("#ff5500");
  assert.notEqual(await appUser(pan), first);
  await p.goto(profile);
  await Promise.all([
    p.waitForNavigation(),
    p.getByRole("button", { name: "删除头像" }).click(),
  ]);
  assert.equal(await p.locator(".profile-summary .avatar").textContent(), "测");
  await p.goto(chat + "/files");
  await p.locator("key1017-account .trigger").waitFor();
  assert.equal(
    await p.locator("key1017-account .trigger .portrait").textContent(),
    "测",
  );
  assert.equal(
    await p.evaluate(async () => (await fetch("/auth/avatar")).status),
    404,
  );
  console.log(
    "PASS R2 avatar upload, replacement, removal, cross-app display and CSRF",
  );
}

export async function ui(p, pan, chat, key) {
  mkdirSync("test-results/screens", { recursive: true });
  const account = p.locator("key1017-account"),
    menu = () => account.locator(".trigger").click();
  await menu();
  assert.equal(await account.getByText("设备", { exact: true }).count(), 0);
  await account.getByText("安全设置").click();
  await p.waitForURL(key + "/account/security");
  await p.getByRole("heading", { name: "设备管理" }).waitFor();
  await p.goto(pan + "/files");
  await account.locator(".trigger").focus();
  await p.keyboard.press("Enter");
  await account.getByText("应用授权").click();
  await p.waitForURL(key + "/account/apps");
  await p.goto(chat + "/");
  await menu();
  await account.getByText("退出所有设备").click();
  await account.getByText("取消", { exact: true }).click();
  await p.keyboard.press("Escape");
  await p.setViewportSize({ width: 320, height: 640 });
  await p.emulateMedia({ colorScheme: "dark" });
  await menu();
  await p.screenshot({ path: "test-results/screens/chat-dark.png" });
  const rect = await account.locator("section").boundingBox();
  assert(rect && rect.x >= 0 && rect.x + rect.width <= 320);
  await p.keyboard.press("Escape");
  await p.setViewportSize({ width: 1080, height: 630 });
  await p.emulateMedia({ colorScheme: "light" });
  await menu();
  await account.getByText("个人资料").waitFor();
  await p.screenshot({ path: "test-results/screens/account.png" });
  await p.keyboard.press("Escape");
  const tab = await p.context().newPage();
  await tab.goto(chat + "/");
  await tab.locator("key1017-account .trigger").waitFor();
  await menu();
  await account.getByText("仅退出此应用").click();
  await account.getByText("确认退出").click();
  await p.waitForURL(chat + "/signed-out");
  await tab.locator("key1017-account a.primary").waitFor({ timeout: 4000 });
  await tab.close();
  await p.goto(chat + "/files");
  await account.locator(".trigger").waitFor();
  console.log("PASS UI account settings narrow cancel local");
}
