/*
 * Smoke-тест публичной сборки F1 Paddock.
 *
 * Адрес страницы берётся из BASE_URL (по умолчанию — GitHub Pages):
 *
 *   BASE_URL=http://127.0.0.1:5173 npx playwright test tests/smoke.spec.js
 *
 * Тест ничего не авторизует и не меняет данные в облаке: только читает
 * разметку, переключает тему и смотрит консоль.
 */
const { test, expect } = require('@playwright/test');

/* Ошибки загрузки внешних ресурсов (проба Jolpica API, иконки) — это сеть,
   а не ошибки JS: их игнорируем, остальное считаем падением. */
const NETWORK_NOISE = /Failed to load resource|net::|favicon|ERR_/i;

function watchConsole(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push('pageerror: ' + String(error)));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (NETWORK_NOISE.test(text)) return;
    errors.push('console: ' + text);
  });
  return errors;
}

/* Окно онбординга приложение открывает само примерно через 550 мс после
   загрузки. Перед кликами его нужно закрыть, иначе затемнение перехватит
   события. */
async function dismissOnboarding(page) {
  const modal = page.locator('#profileModal');
  await page.waitForTimeout(1200);
  if (!(await modal.isVisible())) return;
  const guest = page.locator('#welcomeGuestBtn');
  if (await guest.isVisible()) {
    await guest.click();
  } else {
    await page.locator('#closeProfileBtn').click();
  }
  await expect(modal).toBeHidden();
}

test.describe('F1 Paddock · публичная сборка', () => {
  test('страница открывается, основные блоки на месте, тема переключается', async ({ page }) => {
    const errors = watchConsole(page);

    /* './' вместо '/': абсолютный '/' отрезал бы подпуть проекта из baseURL
       (https://halumik.github.io/F1-paddock-app/) и ушёл бы в корень домена. */
    const response = await page.goto('./', { waitUntil: 'domcontentloaded' });
    expect(response, 'страница должна отвечать').not.toBeNull();
    expect(response.status(), 'страница должна отдавать успешный статус').toBeLessThan(400);

    await expect(page).toHaveTitle(/F1 Paddock/);
    await expect(page.locator('#gpTitle')).toBeVisible();

    await dismissOnboarding(page);

    /* Список этапов: в разметке он есть всегда, по кнопке — открывается. */
    await expect(page.locator('#racesList')).toHaveCount(1);
    await page.locator('#raceSelectBtn').click();
    await expect(page.locator('#racesList')).toBeVisible();
    await expect(page.locator('#racesList .race-option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#racesList')).toBeHidden();

    /* Основные блоки страницы. */
    await expect(page.locator('#paddockSection')).toBeVisible();
    await expect(page.locator('#paddockSection')).toContainText('Друзья в паддоке');
    await expect(page.locator('#predictorTitle')).toHaveText('Ваш подиум');
    await expect(page.locator('#sessionList')).toBeVisible();

    /* Тема: первое ручное переключение фиксирует явную light/dark. */
    const before = await page.locator('html').getAttribute('data-theme');
    await page.locator('#themeToggle').click();
    await expect
      .poll(async () => page.locator('html').getAttribute('data-theme'))
      .not.toBe(before);
    const after = await page.locator('html').getAttribute('data-theme');
    expect(['light', 'dark']).toContain(after);

    const prefs = await page.evaluate(() => {
      try {
        return window.localStorage.getItem('f1_prefs');
      } catch (error) {
        return null;
      }
    });
    expect(prefs, 'тема должна сохраниться в f1_prefs').toContain(after);

    expect(errors, 'в консоли не должно быть ошибок JS').toEqual([]);
  });

  test('в модалке входа есть поля пароля и кнопка «глазок»', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    await dismissOnboarding(page);

    await page.locator('#profileButton').click();
    await expect(page.locator('#profileModal')).toBeVisible();

    const welcomeEmail = page.locator('#welcomeEmailBtn');
    if (await welcomeEmail.isVisible()) await welcomeEmail.click();

    const password = page.locator('#emailPasswordInput');
    await expect(password).toBeVisible();
    await expect(password).toHaveAttribute('type', 'password');

    const toggle = page.locator('[data-pw-toggle="emailPasswordInput"]');
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(password).toHaveAttribute('type', 'text');
    await toggle.click();
    await expect(password).toHaveAttribute('type', 'password');

    /* Нативный индикатор пароля браузера спрятан: текст не заезжает под значок. */
    const padding = await password.evaluate((node) => getComputedStyle(node).paddingRight);
    expect(parseFloat(padding)).toBeGreaterThanOrEqual(42);

    expect(errors, 'в консоли не должно быть ошибок JS').toEqual([]);
  });
});
