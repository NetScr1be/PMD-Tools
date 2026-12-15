// eslint.config.mjs
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
  // Build output and non-plugin tooling, not plugin source.
  globalIgnores([
    'node_modules',
    '**/dist',
    '**/*.js.map',
    'packages/obsidian-plugin/main.js',
    '**/*.config.mjs',
    '**/*.config.ts',
    'scripts/**',
    'playwright.config.ts',
    '**/tests/**',
    '**/*.test.ts',
    '**/*.spec.ts',
    // Separate repo now (NetScr1be/pmd-pwa-editor), mounted as a git
    // submodule -- a standalone browser app, not Obsidian plugin code.
    // It has (or should get) its own independent lint setup.
    'packages/pwa-editor/**',
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['eslint.config.mjs'],
        },
      },
    },
  },
]);
