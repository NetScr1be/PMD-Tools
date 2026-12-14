/**
 * Shared build helper to generate `<artifact>.sha256` companion files
 * in standard `sha256sum` format.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates `.sha256` companion files for one or more build artifact paths.
 * @param {string[]} artifactPaths File paths passed via CLI arguments.
 */
function main(artifactPaths) {
  if (artifactPaths.length === 0) {
    console.error('Usage: node scripts/write-checksums.mjs <file> [<file> ...]');
    process.exit(1);
  }
  for (const rawPath of artifactPaths) {
    const resolved = path.resolve(rawPath);
    if (!fs.existsSync(resolved)) {
      console.error(`Artifact not found: ${resolved}`);
      process.exit(1);
    }
    const digest = crypto.createHash('sha256').update(fs.readFileSync(resolved)).digest('hex');
    const fileName = path.basename(resolved);
    fs.writeFileSync(`${resolved}.sha256`, `${digest}  ${fileName}\n`, 'utf8');
  }
  console.log(`Generated ${artifactPaths.length} .sha256 companion file(s).`);
}

main(process.argv.slice(2));
