import { defineConfig } from '@playwright/test';
import crypto from 'node:crypto';

const browserName = process.env.PLAYWRIGHT_BROWSER || 'chromium';
const browserOffsets = { chromium: 0, firefox: 1, webkit: 2 };
if (!(browserName in browserOffsets)) throw new Error('Unsupported Playwright browser');
const offset = browserOffsets[browserName];
const port = 5174 + offset;
const apiPort = 4101 + offset;
const origin = `http://127.0.0.1:${port}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
process.env.NODE_ENV = 'test';
process.env.TEST_DB_NAME = offset === 0 ? 'lucid_e2e' : `lucid_e2e_${browserName}`;
process.env.TEST_DB_HOST = 'localhost';
process.env.STORAGE_DRIVER = 'local';
process.env.LUCID_E2E_PASSWORD ||= crypto.randomBytes(24).toString('base64url');
process.env.SEED_DEMO_PASSWORD = process.env.LUCID_E2E_PASSWORD;
process.env.CORS_ORIGIN = origin;
process.env.VITE_API_PROXY_TARGET = apiOrigin;
process.env.LUCID_E2E_API_PORT = String(apiPort);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90000,
  expect: { timeout: 15000 },
  forbidOnly: Boolean(process.env.CI),
  outputDir: `test-results/${browserName}`,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: `playwright-report/${browserName}` }],
    ['json', { outputFile: `../test-results/e2e-${browserName}-results.json` }],
  ],
  use: {
    baseURL: origin,
    browserName,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node ../scripts/e2e-server.mjs',
      url: `${apiOrigin}/api/v1/ready`,
      timeout: 120000,
      reuseExistingServer: false,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
      url: origin,
      timeout: 60000,
      reuseExistingServer: false,
    },
  ],
});
