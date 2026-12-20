import test from "node:test";
import assert from "node:assert/strict";
import { readAvatar } from "../src/avatar.js";

test("压缩后的上传上限不影响已保存的大头像", async () => {
  const bytes = new ArrayBuffer(2 * 1024 * 1024);
  const bucket = {
    async get(key) {
      assert.equal(key, "avatars/user");
      return {
        size: bytes.byteLength,
        httpMetadata: { contentType: "image/png" },
        arrayBuffer: async () => bytes,
      };
    },
  };
  const image = await readAvatar(bucket, "user");
  assert.equal(image.type, "image/png");
  assert.equal(image.bytes.byteLength, bytes.byteLength);
});
