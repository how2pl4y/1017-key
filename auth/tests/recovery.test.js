import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { schema } from "../schema.js";
import { rand } from "../src/common.js";
import { enrollmentKey, generateRecoveryKey } from "../src/recovery.js";

test("恢复密钥分组、大小写和邀请码格式区分", () => {
  const key = generateRecoveryKey();
  assert.match(key, /^[A-HJ-NP-Z2-9]{5}(?:-[A-HJ-NP-Z2-9]{5}){4}$/);
  assert.deepEqual(enrollmentKey(key.toLowerCase().replaceAll("-", " ")), {
    source: "recovery",
    code: key,
  });
  const invite = rand();
  assert.deepEqual(enrollmentKey(invite), { source: "invites", code: invite });
  assert.equal(enrollmentKey("AAAAA-BBBBB"), null);
  assert.equal(enrollmentKey("11111-00000-OOOOO-IIIII-AAAAA"), null);
});

test("每个账号只能保存一把具有生成时间的恢复密钥", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(schema);
    db.exec(
      "INSERT INTO users(id,username) VALUES('u','测试'),('v','另一用户')",
    );
    db.exec(
      "INSERT INTO recovery VALUES('current','u',12345),('other','v',12346)",
    );
    assert.throws(
      () => db.exec("INSERT INTO recovery VALUES('duplicate','u',12347)"),
      /UNIQUE constraint failed/,
    );
    assert.throws(
      () => db.exec("INSERT INTO recovery VALUES('missing','u',NULL)"),
      /NOT NULL constraint failed/,
    );
    assert.throws(
      () => db.exec("INSERT INTO recovery VALUES('invalid','u',0)"),
      /CHECK constraint failed/,
    );
  } finally {
    db.close();
  }
});
