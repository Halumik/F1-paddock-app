/*
 * Тесты блока «Друзья в паддоке».
 *
 * Проверяем новую плашку поиска: поле #friendName и кнопка добавления
 * #friendAddBtn, добавление и удаление друга, раскладку плашек P1–P3
 * в одну колонку и главное правило: прогноз друга — это его собственный
 * прогноз, а не официальный подиум гонки.
 */
const { test, expect } = require('@playwright/test');

const NETWORK_NOISE = /Failed to load resource|net::|favicon|ERR_/i;

function watchConsole(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push('pageerror: ' + String(error)));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (NETWORK_NOISE.test(message.text())) return;
    errors.push('console: ' + message.text());
  });
  return errors;
}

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

/* Список пилотов официального подиума: null, если итоги скрыты. */
async function officialPodium(page) {
  const body = page.locator('#resultsBody');
  if (!(await body.isVisible())) return null;
  const names = await body.locator('.podium__row .podium__driver strong').allTextContents();
  return names.length ? names.map((name) => name.trim()) : null;
}

test.describe('F1 Paddock · друзья в паддоке', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await dismissOnboarding(page);
  });

  test('друг добавляется через плашку поиска и удаляется', async ({ page }) => {
    const errors = watchConsole(page);
    const before = await page.locator('.friend-card').count();

    await page.locator('#friendName').fill('@smoke_friend');
    await page.locator('#friendAddBtn').click();

    const card = page.locator('.friend-card', { hasText: '@smoke_friend' });
    await expect(card).toHaveCount(1);
    expect(await page.locator('.friend-card').count()).toBe(before + 1);

    /* Удаление: корзина в карточке друга. */
    await card.locator('[data-remove-friend]').click();
    await expect(page.locator('.friend-card', { hasText: '@smoke_friend' })).toHaveCount(0);

    expect(errors, 'в консоли не должно быть ошибок JS').toEqual([]);
  });

  test('некорректный ник показывает ошибку и не добавляет друга', async ({ page }) => {
    const before = await page.locator('.friend-card').count();

    await page.locator('#friendName').fill('@ab');
    await page.locator('#friendAddBtn').click();

    await expect(page.locator('#friendError')).toBeVisible();
    expect(await page.locator('.friend-card').count()).toBe(before);
  });

  test('плашки P1–P3 стоят в одну колонку и не повторяют подиум гонки', async ({ page }) => {
    const errors = watchConsole(page);

    /* Демо-друг из пустой базы: у него собственный прогноз либо пустое состояние. */
    const card = page.locator('.friend-card').first();
    await expect(card).toBeVisible();

    const chips = card.locator('.friend-chips');
    if (await chips.count()) {
      const direction = await chips.evaluate((node) => getComputedStyle(node).flexDirection);
      expect(direction, 'плашки P1–P3 должны стоять в одну колонку').toBe('column');

      const names = await chips.locator('.friend-chip__name').allTextContents();
      const podium = await officialPodium(page);
      if (podium && names.length === podium.length) {
        expect(names.map((name) => name.trim()), 'прогноз друга не должен совпадать с итогом гонки')
          .not.toEqual(podium);
      }
    } else {
      await expect(card).toContainText('Прогноз на этап ещё не сделан');
    }

    expect(errors, 'в консоли не должно быть ошибок JS').toEqual([]);
  });
});
