/*
 * Smoke-тест публичной сборки F1 Paddock.
 *
 * Адрес страницы берётся из BASE_URL (по умолчанию — GitHub Pages):
 *
 *   BASE_URL=http://127.0.0.1:5173 npx playwright test tests/smoke.spec.js
 *
 * Тест ничего не авторизует и не меняет данные в облаке: только читает
 * разметку, переключает тему и смотрит консоль.
 *
 * Второй набор — аутентифицированный: он входит по e-mail и паролю тестового
 * аккаунта, переключает статус уикенда, отмечает сессию и проверяет, что
 * оба состояния пережили перезагрузку. Креды приходят только из переменных
 * окружения SMOKE_TEST_EMAIL / SMOKE_TEST_PASSWORD: в файле их нет, и в
 * сообщениях теста они не печатаются. Без этих переменных набор пропускается.
 */
const { test, expect } = require('@playwright/test');

/* Ошибки загрузки внешних ресурсов (проба Jolpica API, иконки) — это сеть,
   а не ошибки JS: их игнорируем, остальное считаем падением. */
const NETWORK_NOISE = /Failed to load resource|net::|favicon|ERR_/i;

/* Креды тестового аккаунта. Значения не хардкодятся и не выводятся в лог:
   подстановка идёт прямо в поля формы. */
const SMOKE_EMAIL = (process.env.SMOKE_TEST_EMAIL || '').trim();
const SMOKE_PASSWORD = process.env.SMOKE_TEST_PASSWORD || '';
const HAS_CREDENTIALS = Boolean(SMOKE_EMAIL && SMOKE_PASSWORD);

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

/* Только необработанные исключения страницы: сетевые сообщения облака
   (Supabase, Jolpica) в проверку не входят. */
function watchPageErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push('pageerror: ' + String(error)));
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

/* То же окно, но для вошедшего пользователя: закрываем крестиком, не выбирая
   «гостя», чтобы не сбрасывать профиль. */
async function closeModalIfOpen(page) {
  const modal = page.locator('#profileModal');
  await page.waitForTimeout(1200);
  if (!(await modal.isVisible())) return;
  const close = page.locator('#closeProfileBtn');
  if (await close.isVisible()) {
    await close.click();
  } else {
    const guest = page.locator('#welcomeGuestBtn');
    if (await guest.isVisible()) await guest.click();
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

test.describe('F1 Paddock · вход по e-mail и синхронизация', () => {
  test.skip(
    !HAS_CREDENTIALS,
    'не заданы SMOKE_TEST_EMAIL / SMOKE_TEST_PASSWORD — проверка входа пропущена'
  );

  test('вход, статус уикенда и отметка сессии переживают перезагрузку', async ({ page }) => {
    const pageErrors = watchPageErrors(page);

    await page.goto('./', { waitUntil: 'domcontentloaded' });
    await closeModalIfOpen(page);

    /* 1. Вход по e-mail и паролю тестового аккаунта. */
    await page.locator('#profileButton').click();
    await expect(page.locator('#profileModal')).toBeVisible();

    const welcomeEmail = page.locator('#welcomeEmailBtn');
    if (await welcomeEmail.isVisible()) await welcomeEmail.click();
    await expect(page.locator('#emailStep')).toBeVisible();

    await page.locator('#emailInput').fill(SMOKE_EMAIL);
    await page.locator('#emailPasswordInput').fill(SMOKE_PASSWORD);
    await page.locator('#emailSubmitBtn').click();

    /* У тестового аккаунта может не быть строки профиля — тогда открывается
       шаг профиля, его нужно заполнить, чтобы появилась синхронизация. */
    const profileStep = page.locator('#profileStep');
    await expect
      .poll(
        async () => {
          if (await page.locator('#profileModal').isHidden()) return 'signed-in';
          if (await profileStep.isVisible()) return 'profile';
          return 'pending';
        },
        { timeout: 30000 }
      )
      .not.toBe('pending');

    if (await profileStep.isVisible()) {
      const handleField = page.locator('#profileHandleField');
      if (await handleField.isVisible()) {
        await page
          .locator('#profileHandleInput')
          .fill('smoke_test_' + String(Date.now()).slice(-8));
      }
      await page.locator('#profileNameInput').fill('Smoke Test');
      await page.locator('#saveProfileBtn').click();
      await expect(page.locator('#profileModal')).toBeHidden({ timeout: 20000 });
    }

    await expect(page.locator('#profileButton')).toHaveAttribute('data-state', 'auth', {
      timeout: 20000
    });
    await expect(page.locator('#profileAccountChip')).toBeVisible();

    /* 2. Статус уикенда: «Смотрю сейчас» и «Посмотрел». */
    const initialSpoiler = await page.locator('html').getAttribute('data-spoiler');
    const liveButton = page.locator('#statusControl .segmented__btn[data-mode="live"]');
    const watchedButton = page.locator('#statusControl .segmented__btn[data-mode="watched"]');

    await liveButton.click();
    await expect(page.locator('html')).toHaveAttribute('data-spoiler', 'live');
    await expect(liveButton).toHaveAttribute('aria-checked', 'true');

    await watchedButton.click();
    await expect(page.locator('html')).toHaveAttribute('data-spoiler', 'watched');
    await expect(watchedButton).toHaveAttribute('aria-checked', 'true');

    await liveButton.click();
    await expect(page.locator('html')).toHaveAttribute('data-spoiler', 'live');

    /* 3. Сессия этапа отмечена как просмотренная. */
    const raceBox = page.locator('#sessionList input[data-session-toggle="race"]');
    const sessionBox = (await raceBox.count())
      ? raceBox
      : page.locator('#sessionList input[data-session-toggle]').first();
    await expect(sessionBox).toHaveCount(1);
    if (!(await sessionBox.isChecked())) {
      /* Нативный чекбокс стилизован: поверх него лежит <span class="session__toggle-text">,
         и Playwright считает его перехватчиком клика. force: true отправляет
         событие самому инпуту, не задевая декоративный слой. */
      await sessionBox.check({ force: true });
    }
    await expect(sessionBox).toBeChecked();

    /* 4. Перезагрузка: статус и отметка сессии обязаны восстановиться. */
    await page.reload({ waitUntil: 'domcontentloaded' });
    await closeModalIfOpen(page);

    await expect(page.locator('#profileButton')).toHaveAttribute('data-state', 'auth', {
      timeout: 20000
    });
    await expect
      .poll(async () => page.locator('html').getAttribute('data-spoiler'), { timeout: 15000 })
      .toBe('live');
    await expect(sessionBox).toBeChecked({ timeout: 15000 });

    /* Возвращаем исходный статус тестового аккаунта, чтобы прогон был
       повторяемым. */
    if (initialSpoiler && initialSpoiler !== 'live') {
      const restore = page.locator('#statusControl .segmented__btn[data-mode="' + initialSpoiler + '"]');
      if (await restore.count()) await restore.click();
    }

    expect(pageErrors, 'необработанных исключений страницы быть не должно').toEqual([]);
  });
});
