/**
 * Gate G-03: Obsidian Policy Lint.
 *
 * Verifies `packages/obsidian-plugin/manifest.json` rules and ensures built `main.js`
 * does not bundle Node.js or Electron built-ins.
 */
import fs from 'node:fs';
import path from 'node:path';

const pluginDir = path.resolve('packages/obsidian-plugin');
const manifestPath = path.join(pluginDir, 'manifest.json');
const bundlePath = path.join(pluginDir, 'main.js');
const rootManifestPath = path.resolve('manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.log('[G-03 SKIP] packages/obsidian-plugin/manifest.json not yet present.');
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const errors = [];

// Real incident 2026-12-15: Obsidian's plugin directory/review reads the
// root-level manifest.json (added in 573db7e for the directory listing),
// not packages/obsidian-plugin/manifest.json. Three version bumps in a
// row (0.1.1/0.1.2/0.1.3) only touched the package one -- the root file
// silently stayed at 0.1.0, and nothing caught it until a reviewer on
// Discord pointed a raw `curl .../manifest.json | jq .version` at it.
if (fs.existsSync(rootManifestPath)) {
  const rootManifest = JSON.parse(fs.readFileSync(rootManifestPath, 'utf8'));
  if (rootManifest.version !== manifest.version) {
    errors.push(
      `Root manifest.json version ("${rootManifest.version}") does not match ` +
        `packages/obsidian-plugin/manifest.json version ("${manifest.version}") -- ` +
        `Obsidian's plugin directory reads the root file; bump both together.`,
    );
  }
  // Same class of bug as the version one above, found 2026-12-17: the
  // description was reworded in the root manifest only, leaving the
  // package one (what actually ships and what a user's own Obsidian
  // install shows) stale and inconsistent with the public listing.
  if (rootManifest.description !== manifest.description) {
    errors.push(
      `Root manifest.json description does not match ` +
        `packages/obsidian-plugin/manifest.json description -- both must be edited together.`,
    );
  }
} else {
  errors.push('Root manifest.json is missing -- required for the Obsidian plugin directory listing.');
}

if (typeof manifest.id !== 'string' || !/^[a-z0-9-]+$/.test(manifest.id) || manifest.id.includes('obsidian')) {
  errors.push(`Invalid plugin id "${manifest.id}": must match /^[a-z0-9-]+$/ and omit "obsidian".`);
}
if (manifest.isDesktopOnly !== false) {
  errors.push('manifest.json must declare "isDesktopOnly": false.');
}
if (typeof manifest.description !== 'string' || manifest.description.length === 0 || manifest.description.length > 250 || !manifest.description.endsWith('.')) {
  errors.push('manifest.json "description" must be 1..250 chars and end with ".".');
}
if (typeof manifest.fundingUrl !== 'string' || !manifest.fundingUrl.startsWith('https://www.paypal.com/ncp/payment/')) {
  errors.push('manifest.json "fundingUrl" must point to https://www.paypal.com/ncp/payment/<id>.');
}

if (fs.existsSync(bundlePath)) {
  const bundleText = fs.readFileSync(bundlePath, 'utf8');
  if (bundleText.trim().length === 0) {
    errors.push('Built main.js bundle is empty.');
  }
  const forbiddenBundlePattern = /require\(["'](?:node:[^"']+|fs|path|crypto|os|buffer|electron)["']\)/g;
  const matches = bundleText.match(forbiddenBundlePattern);
  if (matches && matches.length > 0) {
    errors.push(`Built main.js contains forbidden runtime require(s): ${[...new Set(matches)].join(', ')}`);
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    console.error(`[G-03 FAIL] ${err}`);
  }
  process.exit(1);
}

console.log('[G-03 PASS] Obsidian manifest.json and main.js policy checks passed.');
