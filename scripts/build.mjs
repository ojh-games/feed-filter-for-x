// Builds browser-specific packages from the shared extension/ folder.
//   node scripts/build.mjs          → dist/chrome/, dist/firefox/ and a zip for each
// No dependencies; needs the `zip` command for the zips.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "extension");
const dist = join(root, "dist");
const base = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));
const version = base.version;

// Firefox: event-page background, add-on ID, data-collection declaration (required on AMO since Nov 2025).
// strict_min_version 140: MAIN-world content scripts need 128+, data_collection_permissions needs 140+.
function firefoxManifest(m) {
  const { key, minimum_chrome_version, background, ...rest } = m;
  return {
    ...rest,
    background: { scripts: [background.service_worker] },
    browser_specific_settings: {
      gecko: {
        id: "feed-filter-for-x@ojh-games",
        strict_min_version: "140.0",
        data_collection_permissions: { required: ["none"] },
      },
    },
  };
}

const targets = {
  chrome: (m) => m,
  firefox: firefoxManifest,
};

rmSync(dist, { recursive: true, force: true });
for (const [name, transform] of Object.entries(targets)) {
  const out = join(dist, name);
  mkdirSync(out, { recursive: true });
  cpSync(src, out, { recursive: true });
  writeFileSync(join(out, "manifest.json"), JSON.stringify(transform(structuredClone(base)), null, 2) + "\n");
  const zip = join(dist, `feed-filter-for-x-${version}-${name}.zip`);
  execFileSync("zip", ["-qr", "-X", zip, ".", "-x", ".*"], { cwd: out });
  console.log(`built ${name}: ${zip}`);
}
