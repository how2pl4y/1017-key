import { need } from "./common.js";

// Keep avatars stored before browser compression readable.
const maxStoredSize = 2 * 1024 * 1024;
const maxUploadSize = 128 * 1024;
const types = ["image/png", "image/jpeg", "image/webp"];
const key = (uid) => "avatars/" + uid;

function imageType(bytes) {
  const fourCC = (i) => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (
    bytes.length >= 33 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) &&
    fourCC(12) === "IHDR"
  )
    return "image/png";
  if (
    bytes.length > 4 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  )
    return "image/jpeg";
  if (
    bytes.length >= 20 &&
    fourCC(0) === "RIFF" &&
    fourCC(8) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(fourCC(12))
  )
    return "image/webp";
}

export async function avatarVersion(bucket, uid) {
  let timer;
  try {
    const object = await Promise.race([
      bucket.head(key(uid)),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 1000);
      }),
    ]);
    return object && types.includes(object.httpMetadata?.contentType)
      ? object.etag
      : null;
  } catch {
    // A profile image should not prevent a user from signing in.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function readAvatar(bucket, uid) {
  const object = await bucket.get(key(uid));
  if (!object) return null;
  const type = object.httpMetadata?.contentType;
  need(types.includes(type) && object.size <= maxStoredSize, "unavailable");
  return { type, bytes: await object.arrayBuffer() };
}

export async function writeAvatar(bucket, uid, request) {
  const type = request.headers.get("content-type");
  need(types.includes(type) && request.body, "avatar_type");
  const reader = request.body.getReader();
  const buffer = new Uint8Array(maxUploadSize);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > maxUploadSize) {
        await reader.cancel().catch(() => {});
        need(false, "avatar_size");
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = buffer.subarray(0, size);
  need(imageType(bytes) === type, "avatar_type");
  await bucket.put(key(uid), bytes, { httpMetadata: { contentType: type } });
}

export async function removeAvatar(bucket, uid) {
  await bucket.delete(key(uid));
}
