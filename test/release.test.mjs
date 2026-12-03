import test from "node:test";
import assert from "node:assert/strict";
import {
  assertUnused,
  canPromote,
  metadata,
  versionParts,
} from "../scripts/registry.mjs";
function registry(t, { exists = true, version = "1.0.0", status = 200 } = {}) {
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = String(input);
    if (url.includes("auth.docker.io"))
      return new Response(JSON.stringify({ token: "anonymous-fixture" }));
    if (status !== 200) return new Response("{}", { status });
    if (url.includes("/manifests/"))
      return new Response(
        JSON.stringify(
          exists
            ? { schemaVersion: 2, config: { digest: "sha256:config" } }
            : {},
        ),
        {
          status: exists ? 200 : 404,
          headers: { "docker-content-digest": "sha256:fixture" },
        },
      );
    return new Response(
      JSON.stringify({
        os: "linux",
        architecture: "amd64",
        config: {
          Labels: {
            "org.opencontainers.image.version": version,
            "org.opencontainers.image.revision": "fixture-commit",
            "org.opencontainers.image.licenses": "MIT",
          },
        },
      }),
    );
  });
}
test("release guard refuses existing numbered releases and unstable version strings", async (t) => {
  registry(t);
  await assert.rejects(assertUnused("1.0.0"), /already exists/);
  for (const version of ["1.0.0-rc.1", "v1.0.0", "01.0.0", "1.0", "latest"])
    assert.throws(() => versionParts(version), /Stable version/);
});
test("registry checks fail closed on rate limit instead of treating it as an unused release", async (t) => {
  registry(t, { status: 429 });
  await assert.rejects(assertUnused("1.0.0"), /HTTP 429/);
  await assert.rejects(canPromote("1.0.1"), /HTTP 429/);
});
test("missing tags are unused and may initialize latest", async (t) => {
  registry(t, { exists: false });
  assert.equal(await metadata("1.0.0"), null);
  assert.equal(await assertUnused("1.0.0"), true);
  assert.equal(await canPromote("1.0.0"), true);
});
test("latest advances only for a newer stable version", async (t) => {
  registry(t, { version: "1.2.0" });
  assert.equal(await canPromote("1.1.9"), false);
  assert.equal(await canPromote("1.2.0"), false);
  assert.equal(await canPromote("1.2.1"), true);
  assert.equal(await canPromote("2.0.0"), true);
});
