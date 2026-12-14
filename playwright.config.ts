import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './packages/pwa-editor/tests',
  testMatch: '**/*.spec.ts',
  timeout: 30_000,
  use: {
    headless: true,
  },
});
