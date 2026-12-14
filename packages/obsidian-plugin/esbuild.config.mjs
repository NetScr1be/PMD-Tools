/**
 * Build script for `@pmd-tools/obsidian-plugin`.
 * Bundles a single cross-platform `main.js` (`platform: 'browser'`) and emits `.sha256` companions.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import esbuild from 'esbuild';

const pluginRoot = path.resolve(import.meta.dirname);
const outFile = path.join(pluginRoot, 'main.js');

await esbuild.build({
  entryPoints: [path.join(pluginRoot, 'src/main.ts')],
  bundle: true,
  outfile: outFile,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  sourcemap: false,
  minify: false,
  external: ['obsidian', '@codemirror/state', '@codemirror/view'],
  logLevel: 'info',
});

execFileSync(
  process.execPath,
  [
    path.resolve(pluginRoot, '../../scripts/write-checksums.mjs'),
    outFile,
    path.join(pluginRoot, 'manifest.json'),
    path.join(pluginRoot, 'styles.css'),
  ],
  { stdio: 'inherit' },
);
