// @ts-check
import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

// The React demo's pinleon port and id come from its config (written by /pinleon:setup).
const react = JSON.parse(fs.readFileSync('demo/react-vite/.pinleon/config.json', 'utf8'));
process.env.PINLEON_REACT_PORT = String(react.port);

const chrome = {
  ...devices['Desktop Chrome'],
  // evil.test resolves to this machine, so a real foreign-origin page can attack the local server
  launchOptions: { args: ['--host-resolver-rules=MAP evil.test 127.0.0.1'] },
};

export default defineConfig({
  testDir: 'test/e2e',
  workers: 1, // tests share notes folders
  reporter: [['list']],
  use: { screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'plain', testMatch: /(widget|security|claude-fix)\.spec\.js/, use: { ...chrome, baseURL: 'http://localhost:5173' } },
    { name: 'react', testMatch: /react\.spec\.js/, use: { ...chrome, baseURL: 'http://localhost:5175' } },
  ],
  webServer: [
    { command: 'node demo/serve.js plain', url: 'http://localhost:5173', reuseExistingServer: true },
    { command: 'npx vite', cwd: 'demo/react-vite', url: 'http://localhost:5175', reuseExistingServer: true },
    { command: 'node plugin/server/index.js --http-only --project demo/react-vite', url: `http://127.0.0.1:${react.port}/widget.js`, reuseExistingServer: true },
  ],
});
