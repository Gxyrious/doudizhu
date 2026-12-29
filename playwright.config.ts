import { defineConfig } from '@playwright/test'

const target = process.env.GAME_URL
const baseURL = target || 'http://127.0.0.1:4189'
export default defineConfig({
  testDir: './e2e',
  timeout: target ? 180000 : 70000,
  expect: { timeout: 8000 },
  workers: 1,
  use: {
    baseURL,
    headless: true,
    launchOptions: { args: ['--mute-audio', '--disable-speech-api'] },
    viewport: { width: 1366, height: 768 },
    screenshot: 'only-on-failure',
  },
  reporter: [['list']],
  webServer: target
    ? undefined
    : {
        command: 'npx tsx e2e/serve.ts',
        url: baseURL + '/health',
        timeout: 20000,
      },
})
