import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { admin } from "../admin.js";
import { initializeLocalDatabase } from "../schema.js";
import { hash } from "../src/common.js";
test("本地管理命令与密钥独立性", async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      name: "key",
      modules: true,
      compatibilityDate: "2026-06-01",
      script:
        "export default {fetch(){return new Response(null,{status:404})}}",
      d1Databases: { DB: "identity" },
    }),
  );
  try {
    const db = await mf.getD1Database("DB");
    assert.equal(await initializeLocalDatabase(db), true);
    assert.equal(
      (await db.prepare("SELECT count(*) n FROM administrators").first()).n,
      0,
    );
    const call = (...args) => admin(db, ...args);
    const pan = await call("register", "pan"),
      chat = await call("register", "chat");
    assert.equal(
      new Set([...Object.values(pan), ...Object.values(chat)]).size,
      4,
    );
    await call("owner", "owner");
    await call("invite", "member");
    // Simulate a database created before the service order migration.
    await db.exec("DROP TABLE app_order;");
    assert.equal(await initializeLocalDatabase(db), false);
    assert.equal(
      (await db.prepare("SELECT count(*) n FROM app_order").first()).n,
      0,
    );
    assert.equal(await initializeLocalDatabase(db), false);
    assert.deepEqual(
      (
        await db
          .prepare("SELECT username FROM administrators JOIN users ON uid=id")
          .all()
      ).results,
      [{ username: "owner" }],
    );
    await call("grant", "member", "pan", "editor", "write");
    await call("revoke", "member", "pan");
    await call("disable", "member");
    const next = await call("rotate", "pan");
    assert(
      (await db.prepare("SELECT digest FROM apps WHERE id='pan'").first())
        .digest === (await hash(next.APP_SECRET)),
    );
    assert.equal(
      (await db.prepare("SELECT count(*) n FROM grants").first()).n,
      2,
    );
    assert.equal(
      (
        await db
          .prepare("SELECT enabled FROM users WHERE username='member'")
          .first()
      ).enabled,
      0,
    );
  } finally {
    await mf.dispose();
  }
});
