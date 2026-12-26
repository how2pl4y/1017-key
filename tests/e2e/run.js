import { loginLayout, settingsLayout } from "./layout.js";
import { states } from "./states.js";
import { avatar, ui } from "./ui.js";
import { contract } from "../contract/v1.js";
import { rand, hash } from "../../auth/src/common.js";
import { local, url } from "./local.js";
import { management } from "./management.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const l = await local();
try {
  const { browser, db, invite } = l;
  async function open() {
    const c = await browser.newContext(),
      p = await c.newPage(),
      cdp = await c.newCDPSession(p);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send(
      "WebAuthn.addVirtualAuthenticator",
      {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    );
    p.setDefaultTimeout(5000);
    p.on("response", (r) => {
      if (r.status() >= 400) console.log(new URL(r.url()).pathname, r.status());
    });
    return { c, p, cdp, authenticatorId };
  }
  const { p, c, cdp, authenticatorId } = await open();
  const pan = url("pan"),
    chat = url("chat"),
    key = url("key"),
    deep = pan + "/files/a?q=1";
  await loginLayout(p, key);
  await p.goto(deep);
  assert.match(await p.locator("#auth-description").textContent(), /1017Pan/);
  await p.getByText("取消授权").click();
  await p.waitForURL((u) => u.pathname === "/auth/callback");
  assert.equal(new URL(p.url()).pathname, "/auth/callback");
  await p.goto(pan + "/");
  await p.locator("key1017-account a.primary").click();
  await p.waitForURL((u) => u.pathname === "/authorize");
  await p.getByText("取消授权").click();
  await p.waitForURL((u) => u.pathname === "/auth/callback");
  await p.goto(deep);
  await p.locator("#auth-login-actions [data-auth-mode=register]").click();
  await p.fill("[name=invite]", " " + invite + " ");
  await p.selectOption("[name=attachment]", "platform");
  await p.evaluate(() => {
    const original = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = async (opts) => {
      navigator.credentials.create = original;
      throw new DOMException("cancel", "NotAllowedError");
    };
  });
  await p.click("[data-action=register]");
  await p.locator("output").filter({ hasText: "本次未提交注册" }).waitFor();
  assert.equal(
    (await db.prepare("select count(*) n from invites").first()).n,
    1,
  );
  console.log("PASS cancelled credential, invitation retained");
  await p.click("[data-action=register]");
  await p.locator("#continue").waitFor();
  const recoveryField = p.locator("#recovery-code");
  assert(await recoveryField.isVisible());
  const recovery = await recoveryField.inputValue();
  assert.match(recovery, /^[A-HJ-NP-Z2-9]{5}(?:-[A-HJ-NP-Z2-9]{5}){4}$/);
  assert.equal(await p.locator("#recovery-account").textContent(), "@测试用户");
  const printedTime = await p
    .locator("#recovery-created")
    .getAttribute("datetime");
  assert(Number.isFinite(Date.parse(printedTime)));
  const downloaded = p.waitForEvent("download");
  await p.getByRole("button", { name: "下载 PDF" }).click();
  const pdfDownload = await downloaded;
  assert.equal(pdfDownload.suggestedFilename(), "1017-key-测试用户.pdf");
  assert.equal(
    await p.evaluate(() => recoveryFilename("测试/@用户")),
    "1017-key-测试__用户.pdf",
  );
  try {
    const pdf = readFileSync(await pdfDownload.path());
    assert(pdf.subarray(0, 8).equals(Buffer.from("%PDF-1.4")));
    assert(pdf.includes(Buffer.from(recovery)));
    assert(pdf.includes(Buffer.from("/BaseFont /Times-Bold")));
  } finally {
    await pdfDownload.delete();
  }
  await p.evaluate(() => {
    window.print = () => {
      window.__printed = true;
    };
  });
  await p.getByRole("button", { name: "打印", exact: true }).click();
  assert.equal(await p.evaluate(() => window.__printed), true);
  await p.emulateMedia({ media: "print" });
  assert(await p.locator("#recovery-print-code").isVisible());
  assert.equal(await p.locator("#recovery-print-code").textContent(), recovery);
  assert(await p.locator("#recovery-account").isVisible());
  assert(await p.locator("#recovery-created").isVisible());
  assert.equal(await p.locator("#recovery-print-origin").textContent(), key);
  assert(await p.locator(".recovery-print-note").isVisible());
  assert(!(await p.locator(".recovery-note").isVisible()));
  assert(!(await p.locator(".recovery-guidance").isVisible()));
  assert.match(
    await p
      .locator("#recovery-print-code")
      .evaluate((e) => getComputedStyle(e).fontFamily),
    /Times New Roman.*SimSun/,
  );
  assert(!(await p.locator("#download-recovery").isVisible()));
  await p.emulateMedia({ media: "screen" });
  await p.setViewportSize({ width: 320, height: 700 });
  assert(
    await recoveryField.evaluate(
      (field) => field.scrollHeight <= field.clientHeight + 1,
    ),
    "窄屏应完整显示恢复密钥",
  );
  await p.setViewportSize({ width: 1180, height: 820 });
  await p.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: async (value) => {
        window.__copiedRecovery = value;
      },
      configurable: true,
    });
  });
  await p.getByRole("button", { name: "复制恢复密钥" }).click();
  await p.locator("output").filter({ hasText: "恢复密钥已复制" }).waitFor();
  assert.equal(
    await p.evaluate(
      () =>
        window.__copiedRecovery ===
        document.querySelector("#recovery-code").value,
    ),
    true,
  );
  await p.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: async () => {
        throw new DOMException("blocked", "NotAllowedError");
      },
      configurable: true,
    });
  });
  await p.getByRole("button", { name: "复制恢复密钥" }).click();
  await p.locator("output").filter({ hasText: "请手动复制" }).waitFor();
  assert(
    await recoveryField.evaluate(
      (field) =>
        field.selectionStart === 0 && field.selectionEnd === field.value.length,
    ),
  );
  await p.click("#continue");
  await p.waitForURL(deep);
  await p.goto(key + "/account/security");
  assert.equal(
    await p.locator("time[datetime]").getAttribute("datetime"),
    printedTime,
  );
  await settingsLayout(p, key);
  await p.goto(deep);
  const api = (path = "/auth/me", page = p) =>
    page.evaluate(async (path) => {
      let r = await fetch(path);
      return { status: r.status, ...(await r.json()) };
    }, path);
  const write = () =>
    p.evaluate(async () => {
      const { data } = await (await fetch("/auth/csrf")).json();
      return (
        await fetch("/api/write", {
          method: "POST",
          headers: { "X-CSRF-Token": data.csrfToken },
          body: "grid",
        })
      ).status;
    });
  assert.equal(await write(), 200);
  const a = (await api()).data.user;
  await p.goto(chat + "/files");
  assert.equal(await write(), 403);
  const b = (await api()).data.user;
  assert.equal(a.id, b.id);
  assert.notEqual(a.role, b.role);
  console.log("PASS SSO");
  assert.equal((await l.mf.dispatchFetch(pan + "/auth/avatar")).status, 401);
  await avatar(p, pan, chat, key);
  await ui(p, pan, chat, key);
  const probe = await c.newPage();
  const cookies = await c.cookies(),
    value = (id, name = "__Host-1017s") =>
      cookies.find((k) => k.domain === id + ".sso.test" && k.name === name)
        ?.value;
  for (const k of cookies) {
    assert(
      k.httpOnly &&
        k.secure &&
        k.path === "/" &&
        k.sameSite === "Lax" &&
        !k.domain.startsWith("."),
    );
  }
  assert(
    value("pan") &&
      value("chat") &&
      value("pan") !== value("chat") &&
      value("key", "__Host-1017k"),
  );
  const auth = (await l.mf.getBindings("pan")).AUTH;
  const base = {
    version: 1,
    clientId: "pan",
    clientSecret: l.credentials.pan.APP_SECRET,
    sessionToken: value("pan"),
  };
  await contract(auth, base);
  assert.equal(
    (await auth.verifySession({ ...base, sessionToken: value("chat") })).error
      .code,
    "unauthenticated",
  );
  const execute = (s, ...a) =>
    db
      .prepare(s)
      .bind(...a)
      .run();
  const v = rand(),
    input = {
      ...base,
      code: rand(),
      redirectUri: pan + "/auth/callback",
      verifier: v,
    };
  async function issue() {
    await execute(
      "INSERT INTO codes VALUES(?,?,'pan',?,?,unixepoch()+60)",
      await hash(input.code),
      await hash(value("key", "__Host-1017k")),
      input.redirectUri,
      await hash(v),
    );
  }
  await issue();
  assert.equal(
    (await auth.exchangeCode({ ...input, verifier: rand() })).error.code,
    "invalid_grant",
  );
  input.code = rand();
  await issue();
  assert.equal(
    (
      await Promise.all([auth.exchangeCode(input), auth.exchangeCode(input)])
    ).filter((r) => r.ok).length,
    1,
  );
  assert.equal(
    (
      await probe.goto(key + "/authorize?redirect_uri=https://evil.test")
    ).status(),
    400,
  );
  assert.equal(
    (await api("/auth/callback?state=" + rand() + "&code=" + rand())).status,
    400,
  );
  assert.equal(
    await p.evaluate(
      async () => (await fetch("/auth/logout", { method: "POST" })).status,
    ),
    403,
  );
  console.log("PASS cookies contract atomic exchange CSRF");
  await execute("DELETE FROM grants WHERE app='chat'");
  assert.equal((await api()).status, 403);
  assert.equal((await probe.goto(pan + "/auth/me")).status(), 200);
  assert.equal((await p.goto(chat + "/files")).status(), 403);
  await p.goto(chat + "/");
  assert.equal((await api()).status, 403);
  await execute("INSERT INTO grants SELECT id,'chat','reader','[]' FROM users");
  await execute("UPDATE users SET enabled=0");
  assert.equal((await api()).status, 403);
  await execute("UPDATE users SET enabled=1");
  console.log("PASS revoke disable");
  const other = await open();
  const { credentials } = await cdp.send("WebAuthn.getCredentials", {
    authenticatorId,
  });
  await other.cdp.send("WebAuthn.addCredential", {
    authenticatorId: other.authenticatorId,
    credential: credentials[0],
  });
  await other.p.goto(deep);
  await other.p.click("[data-action=login]");
  await other.p.waitForURL(deep);
  async function logout(suffix = "") {
    return p.evaluate(async (suffix) => {
      const { data } = await (await fetch("/auth/csrf")).json();
      return (
        await (
          await fetch("/auth/logout" + suffix, {
            method: "POST",
            headers: { "X-CSRF-Token": data.csrfToken },
          })
        ).json()
      ).data;
    }, suffix);
  }
  assert((await logout()).signedOut);
  assert.equal((await api()).status, 401);
  assert.equal((await probe.goto(pan + "/auth/me")).status(), 200);
  await p.goto(chat + "/files");
  const cancel = (await logout("-global")).continueUrl;
  await p.goto(cancel);
  await p.getByText("取消", { exact: true }).click();
  await p.waitForURL(key + "/cancelled");
  assert.equal((await probe.goto(cancel)).status(), 400);
  await p.goto(chat + "/files");
  const exp = (await logout("-global")).continueUrl;
  await execute("UPDATE exits SET exp=0");
  assert.equal((await probe.goto(exp)).status(), 400);
  await p.locator("key1017-account .trigger").click();
  await p.getByText("退出此浏览器中的全部应用").click();
  await p.getByText("前往确认").click();
  await p.getByText("确认退出此浏览器").click();
  await p.waitForURL(key + "/done");
  for (const site of [pan, chat])
    assert.equal((await probe.goto(site + "/auth/me")).status(), 401);
  assert.equal((await api("/auth/me", other.p)).status, 200);
  console.log("PASS local cancel expired global");
  await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  const fresh = (
    await other.cdp.send("WebAuthn.getCredentials", {
      authenticatorId: other.authenticatorId,
    })
  ).credentials[0];
  const next = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await cdp.send("WebAuthn.addCredential", { ...next, credential: fresh });
  await p.goto(deep);
  await p.click("[data-action=login]");
  await p.waitForURL(deep);
  await p.goto((await logout("-all")).continueUrl);
  await p.click("[data-action=all]");
  await p.waitForURL(key + "/done");
  assert.equal((await api("/auth/me", other.p)).status, 401);
  assert.equal((await probe.goto(pan + "/auth/me")).status(), 401);
  await p.goto(deep);
  await p.click("[data-action=login]");
  await p.waitForURL(deep);
  await p.goto(deep);
  await execute(
    "CREATE TRIGGER fail_revoke BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'offline'); END",
  );
  const failed = await p.evaluate(async () => {
    const { data } = await (await fetch("/auth/csrf")).json();
    const r = await fetch("/auth/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": data.csrfToken },
    });
    return [r.status, (await r.json()).error.code];
  });
  assert.deepEqual(failed, [503, "revoke_unknown"]);
  assert.equal((await api()).status, 401);
  await execute("DROP TRIGGER fail_revoke");
  await p.goto(deep);
  await execute("ALTER TABLE sessions RENAME TO offline_sessions");
  assert.equal((await api()).status, 503);
  assert.equal((await probe.goto(deep)).status(), 503);
  await execute("ALTER TABLE offline_sessions RENAME TO sessions");
  assert.equal((await api()).status, 200);
  console.log("PASS remote revocation failure, D1 unavailable and restored");

  await execute("UPDATE masters SET exp=0");
  assert.equal((await api()).status, 401);
  console.log("PASS all devices expiry");
  await states(browser, pan);
  const lost = await open();
  const rp = lost.p;
  await rp.goto(deep);
  await rp.locator("#auth-login-actions [data-auth-mode=recover]").click();
  await rp.fill("[name=invite]", recovery.toLowerCase().replaceAll("-", " "));
  await rp.click("[data-action=register]");
  await rp.waitForSelector("#continue:visible");
  const replacement = await rp.locator("#recovery-code").inputValue();
  assert.match(replacement, /^[A-HJ-NP-Z2-9]{5}(?:-[A-HJ-NP-Z2-9]{5}){4}$/);
  assert.notEqual(replacement, recovery);
  await rp.click("#continue");
  await rp.waitForURL(deep);
  assert.equal((await api("/auth/me", rp)).data.user.id, a.id);
  assert.equal((await db.prepare("SELECT count(*) n FROM keys").first()).n, 1);
  assert.equal(
    await db
      .prepare("SELECT uid FROM recovery WHERE hash=?")
      .bind(await hash(recovery))
      .first(),
    null,
  );
  assert.equal(
    (
      await db
        .prepare("SELECT uid FROM recovery WHERE hash=?")
        .bind(await hash(replacement))
        .first()
    ).uid,
    a.id,
  );
  console.log("PASS one-time recovery");
  await management(rp, lost.c, l, a.id);
  await rp.goto(deep);

  console.log(
    (
      await db
        .prepare(
          "EXPLAIN QUERY PLAN SELECT * FROM sessions s JOIN masters m ON s.master=m.hash JOIN grants g ON m.uid=g.uid AND s.app=g.app WHERE s.hash='test'",
        )
        .all()
    ).results.map((x) => x.detail),
  );

  await l.interruptCenter();
  assert.equal((await api("/auth/me", rp)).status, 503);
  assert.equal((await rp.goto(deep)).status(), 503);
  assert.equal(new URL(rp.url()).origin, pan);
  console.log("PASS interrupted center binding");
} finally {
  await l.close();
}
