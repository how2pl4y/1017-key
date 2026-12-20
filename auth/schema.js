import { readFileSync } from "node:fs";

export const schema = readFileSync(
  new URL("./schema.sql", import.meta.url),
  "utf8",
);

export async function initializeLocalDatabase(db) {
  const initialized = await db
    .prepare("SELECT name FROM sqlite_master WHERE name='users'")
    .first();
  if (initialized) return false;
  await db.exec(schema);
  return true;
}
