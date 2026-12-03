export function readConfig(env = process.env) {
  for (const key of ["ADMIN_PASSWORD", "API_TOKEN"])
    if (!env[key]?.trim())
      throw new Error(`${key} must be configured and non-empty`);
  if (env.API_TOKEN === env.ADMIN_PASSWORD)
    throw new Error("ADMIN_PASSWORD and API_TOKEN must be different");
  const guid = env.USE_USER_GUID ?? "false",
    rawCooldown = env.USER_COMMAND_COOLDOWN_SECONDS ?? "5",
    cooldown = Number(rawCooldown);
  if (!["true", "false"].includes(guid))
    throw new Error("USE_USER_GUID must be true or false");
  if (
    String(rawCooldown).trim() === "" ||
    !Number.isFinite(cooldown * 1000) ||
    cooldown < 0
  )
    throw new Error(
      "USER_COMMAND_COOLDOWN_SECONDS must be a non-negative finite number",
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
