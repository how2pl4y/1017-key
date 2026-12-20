import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import { b64, bytes, need, rand, valid } from "./common.js";

const scheme = "pbkdf2-sha256-5000-hmac-v1";
const iterations = 5000;
const dummy = "A".repeat(43);

export function validUsername(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    !/[\x00-\x1f\x7f]/.test(value) &&
    value === value.trim()
  );
}

export function validPassword(value) {
  if (typeof value !== "string" || value.length > 36) return false;
  const length = Array.from(value.normalize("NFC")).length;
  return length >= 6 && length <= 18;
}

async function derive(password, salt, pepper) {
  need(valid(pepper), "unavailable");
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    bytes(password.normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const digest = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: Buffer.from(salt, "base64url"),
      iterations,
    },
    passwordKey,
    256,
  );
  // The independent runtime secret protects the lower-cost verifier if only D1 is exposed.
  const pepperKey = await crypto.subtle.importKey(
    "raw",
    Buffer.from(pepper, "base64url"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", pepperKey, digest));
}

export async function createPassword(password, pepper) {
  need(validPassword(password));
  const salt = rand();
  return [scheme, salt, b64(await derive(password, salt, pepper))].join("$");
}

export async function verifyPassword(password, verifier, pepper) {
  if (!validPassword(password)) return false;
  const [version, salt, digest, ...extra] = String(verifier ?? "").split("$");
  const exists =
    version === scheme && valid(salt) && valid(digest) && !extra.length;
  const actual = await derive(password, exists ? salt : dummy, pepper);
  const equal = timingSafeEqual(
    actual,
    Buffer.from(exists ? digest : dummy, "base64url"),
  );
  return exists && equal;
}
