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

if (!fs.existsSync(manifestPath)) {
  console.log('[G-03 SKIP] packages/obsidian-plugin/manifest.json not yet present.');
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const errors = [];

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
