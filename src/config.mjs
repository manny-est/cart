import { isIP } from "node:net";
export function readConfig(env = process.env) {
  const mobileEnabled = env.MOBILE_JOIN_ENABLED ?? "false",
    mobileMaxPlayers = Number(env.MOBILE_MAX_PLAYERS ?? 50),
    mobileSessionHours = Number(env.MOBILE_SESSION_HOURS ?? 8);
  if (!["true", "false"].includes(mobileEnabled))
    throw new Error("MOBILE_JOIN_ENABLED must be true or false");
  if (
    !Number.isInteger(mobileMaxPlayers) ||
    mobileMaxPlayers < 1 ||
    mobileMaxPlayers > 100
  )
    throw new Error("MOBILE_MAX_PLAYERS must be an integer from 1 to 100");
  if (
    !Number.isFinite(mobileSessionHours) ||
    mobileSessionHours < 1 / 60 ||
    mobileSessionHours > 168
  )
    throw new Error(
      "MOBILE_SESSION_HOURS must be from 1/60 (one minute) to 168 (one week)",
    );
  let publicOrigin;
  if (env.PUBLIC_ORIGIN?.trim()) {
    try {
      const url = new URL(env.PUBLIC_ORIGIN.trim());
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash ||
        url.hostname.includes("*")
      )
        throw new Error();
      publicOrigin = url.origin;
    } catch {
      throw new Error(
        "PUBLIC_ORIGIN must be one absolute HTTP(S) origin without credentials, path, query or fragment",
      );
    }
  }
  for (const key of ["ADMIN_PASSWORD", "API_TOKEN"])
    if (!env[key]?.trim())
      throw new Error(`${key} must be configured and non-empty`);
  for (const key of ["ADMIN_PASSWORD", "API_TOKEN"]) {
    const value = env[key].trim().toLowerCase();
    if (
      /^(?:replace[-_ ]|change[-_ ]?me|your[-_ ]|example|placeholder)/.test(
        value,
      ) ||
      ["admin", "password", "secret", "token", "changethis"].includes(value)
    )
      throw new Error(
        `${key} must be a private credential, not an example placeholder`,
      );
  }
  const trustedProxyCidrs = (env.TRUSTED_PROXY_CIDRS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const cidr of trustedProxyCidrs) {
    const [address, bits, ...extra] = cidr.split("/"),
      family = isIP(address),
      max = family === 4 ? 32 : 128;
    if (
      !family ||
      extra.length ||
      (bits !== undefined &&
        (!/^\d+$/.test(bits) || Number(bits) < 1 || Number(bits) > max))
    )
      throw new Error(
        "TRUSTED_PROXY_CIDRS must contain explicit IP addresses or CIDRs; wildcard trust is forbidden",
      );
  }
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
  if (!["true", "false"].includes(env.LOGO_ENABLED ?? "false"))
    throw new Error("LOGO_ENABLED must be true or false");
  if(env.COOKIE_NAMESPACE&&!/^[a-z][a-z0-9_]{0,31}$/.test(env.COOKIE_NAMESPACE))throw new Error("COOKIE_NAMESPACE must be a short lowercase identifier");
  return {
    cookieNamespace:env.COOKIE_NAMESPACE??"cart",
    reviewLabel:(env.REVIEW_LABEL??"").slice(0,100),
    mobileEnabled: mobileEnabled === "true",
    mobileMaxPlayers,
    mobileSessionMs: mobileSessionHours * 3600000,
    logoEnabled: env.LOGO_ENABLED === "true",
    logoFile: env.LOGO_FILE?.trim() || null,
    publicOrigin,
    trustedProxyCidrs,
    adminPassword: env.ADMIN_PASSWORD,
    apiToken: env.API_TOKEN,
    useUserGuid: guid === "true",
    cooldownMs: cooldown * 1000,
    dataPath: env.DATA_PATH ?? "/data/cart.sqlite",
    port: Number(env.PORT ?? 3000),
  };
}

// Deployment/security wiring has no public factory credential. Only product
// configuration is reset; transport, credentials and the data volume stay valid.
export function applyFactoryGameDefaults(config) {
  const defaults = readConfig({ADMIN_PASSWORD:config.adminPassword, API_TOKEN:config.apiToken});
  for (const key of ['reviewLabel','mobileEnabled','mobileMaxPlayers','mobileSessionMs','logoEnabled','logoFile','useUserGuid','cooldownMs'])
    config[key] = defaults[key];
  return config;
}
