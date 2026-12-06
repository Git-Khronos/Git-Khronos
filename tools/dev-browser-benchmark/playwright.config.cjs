const { defineConfig, devices } = require('@playwright/test');

const port = Number(process.env.BENCH_PORT);
const baseURL = `http://127.0.0.1:${port}`;
module.exports = defineConfig({
  testDir: __dirname,
  testMatch: 'feedback.spec.cjs',
  workers: 1,
  retries: 0,
  reporter: 'line',
  outputDir: process.env.BENCH_OUTPUT,
  use: { ...devices['Desktop Chrome'], baseURL, colorScheme: 'dark', locale: 'en-US' },
  webServer: process.env.BENCH_MODE === 'fresh' ? {
    cwd: process.env.BENCH_WORKSPACE,
    command: `node node_modules/@angular/cli/bin/ng.js serve desktop --watch=false --no-hmr --live-reload=false --host 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  } : undefined,
});
