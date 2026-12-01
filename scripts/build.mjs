// Builds browser-specific packages from the shared extension/ folder.
//   node scripts/build.mjs          → dist/chrome/, dist/firefox/ and a zip for each,
//                                     plus dist/store/…-chrome-store.zip for the Chrome Web Store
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

// Chrome Web Store: the store assigns its own ID and rejects uploads containing "key".
function chromeStoreManifest(m) {
  const { key, ...rest } = m;
  return rest;
}

const targets = {
  chrome: (m) => m,
  firefox: firefoxManifest,
};
// Built separately (dist/store/) so release uploads of dist/*.zip don't include it.
const storeTargets = {
  "chrome-store": chromeStoreManifest,
};

rmSync(dist, { recursive: true, force: true });
const jobs = [
  ...Object.entries(targets).map(([name, t]) => [name, t, dist]),
  ...Object.entries(storeTargets).map(([name, t]) => [name, t, join(dist, "store")]),
];
for (const [name, transform, zipDir] of jobs) {
  const out = join(dist, name);
  mkdirSync(out, { recursive: true });
  cpSync(src, out, { recursive: true });
  writeFileSync(join(out, "manifest.json"), JSON.stringify(transform(structuredClone(base)), null, 2) + "\n");
  mkdirSync(zipDir, { recursive: true });
  const zip = join(zipDir, `feed-filter-for-x-${version}-${name}.zip`);
  execFileSync("zip", ["-qr", "-X", zip, ".", "-x", ".*"], { cwd: out });
  console.log(`built ${name}: ${zip}`);
}
