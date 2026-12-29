import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:19237',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 19237 --strictPort',
    url: 'http://127.0.0.1:19237',
    env: { VITE_SUPABASE_URL: 'http://127.0.0.1:19238', VITE_SUPABASE_ANON_KEY: 'browser-test-public-placeholder' },
    reuseExistingServer: false,
  },
});
