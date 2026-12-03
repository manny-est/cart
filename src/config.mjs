export function readConfig(env = process.env) {
  for (const key of ["ADMIN_PASSWORD", "API_TOKEN"])
    if (!env[key]?.trim())
      throw new Error(`${key} must be configured and non-empty`);
  if (env.API_TOKEN === env.ADMIN_PASSWORD)
    throw new Error("ADMIN_PASSWORD and API_TOKEN must be different");
  const guid = env.USE_USER_GUID ?? "false",
    cooldown = Number(env.USER_COMMAND_COOLDOWN_SECONDS ?? 5);
  if (!["true", "false"].includes(guid))
    throw new Error("USE_USER_GUID must be true or false");
  if (!Number.isFinite(cooldown) || cooldown < 0 || cooldown > 86400)
    throw new Error(
      "USER_COMMAND_COOLDOWN_SECONDS must be between 0 and 86400",
    );
  return {
    adminPassword: env.ADMIN_PASSWORD,
    apiToken: env.API_TOKEN,
    useUserGuid: guid === "true",
    cooldownMs: cooldown * 1000,
    dataPath: env.DATA_PATH ?? "/data/cart.sqlite",
    port: Number(env.PORT ?? 3000),
  };
}
