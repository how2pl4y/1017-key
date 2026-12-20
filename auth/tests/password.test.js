import test from "node:test";
import assert from "node:assert/strict";
import { rand } from "../src/common.js";
import {
  createPassword,
  validPassword,
  verifyPassword,
} from "../src/password.js";

test("6–18 字符密码、独立盐及服务端密钥", async () => {
  const password = "testPass123";
  const pepper = rand();
  assert(!validPassword("a".repeat(5)));
  assert(validPassword("a".repeat(6)));
  assert(validPassword("a".repeat(18)));
  assert(!validPassword("a".repeat(19)));
  assert(validPassword("🔑".repeat(18)));
  assert(!validPassword("🔑".repeat(19)));
  const first = await createPassword(password, pepper);
  const second = await createPassword(password, pepper);
  assert.notEqual(first, second);
  assert(!first.includes(password));
  assert(await verifyPassword(password, first, pepper));
  assert(!(await verifyPassword(password + "x", first, pepper)));
  assert(!(await verifyPassword(password, first, rand())));
  assert(!(await verifyPassword(password, null, pepper)));
  await assert.rejects(createPassword(password), /unavailable/);
  await assert.rejects(createPassword("short", pepper), /invalid_request/);
});
