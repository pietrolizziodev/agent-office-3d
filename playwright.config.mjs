import { defineConfig } from '@playwright/test';

const port = 5199;

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.mjs',
  fullyParallel: true,
  workers: 2, // software WebGL is heavy on the CPU
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1280, height: 720 },
    launchOptions: {
      // Set CHROME_PATH to use a Chrome that is already installed instead of Playwright's own.
      executablePath: process.env.CHROME_PATH || undefined,
      // Works on machines without a GPU, such as CI.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: { command: 'node scripts/serve.mjs', url: `http://127.0.0.1:${port}`, env: { PORT: String(port) }, reuseExistingServer: false },
});
