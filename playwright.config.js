/*
 * Конфигурация Playwright для smoke-тестов F1 Paddock.
 *
 * Адрес проверяемой сборки берётся из BASE_URL. По умолчанию — публичный
 * адрес GitHub Pages, локально можно запускать против http://127.0.0.1:5173:
 *
 *   BASE_URL=http://127.0.0.1:5173 npx playwright test
 *
 * Тесты только читают страницу: ничего не логинится и не меняется в облаке.
 */
const { defineConfig, devices } = require('@playwright/test');

const DEFAULT_BASE_URL = 'https://halumik.github.io/F1-paddock-app/';
/* Адрес всегда с завершающим слэшем: page.goto('./') относительно
   https://host/project/ остаётся внутри проекта, а не уходит в корень домена. */
const baseURL = (process.env.BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '') + '/';

module.exports = defineConfig({
  testDir: './tests',
  testMatch: /.*\.spec\.js$/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  timeout: 45 * 1000,
  expect: { timeout: 10 * 1000 },
  use: {
    baseURL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }
    }
  ]
});
