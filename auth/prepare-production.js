import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { rand, hash } from "./src/common.js";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { schema } from "./schema.js";
import { validUsername } from "./src/password.js";
import {
  createProductionConfig,
  writeProductionConfig,
} from "./configure-build.js";

const [uuid, owner, dir] = process.argv.slice(2);
const checkOnly = uuid === "--check";
const outside = dir && relative(resolve(".."), resolve(dir));
if (
  !checkOnly &&
  (!uuid ||
    !validUsername(owner) ||
    !outside ||
    !(
      outside === ".." ||
      outside.startsWith(".." + (process.platform === "win32" ? "\\" : "/")) ||
      isAbsolute(outside)
    ))
)
  throw Error("请在 auth 目录传入 D1 UUID、用户名、仓库外的新目录");
const databaseId = checkOnly ? "00000000-0000-4000-8000-000000000001" : uuid;
const config = createProductionConfig(
  databaseId,
  undefined,
  checkOnly ? "https://identity.example.test" : undefined,
);
if (checkOnly)
  assert.equal(config.vars.AUTH_ORIGIN, "https://identity.example.test");
assert.equal(config.vars.TURNSTILE, "on");
assert.equal(config.d1_databases[0].database_id, databaseId);
assert.deepEqual(config.r2_buckets, [
  { binding: "AVATARS", bucket_name: "1017-key" },
]);
assert.deepEqual(config.routes, [
  { pattern: new URL(config.vars.AUTH_ORIGIN).hostname, custom_domain: true },
]);
const name = checkOnly ? "O'Neil" : owner;
const uid = rand(),
  invite = rand();
const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
const seed = [
  "INSERT INTO users(id,username) VALUES(" +
    quote(uid) +
    "," +
    quote(name) +
    ");",
  "INSERT INTO administrators(uid) VALUES(" + quote(uid) + ");",
  "INSERT INTO invites VALUES(" +
    quote(await hash(invite)) +
    "," +
    quote(uid) +
    ",unixepoch()+86400);",
].join("\n");
const db = new DatabaseSync(":memory:");
db.exec(schema);
db.exec(seed);
assert.equal(db.prepare("SELECT username FROM users").get().username, name);
assert.equal(db.prepare("SELECT uid FROM administrators").get().uid, uid);
assert.equal(db.prepare("SELECT count(*) n FROM apps").get().n, 0);
assert.equal(
  db.prepare("SELECT hash FROM invites").get().hash,
  await hash(invite),
);
assert(!seed.includes(invite));
db.close();
if (!checkOnly) {
  mkdirSync(dir, { mode: 0o700 });
  const save = (file, data) =>
    writeFileSync(file, data, { flag: "wx", mode: 0o600 });
  writeProductionConfig(config);
  save(join(dir, "owner.txt"), invite);
  save(join(dir, "seed.sql"), seed);
}
console.log(
  checkOnly
    ? "内存库验证通过，未写入文件"
    : "已生成管理员邀请和初始化 SQL，尚未连接 Cloudflare。",
);
