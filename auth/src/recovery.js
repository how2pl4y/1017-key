import { valid } from "./common.js";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const group = (key) => key.match(/.{5}/g).join("-");

export function generateRecoveryKey() {
  const random = crypto.getRandomValues(new Uint8Array(25));
  return group(Array.from(random, (byte) => alphabet[byte & 31]).join(""));
}

export function enrollmentKey(value) {
  if (typeof value !== "string" || value.length > 256) return null;
  const input = value.replace(/\s/g, "");
  if (valid(input)) return { source: "invites", code: input };
  const compact = input.replace(/-/g, "").toUpperCase();
  return /^[A-HJ-NP-Z2-9]{25}$/.test(compact)
    ? { source: "recovery", code: group(compact) }
    : null;
}
