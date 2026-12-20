import { readFileSync, writeFileSync } from "node:fs";

export function createProductionConfig(
  databaseId,
  siteKey = process.env.TURNSTILE_SITE_KEY,
  authOrigin = process.env.AUTH_ORIGIN,
) {
  const config = JSON.parse(
    readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"),
  );
  const id = databaseId || config.d1_databases[0].database_id;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    throw new Error("请配置真实 D1 UUID（构建变量 D1_DATABASE_ID）");

  config.d1_databases[0].database_id = id;
  const origin = authOrigin || config.vars.AUTH_ORIGIN;
  if (
    !URL.canParse(origin) ||
    new URL(origin).protocol !== "https:" ||
    new URL(origin).origin !== origin
  )
    throw new Error("AUTH_ORIGIN 必须为完整 HTTPS origin，且没有末尾斜线");
  config.vars.AUTH_ORIGIN = origin;
  config.vars.TURNSTILE = "on";
  if (siteKey) config.vars.SITE_KEY = siteKey;
  config.routes = [
    { pattern: new URL(config.vars.AUTH_ORIGIN).hostname, custom_domain: true },
  ];
  return config;
}

export function writeProductionConfig(config) {
  writeFileSync(
    new URL("./wrangler.production.jsonc", import.meta.url),
    JSON.stringify(config, null, 2) + "\n",
  );
}

if (import.meta.main) {
  if (!process.env.AUTH_ORIGIN)
    throw new Error("请通过构建变量 AUTH_ORIGIN 提供正式中心 HTTPS origin");
  const config = createProductionConfig(process.env.D1_DATABASE_ID);
  if (
    /(^|\.)example\.(com|net|org)$/.test(
      new URL(config.vars.AUTH_ORIGIN).hostname,
    )
  )
    throw new Error("AUTH_ORIGIN 必须使用实际部署域名");
  const siteKey = config.vars.SITE_KEY;
  if (!siteKey || siteKey === "REPLACE_ME" || /^[123]x0+/.test(siteKey))
    throw new Error(
      "请配置生产 Turnstile Site Key（构建变量 TURNSTILE_SITE_KEY）",
    );
  writeProductionConfig(config);
}
