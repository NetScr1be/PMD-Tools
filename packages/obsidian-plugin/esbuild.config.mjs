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
  // Obsidian installs only main.js, manifest.json and styles.css, so the
  // starter fonts have to be inside main.js.
  loader: { '.ttf': 'base64' },
  // Obsidian provides all of these as globals at runtime (same convention
  // the official obsidian-sample-plugin uses, confirmed against
  // references/obsidian-sample-plugin/esbuild.config.mjs) -- externalizing
  // them avoids bundling a second CodeMirror instance that wouldn't share
  // state with Obsidian's own editor.
  external: [
    'obsidian',
    '@codemirror/autocomplete',
    '@codemirror/collab',
    '@codemirror/commands',
    '@codemirror/language',
    '@codemirror/lint',
    '@codemirror/search',
    '@codemirror/state',
    '@codemirror/view',
    '@lezer/common',
    '@lezer/highlight',
    '@lezer/lr',
  ],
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
