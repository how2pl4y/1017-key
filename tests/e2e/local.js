import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:https";
import { createPublicKey, createHash } from "node:crypto";
import selfsigned from "selfsigned";
import { admin } from "../../auth/admin.js";
import { initializeLocalDatabase } from "../../auth/schema.js";
import { rand, valid } from "../../auth/src/common.js";
import { chromium } from "playwright";
const domain = "sso.test:8443";
const appAssets = {
  "/assets/site.css": "tests/e2e/fixtures/site.css",
  "/assets/1017k-ui.js": "sdk/1017k-ui.js",
};
const demoAssets = {
  "/ui/demo/": "tests/e2e/fixtures/ui-demo.html",
  "/ui/demo/demo.js": "tests/e2e/fixtures/ui-demo.js",
};
export const url = (id) => "https://" + id + "." + domain;
export async function bundle(entry) {
  return (
    await build({
      entryPoints: [entry],
      bundle: true,
      platform: "browser",
      format: "esm",
      external: ["cloudflare:*", "node:*"],
      loader: { ".txt": "text" },
      write: false,
    })
  ).outputFiles[0].text;
}
async function handoffBundle() {
  const project = mkdtempSync(join(tmpdir(), "1017k-handoff-"));
  try {
    // Only the two handoff files and the consumer's own entry are present.
    for (const file of ["1017k.js", "readme.md"])
      copyFileSync("sdk/" + file, join(project, file));
    const handbook = readFileSync(join(project, "readme.md"), "utf8");
    const example = handbook.match(
      /<!-- worker-example -->\s*```js\r?\n([\s\S]*?)\r?\n```/,
    );
    if (!example) throw new Error("接入手册缺少可执行的 Worker 示例");
    const code = example[1];
    writeFileSync(join(project, "worker.js"), code);
    writeFileSync(
      join(project, "adapter.js"),
      [
        'import app from "./worker.js";',
        "export default { fetch(r, env) {",
        "  const request = new Request(r);",
        '  request.headers.set("host", new URL(r.url).host);',
        '  request.headers.set("sec-fetch-mode", r.headers.get("x-local-mode"));',
        "  return app.fetch(request, env);",
        "} };",
      ].join("\n"),
    );
    return await bundle(join(project, "adapter.js"));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}
function localPasswordPepper(persist) {
  const generated = rand();
  if (!persist) return generated;
  const dir = "auth/.local";
  const file = join(dir, "password-pepper");
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(file, generated, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const pepper = readFileSync(file, "utf8").trim();
  if (!valid(pepper)) throw new Error("本地 PASSWORD_PEPPER 无效");
  return pepper;
}
export async function local(persist = false, mockTurnstile = false) {
  const ids = persist ? ["pan", "chat"] : ["pan", "chat", "notes"],
    config = {
      compatibilityDate: "2026-06-01",
      compatibilityFlags: ["nodejs_compat"],
      modules: true,
    },
    bindings = {
      AUTH_ORIGIN: url("key"),
      AUDIT_DAYS: "30",
      TURNSTILE: mockTurnstile ? "on" : "off",
      PASSWORD_PEPPER: localPasswordPepper(persist),
      ...(mockTurnstile
        ? { SITE_KEY: "test-site", TURNSTILE_SECRET: "test-secret" }
        : {}),
    };
  const credentials = Object.fromEntries(
    ids.map((id) => [id, { APP_SECRET: rand(), TX_SECRET: rand() }]),
  );
  const workers = [
    {
      ...config,
      name: "key",
      script: await bundle("auth/src/1017key.js"),
      d1Databases: { DB: "identity" },
      r2Buckets: { AVATARS: "1017-key" },
      bindings,
      ...(mockTurnstile
        ? {
            outboundService: async (request) => {
              if (
                request.url !==
                  "https://challenges.cloudflare.com/turnstile/v0/siteverify" ||
                request.method !== "POST"
              )
                return new Response(null, { status: 502 });
              const form = new URLSearchParams(await request.text());
              const [action, token] = (form.get("response") || "").split(".");
              if (token === "network-failure")
                return new Response(null, { status: 502 });
              if (token === "expired")
                return Response.json({
                  success: false,
                  "error-codes": ["timeout-or-duplicate"],
                });
              const success =
                ["auth", "security", "logout"].includes(action) &&
                !!token &&
                form.get("secret") === "test-secret";
              return Response.json({
                success,
                action,
                hostname: token === "wrong-host" ? "evil.test" : "key.sso.test",
              });
            },
          }
        : {}),
    },
  ];
  for (const id of ids)
    workers.push({
      ...config,
      name: id,
      routes: [id + ".sso.test/*"],
      script:
        id === "notes"
          ? await handoffBundle()
          : await bundle("tests/e2e/adapter.js"),
      bindings: {
        ...credentials[id],
        APP_ID: id,
        APP_ORIGIN: url(id),
        AUTH_ORIGIN: url("key"),
      },
      serviceBindings: { AUTH: { name: "key", entrypoint: "AuthService" } },
    });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers,
      ...(persist
        ? { d1Persist: "auth/.local/db", r2Persist: "auth/.local/r2" }
        : {}),
    }),
  );
  const db = await mf.getD1Database("DB", "key");
  let invite;
  const fresh = await initializeLocalDatabase(db);
  if (fresh) {
    for (const id of ["pan", "chat"])
      await admin(db, "register", id, null, null, null, domain);
    invite = (await admin(db, "owner", "测试用户")).invite;
    await admin(db, "grant", "测试用户", "chat", "reader");
  }
  for (const id of ids)
    await db
      .prepare("UPDATE apps SET digest=? WHERE id=?")
      .bind(
        createHash("sha256")
          .update(credentials[id].APP_SECRET)
          .digest("base64url"),
        id,
      )
      .run();
  const cert = await selfsigned.generate(
    [{ name: "commonName", value: "*.sso.test" }],
    {
      keySize: 2048,
      extensions: [
        {
          name: "subjectAltName",
          altNames: [{ type: 2, value: "*.sso.test" }],
        },
      ],
    },
  );
  const pin = createHash("sha256")
    .update(createPublicKey(cert.cert).export({ type: "spki", format: "der" }))
    .digest("base64");
  const server = createServer(
    { key: cert.private, cert: cert.cert },
    async (req, res) => {
      try {
        const host = req.headers.host,
          id = host.split(".")[0];
        if (!["key", ...ids].includes(id) || "https://" + host !== url(id))
          throw Error();
        const asset =
          id !== "key" &&
          (appAssets[req.url] || (id === "pan" && demoAssets[req.url]));
        if (asset) {
          res.writeHead(200, {
            "content-type":
              (asset.endsWith(".js")
                ? "text/javascript"
                : asset.endsWith(".css")
                  ? "text/css"
                  : "text/html") + ";charset=utf-8",
          });
          return res.end(readFileSync(asset));
        }
        let chunks = [];
        for await (const part of req) chunks.push(part);
        const out = await mf.dispatchFetch(url(id) + req.url, {
          method: req.method,
          headers: {
            ...req.headers,
            "x-local-mode": req.headers["sec-fetch-mode"] || "cors",
          },
          body: chunks.length ? Buffer.concat(chunks) : undefined,
          redirect: "manual",
        });
        const responseBody = Buffer.from(await out.arrayBuffer());
        res.writeHead(out.status, {
          ...Object.fromEntries(out.headers),
          "set-cookie": out.headers.getSetCookie(),
        });
        res.end(responseBody);
      } catch (error) {
        console.error("Local proxy request failed:", error);
        res.writeHead(503);
        res.end();
      }
    },
  );
  await new Promise((ok) => server.listen(8443, "127.0.0.1", ok));
  const browser = await chromium.launch({
    channel: "chromium",
    headless: !persist,
    args: [
      "--no-proxy-server",
      "--host-resolver-rules=MAP *.sso.test 127.0.0.1, MAP * ~NOTFOUND",
      "--ignore-certificate-errors-spki-list=" + pin,
    ],
  });
  return {
    browser,
    db,
    mf,
    invite,
    credentials,
    async interruptCenter() {
      if (persist) throw Error("仅临时测试实例可注入故障");
      const script =
        "import {WorkerEntrypoint} from 'cloudflare:workers';export class AuthService extends WorkerEntrypoint {verifySession(){throw new Error('unavailable')}};export default {fetch(){return new Response(null,{status:503})}}";
      await mf.setOptions(
        convertV4MiniflareOptions({
          workers: [{ ...workers[0], script }, ...workers.slice(1)],
        }),
      );
    },
    async close() {
      await browser.close();
      server.close();
      await mf.dispose();
    },
  };
}
if (import.meta.main) {
  const l = await local(true);
  mkdirSync(".local", { recursive: true });
  if (l.invite) writeFileSync(".local/invite", l.invite);
  console.log("本地邀请见 .local/invite");
  const page = await l.browser.newPage();
  await page.goto(url("pan") + "/files");
  l.browser.on("disconnected", () => process.exit());
}
