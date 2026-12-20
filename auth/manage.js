import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { admin } from "./admin.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { initializeLocalDatabase } from "./schema.js";
const mf = new Miniflare(
  convertV4MiniflareOptions({
    name: "key",
    modules: true,
    compatibilityDate: "2026-06-01",
    script: "export default {fetch(){return new Response(null,{status:404})}}",
    d1Persist: ".local/db",
    d1Databases: { DB: "identity" },
  }),
);
try {
  const db = await mf.getD1Database("DB");
  await initializeLocalDatabase(db);
  const [op, name, id, role, ps] = process.argv.slice(2);
  const result = await admin(db, op, name, id, role, ps, "sso.test:8443");
  if (result) {
    mkdirSync(".local", { recursive: true });
    const path = ".local/delivery-" + Date.now();
    writeFileSync(path, JSON.stringify(result), { flag: "wx", mode: 0o600 });
    console.log("本机交付文件", path);
  }
} finally {
  await mf.dispose();
}
