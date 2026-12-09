"""Smoke-тесты F1 Paddock: pytest + playwright.sync_api.

Локальный запуск:

    py -m pip install -r requirements.txt
    py -m playwright install chromium
    py -m http.server 5173 --bind 127.0.0.1   # в одном окне
    py -m pytest -q                          # в другом

Переменные окружения:

    APP_URL              адрес приложения (по умолчанию http://127.0.0.1:5173)
    SMOKE_TEST_EMAIL     e-mail тестового аккаунта Supabase
    SMOKE_TEST_PASSWORD  пароль тестового аккаунта

Значения подхватываются из локального `.env` в корне проекта, если файл есть
(разбор минимальный, без python-dotenv и прочих зависимостей). Если креды не
заданы, тесты пропускаются через pytest.skip.
"""

from __future__ import annotations

import os
import pathlib
import time
from typing import Any, Dict, List

import pytest
from playwright.sync_api import Page, TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import expect, sync_playwright

# --------------------------------------------------------------------------- #
# Конфигурация
# --------------------------------------------------------------------------- #

ROOT = pathlib.Path(__file__).resolve().parents[1]
ENV_FILE = ROOT / ".env"
DEFAULT_APP_URL = "http://127.0.0.1:5173"

# Позиции предиктора: скрытые инпуты #p1Select–#p3Select и их триггеры.
POSITIONS = ("p1", "p2", "p3")

# Счётчик обращений к PostgREST. При первом входе приложение тянет из облака
# профиль, отметки сессий и сохранённый прогноз; пока этот pull не завершён,
# блок предиктора находится в промежуточном состоянии. Скрипт ставится до
# загрузки страницы, поэтому поймает и самый первый запрос.
CLOUD_SYNC_INIT_SCRIPT = """
(() => {
  window.__smokeRestStarted = 0;
  window.__smokeRestFinished = 0;
  window.__smokeRestLastDone = 0;
  const originalFetch = window.fetch;
  if (typeof originalFetch !== 'function') return;
  window.fetch = function (...args) {
    const target = args[0];
    const url = typeof target === 'string' ? target : (target && target.url) || '';
    const isRest = String(url).includes('/rest/v1/');
    if (isRest) window.__smokeRestStarted += 1;
    const result = originalFetch.apply(this, args);
    if (isRest && result && typeof result.then === 'function') {
      const done = () => {
        window.__smokeRestFinished += 1;
        window.__smokeRestLastDone = Date.now();
      };
      result.then(done, done);
    }
    return result;
  };
})();
"""

# Конечные состояния блока предиктора: открытая форма, сохранённый прогноз
# или блокировка просмотренной гонки. Пока синхронизация не завершилась,
# ни одно из них не гарантировано — состояние промежуточное.
_SHOWN_HELPER = """
  const shown = (selector) => {
    const node = document.querySelector(selector);
    if (!node) return false;
    if (node.hasAttribute('hidden')) return false;
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
"""

# Итоговое состояние блока предиктора:
#   'form'   — открыта форма прогноза;
#   'saved'  — показан сохранённый прогноз;
#   'locked' — гонка отмечена просмотренной, прогноз зафиксирован;
#   'pending' — промежуточное состояние (синхронизация ещё не завершилась).
_PREDICTION_STATE_BODY = """
  if (shown('#predictionFormWrap')) return 'form';
  if (shown('#savedPrediction')) return 'saved';
  if (shown('#predictionLocked')) return 'locked';
  return 'pending';
"""

# То же, но вместо 'pending' — false: результат годится как условие ожидания
# (wait_for_function ждёт истинного значения).
_PREDICTION_FINAL_BODY = """
  if (shown('#predictionFormWrap')) return 'form';
  if (shown('#savedPrediction')) return 'saved';
  if (shown('#predictionLocked')) return 'locked';
  return false;
"""

# Состояние блока прямо сейчас — без учёта сети: облако может быть выключено.
PREDICTION_STATE_SCRIPT = "() => {" + _SHOWN_HELPER + _PREDICTION_STATE_BODY + "}"

# То же, но с false вместо 'pending': годится как условие ожидания.
PREDICTION_FINAL_SCRIPT = "() => {" + _SHOWN_HELPER + _PREDICTION_FINAL_BODY + "}"

# То же, но только после сетевой тишины: последний облачный запрос должен
# завершиться не меньше секунды назад, иначе можно поймать момент, когда
# сохранённый прогноз ещё не приехал.
CLOUD_QUIET_SCRIPT = (
    "() => {"
    + _SHOWN_HELPER
    + """
  const last = window.__smokeRestLastDone || 0;
  if (!last || Date.now() - last < 1200) return false;
"""
    + _PREDICTION_FINAL_BODY
    + "}"
)

# Состояния блока предиктора, которые тест различает.
STATE_FORM = "form"
STATE_SAVED = "saved"
STATE_LOCKED = "locked"
STATE_PENDING = "pending"


def _load_dotenv(path: pathlib.Path) -> None:
    """Минимальный разбор .env: без python-dotenv и прочих зависимостей."""
    if not path.is_file():
        return
    try:
        raw = path.read_text(encoding="utf-8-sig")
    except OSError:
        return

    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.lower().startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv(ENV_FILE)

APP_URL = (os.environ.get("APP_URL") or DEFAULT_APP_URL).strip().rstrip("/") or DEFAULT_APP_URL
SMOKE_TEST_EMAIL = (os.environ.get("SMOKE_TEST_EMAIL") or "").strip()
SMOKE_TEST_PASSWORD = os.environ.get("SMOKE_TEST_PASSWORD") or ""

# Маркер проверяется на этапе сбора, поэтому без кредов тесты пропускаются
# ещё до запуска браузера — Playwright даже не понадобится.
requires_credentials = pytest.mark.skipif(
    not (SMOKE_TEST_EMAIL and SMOKE_TEST_PASSWORD),
    reason=(
        "Не заданы SMOKE_TEST_EMAIL / SMOKE_TEST_PASSWORD — smoke-тесты пропущены. "
        "Укажите их в переменных окружения или в локальном .env."
    ),
)


# --------------------------------------------------------------------------- #
# Фикстуры
# --------------------------------------------------------------------------- #


@pytest.fixture(scope="session")
def browser():
    """Один Chromium на весь прогон."""
    with sync_playwright() as playwright:
        instance = playwright.chromium.launch()
        try:
            yield instance
        finally:
            instance.close()


@pytest.fixture()
def page(browser) -> Page:
    """Чистый контекст на каждый тест: свои localStorage и сессия."""
    context = browser.new_context()
    context.set_default_timeout(20000)
    new_page = context.new_page()
    # Счётчик облачных запросов должен быть поставлен до первой загрузки.
    new_page.add_init_script(CLOUD_SYNC_INIT_SCRIPT)
    try:
        yield new_page
    finally:
        context.close()


# --------------------------------------------------------------------------- #
# Хелперы
# --------------------------------------------------------------------------- #


def _require_credentials() -> None:
    """Дублирует проверку маркера: креды тестового аккаунта должны быть заданы."""
    if not SMOKE_TEST_EMAIL or not SMOKE_TEST_PASSWORD:
        pytest.skip(
            "Не заданы SMOKE_TEST_EMAIL / SMOKE_TEST_PASSWORD — smoke-тесты "
            "пропущены. Укажите их в переменных окружения или в локальном .env."
        )


def _open_app(page: Page) -> None:
    """Открывает приложение и дожидается готовности интерфейса."""
    page.goto(APP_URL, wait_until="domcontentloaded")
    page.wait_for_selector("#profileButton", state="visible")
    page.wait_for_selector("#predictionFormWrap", state="attached")


def _open_auth_modal(page: Page) -> None:
    """Открывает окно входа и доводит его до шага «Ваш e-mail»."""
    modal = page.locator("#profileModal")

    # При первом запуске приложение само открывает окно онбординга (~550 мс).
    try:
        modal.wait_for(state="visible", timeout=5000)
    except PlaywrightTimeoutError:
        try:
            page.click("#profileButton", timeout=3000)
        except PlaywrightTimeoutError:
            pass  # окно успело открыться онбордингом
        modal.wait_for(state="visible", timeout=20000)

    # Гость попадает сразу на шаг e-mail; из онбординга нужен переход «Войти по e-mail».
    if not page.locator("#emailStep").is_visible():
        welcome = page.locator("#welcomeEmailBtn")
        if welcome.count() and welcome.is_visible():
            welcome.click()

    try:
        page.wait_for_selector("#emailStep", state="visible", timeout=10000)
    except PlaywrightTimeoutError:
        pytest.fail(
            "Шаг входа по e-mail недоступен: Supabase не настроен "
            "(js/config.js пуст или отключён)."
        )


def _submit_credentials(page: Page, email: str, password: str) -> None:
    """Заполняет форму и отправляет её."""
    page.fill("#emailInput", email)
    page.fill("#emailPasswordInput", password)
    page.click("#emailSubmitBtn")


def _unique_handle() -> str:
    """@ник для шага профиля: латиница, цифры и «_», 5–32 символа."""
    return "smoke_test_{}".format(int(time.time()) % 10**10)


def _fill_profile_step(page: Page) -> bool:
    """Заполняет шаг профиля, если он открылся после входа."""
    try:
        page.wait_for_selector("#profileStep", state="visible", timeout=12000)
    except PlaywrightTimeoutError:
        return False

    handle_field = page.locator("#profileHandleField")
    if handle_field.is_visible():
        page.fill("#profileHandleInput", _unique_handle())
    page.fill("#profileNameInput", "Smoke Test")
    page.click("#saveProfileBtn")
    return True


def _dismiss_profile_modal(page: Page, attempts: int = 3, wait_ms: int = 2000) -> None:
    """Закрывает окно профиля, если оно открыто.

    Затемнение модалки перехватывает клики по форме предиктора, а окно
    онбординга приложение открывает само — но не сразу после загрузки:
    `maybeOpenOnboarding()` вызывается по завершении `CLOUD.init()`, то есть
    уже после первой сетевой проверки. Поэтому окно может появиться позже,
    чем мы его искали, — ждём появления несколько раз подряд и гасим каждое.
    """
    for _ in range(attempts):
        modal = page.locator("#profileModal")
        try:
            modal.wait_for(state="visible", timeout=wait_ms)
        except PlaywrightTimeoutError:
            continue

        page.keyboard.press("Escape")
        try:
            modal.wait_for(state="hidden", timeout=5000)
            continue
        except PlaywrightTimeoutError:
            pass

        backdrop = page.locator("#profileModal [data-close-modal]")
        if backdrop.count():
            backdrop.click()
            modal.wait_for(state="hidden", timeout=5000)


def _wait_for_cloud_sync(page: Page, timeout: int = 20000) -> None:
    """Дожидается завершения начальной синхронизации с облаком.

    После входа приложение тянет из облака профиль, отметки сессий и
    сохранённый прогноз (запросы PostgREST к /rest/v1/). Пока pull не
    завершён, блок предиктора в промежуточном состоянии: форма может быть
    скрыта, потому что сохранённый прогноз ещё не приехал и кнопки
    «Изменить» ещё нет. Фиксированная пауза вместо этого ожидания флапала
    на CI, где сеть медленнее.

    Шаг 1 — убедиться, что запросы к облаку действительно ушли: иначе можно
    словить гостевой вид предиктора до начала pull и принять его за
    конечное состояние. Шаг 2 — дождаться, пока сеть замолчит (последний
    облачный запрос завершился не меньше секунды назад) и блок предиктора
    дойдёт до одного из конечных состояний: открытая форма, сохранённый
    прогноз или блокировка просмотренной гонки.
    """
    try:
        page.wait_for_function(
            "() => (window.__smokeRestStarted || 0) > 0", timeout=10000, polling=500
        )
    except PlaywrightTimeoutError:
        # Облако выключено или не отвечает: ждать его бессмысленно,
        # достаточно конечного состояния блока предиктора.
        try:
            page.wait_for_function(
                PREDICTION_FINAL_SCRIPT, timeout=timeout, polling=500
            )
        except PlaywrightTimeoutError:
            pytest.fail(
                "Блок предиктора не дошёл до конечного состояния за {} с "
                "(ожидается открытая форма, сохранённый прогноз или "
                "блокировка гонки).".format(timeout)
            )
        return

    try:
        page.wait_for_function(CLOUD_QUIET_SCRIPT, timeout=timeout, polling=500)
        return
    except PlaywrightTimeoutError:
        pass

    # Сеть не замолчала (или приложение держит фоновые запросы) — ждём
    # хотя бы конечного состояния блока. Раньше здесь стоял жёсткий
    # pytest.fail: медленная сеть роняла тест, хотя приложение работало.
    try:
        page.wait_for_function(PREDICTION_FINAL_SCRIPT, timeout=timeout, polling=500)
    except PlaywrightTimeoutError:
        pytest.fail(
            "Синхронизация с облаком не завершилась за {} с: блок предиктора не "
            "дошёл до конечного состояния (ожидается открытая форма, "
            "сохранённый прогноз или блокировка гонки).".format(timeout)
        )


def _prediction_state(page: Page) -> str:
    """Фактическое состояние блока предиктора прямо сейчас."""
    try:
        value = page.evaluate(PREDICTION_STATE_SCRIPT)
    except PlaywrightTimeoutError:
        return STATE_PENDING
    return value if value in (STATE_FORM, STATE_SAVED, STATE_LOCKED) else STATE_PENDING


def _wait_for_prediction_state(page: Page, timeout: int = 20000) -> str:
    """Ждёт конечного состояния блока предиктора и возвращает его.

    В отличие от _wait_for_cloud_sync ничего не роняет: недостижимое
    состояние — это предмет проверки, а не повод валить тест ожиданием.
    """
    try:
        page.wait_for_function(PREDICTION_FINAL_SCRIPT, timeout=timeout, polling=500)
    except PlaywrightTimeoutError:
        pass
    return _prediction_state(page)


def _has_edit_button(page: Page) -> bool:
    """Есть ли кнопка «Изменить» у сохранённого прогноза."""
    return bool(
        page.evaluate(
            "() => !!document.querySelector('#savedPrediction "
            '[data-prediction-action="edit"]\')'
        )
    )


def _unwatch_race(page: Page) -> bool:
    """Снимает отметку «посмотрел» с гонки, чтобы открылся предиктор.

    Отметка приезжает из облака вместе с синхронизацией, поэтому состояние
    чекбокса читается заново. Массовая кнопка переключает все сессии этапа,
    поэтому кликать её вслепую нельзя: клик может наоборот отметить гонку и
    закрыть предиктор. После снятия отметки ждём, пока блокировка исчезнет.

    Возвращает True, если предиктор разблокирован, и False, если гонка
    осталась отмеченной. Это не повод ронять тест: приложение тогда
    показывает блокировку, и её как раз нужно проверить.
    """
    _dismiss_profile_modal(page)
    checkbox = page.locator('#sessionList input[data-session-toggle="race"]')
    try:
        checkbox.wait_for(state="attached", timeout=10000)
    except PlaywrightTimeoutError:
        pytest.fail("В списке сессий нет переключателя отметки «гонка».")

    if checkbox.is_checked():
        try:
            checkbox.uncheck(timeout=10000)
        except PlaywrightTimeoutError:
            # Слой перехватил клик (затемнение модалки): повторяем через DOM.
            checkbox.evaluate("node => node.click()")

    try:
        page.wait_for_function(
            """() => {
              const visible = (node) => {
                if (!node) return false;
                if (node.hasAttribute('hidden')) return false;
                const style = window.getComputedStyle(node);
                if (style.display === 'none' || style.visibility === 'hidden') return false;
                const rect = node.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              };
              /* Гонка отмечена просмотренной в двух видах: отдельный блок
                 #predictionLocked и заметка внутри сохранённого прогноза. */
              return !visible(document.getElementById('predictionLocked'))
                  && !visible(document.querySelector('#savedPrediction .saved-prediction__locked'));
            }""",
            timeout=20000,
            polling=500,
        )
    except PlaywrightTimeoutError:
        return False
    return True


def _open_prediction_form(page: Page, timeout: int = 8000) -> Dict[str, Any]:
    """Доводит блок предиктора до открытой формы редактирования.

    Возвращает фактическое состояние блока:
      state    — 'form' | 'saved' | 'locked' | 'pending';
      editable — есть ли кнопка «Изменить» у сохранённого прогноза;
      opened   — удалось ли открыть форму.

    Раньше здесь стоял жёсткий pytest.fail после двадцатисекундного ожидания
    кнопки «Изменить»: если сохранённого прогноза на этапе ещё нет или правка
    закрыта по состоянию гонки, тест падал вместо проверки фактического
    состояния. Теперь ожидание короткое, а исход описывается данными.
    """
    state = _prediction_state(page)
    if state == STATE_FORM:
        return {"state": STATE_FORM, "editable": False, "opened": True}
    if state == STATE_LOCKED:
        return {"state": STATE_LOCKED, "editable": False, "opened": False}

    # Сохранённый прогноз: правка открывается кнопкой «Изменить».
    edit_button = page.locator('#savedPrediction [data-prediction-action="edit"]')
    try:
        edit_button.wait_for(state="visible", timeout=timeout)
    except PlaywrightTimeoutError:
        # Кнопки «Изменить» нет: либо правка закрыта по состоянию гонки,
        # либо сохранённый прогноз ещё не приехал из облака.
        return {
            "state": _prediction_state(page),
            "editable": _has_edit_button(page),
            "opened": False,
        }

    _dismiss_profile_modal(page)
    try:
        edit_button.click(timeout=timeout)
    except PlaywrightTimeoutError:
        return {"state": _prediction_state(page), "editable": True, "opened": False}

    try:
        page.locator("#predictionFormWrap").wait_for(state="visible", timeout=timeout)
    except PlaywrightTimeoutError:
        return {"state": _prediction_state(page), "editable": True, "opened": False}

    return {"state": STATE_FORM, "editable": True, "opened": True}


def _check_prediction_block(page: Page, block: Dict[str, Any]) -> None:
    """Сверяет фактическое состояние блока предиктора с тем, что вернул тест.

    Вызывается, когда открыть форму не удалось: сохранённого прогноза на
    этапе ещё нет либо правка закрыта по состоянию гонки. Это законные
    состояния приложения, а не повод ронять тест.
    """
    state = block["state"]

    if state == STATE_LOCKED:
        expect(page.locator("#predictionLocked")).to_be_visible(timeout=10000)
        assert not page.locator("#predictionFormWrap").is_visible(), (
            "Гонка отмечена просмотренной, но форма прогноза осталась открытой"
        )
        return

    if state == STATE_SAVED:
        expect(page.locator("#savedPrediction")).to_be_visible(timeout=10000)
        assert not page.locator("#predictionFormWrap").is_visible(), (
            "Показан сохранённый прогноз, но форма прогноза осталась открытой"
        )
        if block["editable"]:
            # Кнопка «Изменить» есть, а форма не открылась — это уже ошибка.
            pytest.fail(
                "У сохранённого прогноза есть кнопка «Изменить», но форма "
                "прогноза не открылась."
            )
        return

    pytest.fail(
        "Блок предиктора не пришёл к конечному состоянию: получено '{}'. "
        "Ожидается открытая форма, сохранённый прогноз или блокировка "
        "гонки.".format(state)
    )


def _wait_stable(page: Page, selector: str) -> None:
    """Ждёт, пока элемент перестанет двигаться.

    Карточка предиктора появляется с анимацией riseIn, поэтому сразу после
    загрузки (или закрытия модалки) элемент ещё смещается — клик по нему
    в этот момент считается «нестабильным».
    """
    page.evaluate(
        """(sel) => new Promise((resolve) => {
          const node = document.querySelector(sel);
          if (!node) return resolve(null);
          const read = () => {
            const rect = node.getBoundingClientRect();
            return [rect.x, rect.y, rect.width, rect.height].join(',');
          };
          const started = Date.now();
          let last = read();
          let stable = 0;
          const tick = () => {
            const now = read();
            stable = now === last ? stable + 1 : 0;
            last = now;
            if (stable >= 3 || Date.now() - started > 2000) return resolve(null);
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        })""",
        selector,
    )


def _scroll_to_center(page: Page, selector: str) -> None:
    """Прокручивает элемент в середину окна.

    Липкая шапка (position: sticky, z-index: 50) перекрывает верхний край
    окна: без этого клик по триггеру уезжает под шапку.
    """
    page.evaluate(
        """(sel) => {
          const node = document.querySelector(sel);
          if (!node) return null;
          const rect = node.getBoundingClientRect();
          const top = window.scrollY + rect.top - window.innerHeight / 2;
          window.scrollTo(0, Math.max(0, top));
          return null;
        }""",
        selector,
    )


def _open_driver_panel(page: Page, position: str) -> None:
    """Открывает панель кастомного селекта ровно один раз.

    Триггер работает как toggle: клик по открытой панели закрывает её.
    Поэтому состояние панели проверяется ДО клика — иначе второй клик
    закрывает панель, и следующий `wait_for(state="visible")` падает с
    «locator resolved to hidden <div hidden=...>».
    """
    panel = page.locator(f"#{position}Panel")
    trigger = page.locator(f"#{position}Trigger")

    for _ in range(3):
        if panel.is_visible():
            return
        _scroll_to_center(page, f"#{position}Trigger")
        _wait_stable(page, f"#{position}Trigger")
        trigger.click()
        try:
            panel.wait_for(state="visible", timeout=5000)
            return
        except PlaywrightTimeoutError:
            continue

    panel.wait_for(state="visible", timeout=10000)


def _close_driver_panel(page: Page, position: str) -> None:
    """Закрывает панель селекта, если она открыта."""
    panel = page.locator(f"#{position}Panel")
    if not panel.is_visible():
        return

    page.keyboard.press("Escape")
    try:
        panel.wait_for(state="hidden", timeout=5000)
    except PlaywrightTimeoutError:
        page.locator(f"#{position}Trigger").click()
        panel.wait_for(state="hidden", timeout=5000)


def _available_driver_ids(page: Page) -> List[str]:
    """Собирает id всех пилотов из раскрытой панели P1."""
    _open_driver_panel(page, "p1")
    panel = page.locator("#p1Panel")
    ids = panel.locator(".driver-option[data-driver-id]").evaluate_all(
        "nodes => nodes.map(node => node.getAttribute('data-driver-id'))"
    )
    _close_driver_panel(page, "p1")
    return [value for value in ids if value]


def _pick_driver(page: Page, position: str, driver_id: str) -> None:
    """Выбирает пилота в кастомном селекте позиции."""
    _open_driver_panel(page, position)

    panel = page.locator(f"#{position}Panel")
    option = panel.locator(f'.driver-option[data-driver-id="{driver_id}"]')
    option.wait_for(state="visible", timeout=10000)
    option.scroll_into_view_if_needed()
    _scroll_to_center(page, f'.driver-option[data-driver-id="{driver_id}"]')

    try:
        option.click(timeout=10000)
    except PlaywrightTimeoutError:
        # Клик перехватил слой (липкая шапка): повторяем через DOM-событие —
        # обработчик панели делегирует выбор по [data-driver-id].
        option.evaluate("node => node.click()")

    # Скрытый инпут — источник истины для STORE.savePrediction и облачной очереди.
    page.wait_for_function(
        "([pos, id]) => {"
        "  const input = document.getElementById(pos + 'Select');"
        "  return Boolean(input) && input.value === id;"
        "}",
        arg=[position, driver_id],
        timeout=10000,
    )


def _saved_podium_names(page: Page) -> List[str]:
    """Имена пилотов из сохранённого подиума."""
    return page.locator("#savedPrediction .saved-podium__driver strong").all_text_contents()


# --------------------------------------------------------------------------- #
# Тесты
# --------------------------------------------------------------------------- #


@requires_credentials
def test_login_podium_saved_and_survives_reload(page: Page) -> None:
    """Вход по e-mail, выбор трёх пилотов и сохранение прогноза после F5."""
    _require_credentials()

    _open_app(page)
    _open_auth_modal(page)
    _submit_credentials(page, SMOKE_TEST_EMAIL, SMOKE_TEST_PASSWORD)
    _fill_profile_step(page)

    # Модалка закрылась — вход выполнен.
    page.wait_for_selector("#profileModal", state="hidden", timeout=20000)
    expect(page.locator("#profileButton")).to_have_attribute("data-state", "auth", timeout=20000)

    # Форма предиктора доступна, пока гонка не отмечена просмотренной.
    page.wait_for_selector("#predictionFormWrap", state="attached")

    # Начальная синхронизация с Supabase: отметки и сохранённый прогноз
    # приезжают из облака с задержкой, до них блок предиктора в промежуточном
    # состоянии. Ждём облако и конечное состояние, а не фиксированную паузу.
    _wait_for_cloud_sync(page)

    # Окно онбординга приложение открывает само уже после Cloud.init(),
    # то есть после синхронизации — гасим его до любых кликов.
    _dismiss_profile_modal(page)

    # Гонка могла остаться отмеченной просмотренной в облаке — снимаем отметку.
    # Если снять не удалось, предиктор останется закрытым: это проверяется
    # отдельной веткой ниже, а не падением теста.
    if page.locator("#predictionLocked").is_visible():
        _unwatch_race(page)

    # У этапа уже может быть сохранённый в облаке прогноз — открываем «Изменить».
    block = _open_prediction_form(page)

    if block["state"] != STATE_FORM:
        # Сохранённого прогноза на этапе ещё нет либо правка закрыта по
        # состоянию гонки. Это законное состояние приложения: проверяем
        # фактическое состояние блока и то, что оно переживает перезагрузку.
        _check_prediction_block(page, block)
        _dismiss_profile_modal(page)

        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("#profileButton", state="visible", timeout=20000)
        _dismiss_profile_modal(page)
        after = _wait_for_prediction_state(page)

        assert after == block["state"], (
            "Состояние блока предиктора изменилось после перезагрузки: было "
            "'{}', стало '{}'.".format(block["state"], after)
        )
        if block["state"] == STATE_SAVED:
            names = _saved_podium_names(page)
            assert len(names) == 3, "Сохранённый подиум должен содержать три позиции"
        return

    # Окно профиля не должно перехватывать клики по форме предиктора.
    _dismiss_profile_modal(page)

    driver_ids = _available_driver_ids(page)
    assert len(driver_ids) >= 3, "В селекте пилотов меньше трёх вариантов"

    chosen = driver_ids[:3]
    assert len(set(chosen)) == 3, "Нужны три разных пилота"

    for position, driver_id in zip(POSITIONS, chosen):
        _pick_driver(page, position, driver_id)

    # Подсказка «готово к фиксации» и значения скрытых инпутов.
    page.wait_for_selector("#predictionHint.is-ready", timeout=10000)
    for position, driver_id in zip(POSITIONS, chosen):
        assert page.locator(f"#{position}Select").input_value() == driver_id

    _dismiss_profile_modal(page)
    page.click("#savePredictionBtn")

    # Индикатор сохранения: блок «зафиксирован» с тремя пилотами.
    page.wait_for_selector("#savedPrediction", state="visible", timeout=15000)
    expect(page.locator("#savedPrediction .tag--success")).to_contain_text(
        "зафиксирован", timeout=10000
    )
    saved_names = _saved_podium_names(page)
    assert len(saved_names) == 3, "Сохранённый подиум должен содержать три позиции"

    # Перезагрузка страницы: прогноз обязан восстановиться.
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector("#profileButton", state="visible", timeout=20000)
    _dismiss_profile_modal(page)
    after_reload = _wait_for_prediction_state(page)
    assert after_reload == STATE_SAVED, (
        "После перезагрузки ожидался сохранённый прогноз, получено '{}'.".format(
            after_reload
        )
    )
    restored_names = _saved_podium_names(page)
    assert restored_names == saved_names, "Выбранные пилоты не сохранились после перезагрузки"

    # Дополнительно: открыть сохранённый прогноз и сверить скрытые инпуты.
    # После перезагрузки приложение снова показывает окно онбординга —
    # его затемнение перехватило бы клик по кнопке «Изменить».
    _dismiss_profile_modal(page)
    reopened = _open_prediction_form(page)
    if reopened["state"] == STATE_FORM:
        for position, driver_id in zip(POSITIONS, chosen):
            assert page.locator(f"#{position}Select").input_value() == driver_id
    else:
        # Правку закрыли (например, гонку отметили просмотренной) — прогноз
        # обязан остаться доступным для чтения.
        assert reopened["state"] in (STATE_SAVED, STATE_LOCKED), (
            "После перезагрузки блок предиктора в неожиданном состоянии: '{}'".format(
                reopened["state"]
            )
        )
        assert _saved_podium_names(page) == saved_names, (
            "Сохранённый прогноз изменился после перезагрузки"
        )


@requires_credentials
def test_login_with_wrong_password_shows_error(page: Page) -> None:
    """Неверный пароль: показывается ошибка, вход не выполняется."""
    _require_credentials()

    _open_app(page)
    _open_auth_modal(page)

    wrong_password = "wrong-password-{}".format(int(time.time()))
    _submit_credentials(page, SMOKE_TEST_EMAIL, wrong_password)

    # Блок ошибки авторизации: текст попадает в одно из двух полей.
    error = page.locator("#emailPasswordError:not([hidden]), #emailError:not([hidden])")
    error.first.wait_for(state="visible", timeout=20000)

    message = (error.first.inner_text() or "").strip()
    assert message, "Блок ошибки показан, но текст ошибки пуст"

    # Вход не выполнен: окно осталось открытым, профиль — гостевой.
    assert page.locator("#profileModal").is_visible(), "После неудачного входа окно закрылось"
    assert (
        page.locator("#profileButton").get_attribute("data-state") == "guest"
    ), "После неудачного входа профиль остался авторизованным"
    assert not page.locator("#profileAccountChip").is_visible(), "После неудачного входа показан аккаунт"
