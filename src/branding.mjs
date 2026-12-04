import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function loadRoofLogo(config) {
  if (!config.logoEnabled) return null;
  if (!config.logoFile)
    return {
      data: readFileSync(
        fileURLToPath(new URL("../dist/roof-logo.svg", import.meta.url)),
      ),
      type: "image/svg+xml",
    };
  try {
    if (statSync(config.logoFile).size > 2 * 1024 * 1024) throw Error();
    const data = readFileSync(config.logoFile);
    const type = data
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      ? "image/png"
      : data[0] === 255 && data[1] === 216 && data[2] === 255
        ? "image/jpeg"
        : data.toString("ascii", 0, 4) === "RIFF" &&
            data.toString("ascii", 8, 12) === "WEBP"
          ? "image/webp"
          : null;
    if (!type) throw Error();
    return { data, type };
  } catch {
    throw Error(
      "LOGO_FILE must be a readable PNG, JPEG or WebP image no larger than 2 MiB",
    );
  }
}
