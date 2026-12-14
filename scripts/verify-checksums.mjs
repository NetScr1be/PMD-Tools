/**
 * Verifies `.sha256` companion checksum files for release build artifacts
 * (Obsidian plugin bundle and PWA dist bundle).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Recursively finds `.sha256` files in a directory.
 * @param {string} dir Directory to inspect.
 * @returns {string[]} Sorted `.sha256` file paths.
 */
function findChecksumFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findChecksumFiles(fullPath));
    } else if (entry.name.endsWith('.sha256')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

/**
 * Verifies a single `.sha256` file against its sibling artifact.
 * @param {string} checksumPath Path to the `.sha256` file.
 * @returns {string | null} Error message, or null when valid.
 */
function verifyChecksumFile(checksumPath) {
  const line = fs.readFileSync(checksumPath, 'utf8').trim();
  const match = /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line);
  if (!match) {
    return `${checksumPath}: malformed sha256sum line`;
  }
  const expectedHash = match[1];
  const fileName = match[2];
  const targetPath = path.join(path.dirname(checksumPath), fileName);
  if (!fs.existsSync(targetPath)) {
    return `${checksumPath}: target artifact missing (${targetPath})`;
  }
  const actualHash = crypto.createHash('sha256').update(fs.readFileSync(targetPath)).digest('hex');
  if (actualHash !== expectedHash) {
    return `${checksumPath}: digest mismatch (expected ${expectedHash}, got ${actualHash})`;
  }
  return null;
}

const searchRoots = [
  path.resolve('packages/obsidian-plugin'),
  path.resolve('packages/pwa-editor/dist'),
];

const checksumFiles = searchRoots.flatMap((root) => findChecksumFiles(root));

if (checksumFiles.length === 0) {
  console.log('[SHA256 SKIP] No build artifact .sha256 files generated yet.');
  process.exit(0);
}

const failures = checksumFiles.map(verifyChecksumFile).filter(Boolean);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`[SHA256 FAIL] ${failure}`);
  }
  process.exit(1);
}

console.log(`[SHA256 PASS] Verified ${checksumFiles.length} artifact checksum file(s).`);
