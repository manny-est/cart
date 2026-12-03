// Anonymous, read-only registry checks. Fail closed on auth/rate-limit/network errors.
import { readFileSync } from "node:fs";
const repository = "mannyest/cart";
const types = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");
let token;
async function get(path, missing = false) {
  if (!token) {
    const response = await fetch(
      `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repository}:pull`,
    );
    if (!response.ok)
      throw Error(
        `Registry authentication unavailable: HTTP ${response.status}`,
      );
    token = (await response.json()).token;
  }
  const response = await fetch(
    `https://registry-1.docker.io/v2/${repository}/${path}`,
    { headers: { Authorization: `Bearer ${token}`, Accept: types } },
  );
  if (missing && response.status === 404) return null;
  if (!response.ok)
    throw Error(`Registry request failed: HTTP ${response.status}`);
  return {
    data: await response.json(),
    digest: response.headers.get("docker-content-digest"),
  };
}
export function versionParts(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw Error("Stable version must be MAJOR.MINOR.PATCH");
  return version.split(".").map(Number);
}
export async function metadata(tag) {
  const root = await get("manifests/" + encodeURIComponent(tag), true);
  if (!root) return null;
  const descriptors = root.data.manifests?.filter((m) =>
    ["amd64", "arm64"].includes(m.platform?.architecture),
  );
  const child = descriptors
    ? await get("manifests/" + descriptors[0].digest)
    : root;
  const config = (await get("blobs/" + child.data.config.digest)).data;
  return {
    digest: root.digest,
    version: config.config?.Labels?.["org.opencontainers.image.version"],
    revision: config.config?.Labels?.["org.opencontainers.image.revision"],
    license: config.config?.Labels?.["org.opencontainers.image.licenses"],
    platforms: descriptors?.map(
      (m) => m.platform.os + "/" + m.platform.architecture,
    ) ?? [config.os + "/" + config.architecture],
  };
}
export async function assertUnused(version) {
  versionParts(version);
  if (await metadata(version))
    throw Error(
      `Numbered release ${version} already exists; it will not be overwritten.`,
    );
  return true;
}
export async function canPromote(version) {
  const next = versionParts(version),
    current = await metadata("latest");
  if (!current) return true;
  const old = versionParts(current.version);
  for (let i = 0; i < 3; i++) if (next[i] !== old[i]) return next[i] > old[i];
  return false;
}
const [command, value] = process.argv.slice(2);
try {
  if (command === "check-unused") {
    await assertUnused(value);
    console.log(`Numbered release ${value} is unused.`);
  } else if (command === "metadata") {
    console.log(JSON.stringify(await metadata(value), null, 2));
  } else if (command === "validate-tag") {
    const version = value?.replace(/^v/, "");
    versionParts(version);
    if (value !== `v${version}`)
      throw Error("Git release tags must start with v");
    if (JSON.parse(readFileSync("package.json", "utf8")).version !== version)
      throw Error("Git tag and package.json version must match");
    console.log(version);
  } else if (command === "can-promote") {
    console.log(await canPromote(value));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
