import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
await build({
  entryPoints: {
    viewer: "src/viewer.mjs",
    admin: "src/admin.mjs",
    mobile: "src/mobile-client.mjs",
  },
  entryNames: "[name]",
  outdir: "dist/assets",
  bundle: true,
  minify: true,
  format: "esm",
  sourcemap: false,
  legalComments: "linked",
});
console.log("Bundled viewer, admin and all runtime assets in dist/.");
