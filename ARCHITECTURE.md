# Архитектура F1 Paddock (v1.5)

**Документ описывает фактическую реализацию, а не план.**  
Составлен по коду `index.html`, `js/data.js`, `js/tracks.js`, `js/storage.js`, `js/config.js`, `js/cloud.js`, `js/app.js`. Номера строк указаны на момент написания и могут смещаться при правках.  
**Актуализировано:** 9 декабря 2026 — накопительный зачёт за сезон в блоке «Друзья в паддоке» (`app.js`, `renderStandings` / `padSeasonPoints` / `padScoredRoundIds`), облачный сбор прогнозов друзей по всем завершённым раундам (`PAD.season`) и хелперы склонения числительных `pluralRu()` / `pointsWord()`: бейдж очков и зачёт печатают «1 очко», «2 очка», «5 очков» вместо «2 очков в паддоке».

---

## 1. Что это за приложение

Клиентский SPA без сборщика и без npm-зависимостей. SDK Supabase лежит локально (`js/vendor/supabase-js.js`), поэтому приложение по-прежнему открывается как статический сайт (`index.html` + файлы). Вся логика выполняется в браузере; пользовательские данные лежат в `localStorage`, а при настроенном Supabase — синхронизируются с облаком.

Сетевые запросы: необязательная проба Jolpica API и облачный слой Supabase (Auth + PostgREST). Если `js/config.js` пуст, `enabled: false` или SDK недоступен, `js/cloud.js` полностью выключается и приложение работает локально.

Данные делятся на три класса:

| Класс | Где живёт | Кто меняет |
|---|---|---|
| Справочный снимок сезона: этапы, сессии, пилоты, команды, результаты, схемы трасс | JS-файлы `js/data.js`, `js/tracks.js` | Разработчик правкой кода |
| Состояние пользователя: профиль, статус, отметки, друзья, прогнозы, настройки, выбранный этап | `localStorage`, ключи `f1_*`; для авторизованного пользователя — ещё и Supabase | Пользователь через интерфейс |
| Служебное состояние облака | `f1_outbox` (очередь), `f1_auth` (сессия Supabase SDK) | `js/cloud.js` и Supabase SDK |

---

## 2. Части приложения

### 2.1. Файлы

| Файл | Содержимое | Ключевые точки |
|---|---|---|
| `index.html` | Разметка экрана, SVG-спрайт иконок, статические дефолты (Сан-Паулу), два inline-скрипта, подключение JS | тема до отрисовки с учётом системы — в `<head>`; гидратация профиля и состояния входа до отрисовки — после шапки; баннер `#storageWarning`; переключатель статуса; форма прогноза с кастомными `driver-select`; модалка профиля с шагами `welcome/email/confirm/code/profile`, вкладками «Вход / Регистрация» и формой пароля; подключение скриптов |
| `css/styles.css` | Оформление, тёмная и светлая темы, адаптив, стили компонентов | токены тем; фильтр схем трасс в светлой теме; `.btn--accent` — сплошной акцент; `.auth-stepper`, `.auth-code-input`, `.auth-account__email` |
| `js/data.js` | `window.F1_DATA`: 23 этапа, 22 пилота, 11 команд, результаты, дефолтные друзья и отметки; `window.F1_API_URL`, `window.F1_API_RESULTS_URL`, `window.F1_API_ROUND_RESULTS_BASE`, `window.F1_API_TIMEOUT_MS` | `RACES`; `F1_DATA`; `defaultSessionStates`; `defaultFriends`; API-константы |
| `js/tracks.js` | `window.F1_TRACKS`: по `race.slug` — картинка, названия поворотов, примечание | 15–259 |
| `js/storage.js` | Слой хранения: ключи, чтение/запись, нормализация, миграции, memory-fallback, outbox, `window.F1Store` | `KEYS`; `DATA_KEYS`; `AUTH_KEY`; alias старого id; проба хранилища; IO; валидаторы и нормализаторы; сидинг; `init`; публичный API, включая `saveEmailAuth`, `logoutProfile`, `isSignedIn`, `applyCloudSnapshot`, `markDirty`, `clearOutbox` |
| `js/config.js` | `window.F1_SUPABASE = { url, anonKey, enabled }`; пример — `js/config.example.js` | не коммитить секреты; `anonKey` публичный, доступ ограничивает RLS |
| `js/vendor/supabase-js.js` | Локальная сборка Supabase JS | без CDN и внешних шрифтов |
| `js/cloud.js` | Облачный слой: Supabase Auth (пароль, OTP/magic link, подтверждение почты, смена пароля), профиль, pull/push, outbox, фоновый flush, `window.F1Cloud` | `isEnabled`; `init`; `getClient` (единственный экземпляр клиента Supabase на страницу); `signInWithPassword`/`signUpWithPassword`/`sendEmailCode`/`verifyEmailCode`/`resendConfirmation`/`updatePassword`; `checkHandle`/`bootstrapProfile`; `signOut`; `pullAll`/`pushAll`/`flushOutbox` |
| `js/app.js` | Всё состояние и поведение: `state`, рендер, обработчики, вход, `.ics`, API-проба и догрузка финишных протоколов, тосты | `state`; справочные индексы; `renderTheme`/`initSystemThemeListener`; `renderCloudStatus`; `renderAuthStep`; `handleEmailSubmit`/`handleCodeSubmit`/`handleLogout`; `init` |
| `assets/tracks/*.webp` | 23 схемы трасс | — |
| `tests/test_smoke.py` | Smoke-тесты: pytest + `playwright.sync_api` | вход по e-mail; выбор трёх пилотов в предикторе и сохранение прогноза после перезагрузки; отказ при неверном пароле |
| `.github/workflows/deploy.yml` | CI: генерация `js/config.js` из секретов, прогон тестов, публикация статики на GitHub Pages | `actions/configure-pages` → `actions/upload-pages-artifact` → `actions/deploy-pages` |
| `requirements.txt` | Зависимости автотестов | `pytest`, `playwright` |

### 2.2. Слои и направление зависимостей

```
data.js / tracks.js   (статические справочники, read-only)
        │
        ▼
storage.js            (localStorage + нормализация + миграции + memory-fallback + outbox)
        │
        ▼
app.js: state ──► render*() ──► DOM
        │
        └──► обработчики событий ──► STORE.save*() ──► перерисовка
                                      │
                                      └──► writeHook ──► cloud.js ──► Supabase
config.js ──► cloud.js (Auth + PostgREST; выключен без url/anonKey/SDK)
```

Связи не строго однонаправленные: `app.js` тоже читает `F1_DATA` напрямую (индексы `TEAM_BY_ID`, `DRIVER_BY_ID`, `RACE_BY_ID`), а `storage.js` использует `F1_DATA` для проверки ссылочной целостности (`isKnownRace`, `isKnownTeam`, `isKnownDriver`). `cloud.js` подписывается на `STORE` через `setWriteHook` и применяет серверный снимок через `applyCloudSnapshot` с временно выключенным хуком.

### 2.3. Инициализация

`init()` выполняется по `DOMContentLoaded` или сразу:

1. кэш DOM-узлов (`cacheElements`);
2. проверка доступности `localStorage` (баннер);
3. построение списков пилотов и этапов;
4. `STORE.init()` — сидинг, чтение, нормализация;
5. заполнение `state` из снимка;
6. выбор этапа: сохранённый или вычисленный по дате;
7. серия `render*()`, включая `renderTheme()`, `renderProfile()` и `renderCloudStatus()`;
8. подписка обработчиков и `initSystemThemeListener()` — пока `theme === null`, смена системной темы сразу перерисовывает `data-theme`;
9. фоновая проба Jolpica: расписание, общий запрос результатов и поэтапная догрузка финишных протоколов для прошедших гонок без локального подиума;
10. `CLOUD.onChange(handleCloudChange)` и `CLOUD.init()`: проверка сессии Supabase, pull профиля и данных, запуск фонового flush;
11. через 550 мс — onboarding-модалка (`welcome`), если `onboarded !== true` и облако не требует заполнить профиль;
12. интервал 60 с: обновление бейджей сессий, блока итогов и статуса (зависит от текущего времени).

`CLOUD.init()` не блокирует первый рендер: локальный снимок показывается сразу, облако догоняет его событиями `onChange` (`init`, `auth`, `needs-profile`, `signed-out`, `pulled`, `synced`, `error`).

Рендер императивный: строковые шаблоны → `innerHTML`, пользовательские строки проходят через `esc()` (`app.js:130–134`), текст тостов ставится через `textContent` (`app.js:2357`).

---

## 3. Справочные данные (только чтение)

### 3.1. Этап — `Race` (23)

| Поле | Тип / пример | Назначение |
|---|---|---|
| `id` | `"2026-brazil"` | Первичный ключ; используется как ключ в `localStorage` |
| `slug` | `"brazil"` | Ключ в `F1_TRACKS` |
| `round` | `20` | Номер этапа, 1–23 |
| `nameRu`, `nameEn`, `shortRu` | `"Гран-при Сан-Паулу"`, … | Подписи |
| `city`, `country`, `countryCode`, `flag` | `"Сан-Паулу"`, `"Бразилия"`, `"BR"`, `"🇧🇷"` | Локация |
| `circuit`, `circuitShort` | `"Автодром Интерлагос"` | Автодром |
| `lengthKm`, `laps`, `turns`, `distanceKm` | `4.309`, `71`, `15`, `305.879` | Характеристики |
| `localTimezone` | `"America/Sao_Paulo"` | Пояс трассы для режима «Время трассы» и `.ics` |
| `weekendLabel` | `"6–8 ноября 2026"` | Подпись уикенда |
| `format` | `"Классический уикенд"` / `"Спринт-уикенд"` | Формат |
| `sessions` | массив из 5 объектов | Заезды |
| `results` | массив из 3 объектов или `null` | Подиум |

Состав: 23 этапа (round 1–23), 20 с результатами, 3 (`2026-las-vegas`, `2026-qatar`, `2026-united-arab-emirates`) с `results: null`.

### 3.2. Сессия — `Session` (5 на этап, 115 всего)

| Поле | Пример | Назначение |
|---|---|---|
| `id` | `fp1`, `fp2`, `fp3`, `quali`, `race`, `sprint`, `sprintQuali` | Ключ отметки в `f1_sessions` |
| `code` | `FP1`, `SQ`, `SPR`, `Q`, `RACE` | Короткая подпись, `.ics` |
| `name`, `subtitle` | `"Спринт-квалификация"`, `"Короткая квалификация"` | Тексты |
| `start` | `"2026-11-08T17:00:00Z"` | UTC, ISO 8601 |
| `durationMin` | `60` / `120` | Длительность; используется для расчёта финиша |
| `kind` | `practice` / `qualifying` / `sprintQualifying` / `sprint` / `race` | Тип |

Форматы:
- 17 классических уикендов: `fp1, fp2, fp3, quali, race`;
- 6 спринт-уикендов: `fp1, sprintQuali, sprint, quali, race`.

Время нигде не хранится в `localStorage` — только в справочнике; пользователь хранит лишь флаги «посмотрел».

### 3.3. Результат — `Result`

| Поле | Пример |
|---|---|
| `position` | `1` |
| `driverId` | `"norris"` |
| `gap` | `"1:35:23.504"` / `"+14.602"` |

### 3.4. Команда — `Team` (11)

`id` (`ferrari`), `name`, `fullName`, `accent`, `accent2`, `ink`, `rgb`. Акценты применяются как CSS-переменные при выборе любимой команды.

### 3.5. Пилот — `Driver` (22)

`id` (`leclerc`), `code` (`LEC`), `number` (`16`), `firstName`, `lastName`, `teamId`, `country`, `flag`. По два пилота на команду.

### 3.6. Трасса — `Track`

Ключ — `race.slug`. Поля: `image` (путь к `.webp`), `corners[]` с `{turns, name}`, `note`. У части трасс `corners` пустой — тогда показывается примечание «ориентируйтесь по номерам».

---

## 4. Пользовательские данные

| Сущность | Ключ | Поля | Значения по умолчанию |
|---|---|---|---|
| Профиль | `f1_profile` | `name` (2–24 символа), `team` (id команды), `onboarded` (bool), `updatedAt` (ISO), `telegram` (`@ник` или `null`), `authMethod` (`email` или `null`), `signedInAt` (ISO или `null`) | `"Гонщик"`, `ferrari`, `false`, `null`, `null`, `null`, `null` |
| Статус просмотра | `f1_user_status` | `mode` (`live`/`recording`/`watched`), `updatedAt` | `recording`, текущее время |
| Отметки сессий | `f1_sessions` | `{ "<raceId>": { "<sessionId>": bool } }` | для `2026-brazil`: `fp1..quali = true`, `race = false` |
| Друзья | `f1_friends` | массив `{ id, name, tg, status, note, createdAt, mock }` | 3 мока: Алекс, Майя, Даня |
| Прогнозы | `f1_predictions` | `{ "<raceId>": { raceId, p1, p2, p3, savedAt } }` | нет (создаётся действием) |
| Выбранный этап | `f1_selected_race` | строка `race.id` | вычисляется по дате и сразу сохраняется |
| Настройки | `f1_prefs` | `timeMode` (`local`/`track`), `userTimezone` (валидный IANA-пояс или `null`), `theme` (`dark`/`light`/`null`) | `local`, `null` (= пояс браузера), `null` (= системная тема) |

Признак входа — `telegram` вместе с `authMethod === "email"`: `isSignedIn()` проверяет оба поля. Профиль без `authMethod: "email"` (включая старый локальный демо-профиль) читается как гостевой, но имя и команда сохраняются. После подтверждения e-mail шаг 3 вызывает `CLOUD.bootstrapProfile()`: `bootstrap_profile` создаёт строку в `public.profiles`, затем `STORE.saveEmailAuth(handle)` записывает `telegram`, `authMethod: "email"` и `signedInAt`. При обычном редактировании `saveProfile()` сохраняет имя/команду и не трогает поля входа.

Выход в облачном режиме вызывает `CLOUD.signOut()`, а затем `clearLocalAccount()`: приватные ключи (`f1_profile`, `f1_user_status`, `f1_sessions`, `f1_predictions`, `f1_friends`) очищаются, `f1_prefs` и `f1_selected_race` остаются. Профиль пересоздаётся как гостевой с `onboarded: true`, поэтому онбординг не всплывает заново. В локальном режиме (облако выключено) достаточно `STORE.logoutProfile()`, который обнуляет `telegram`/`authMethod`/`signedInAt`.

Две разные вещи, которые легко спутать:

- **«гонка просмотрена»** — `f1_sessions[raceId].race === true`, флаг **по каждому этапу** (`app.js:195–198`);
- **«статус просмотра»** — `f1_user_status.mode`, **один на всё приложение** (`app.js:1021–1084`).

Итоги открываются только когда выполнены оба условия: гонка отмечена и режим не `recording` (`app.js:985–1019`).

---

## 5. Схема 1 — какие данные хранятся и как связаны

```
┌─ Справочники: js/data.js + js/tracks.js (только чтение) ─────────────────┐
│                                                                          │
│   TEAMS (11) ◄──── driver.teamId ──── DRIVERS (22)                        │
│                                            ▲                             │
│                                            │ driverId                    │
│   RACES (23) ────1:5──► SESSIONS (UTC)     └──── RESULTS (3)             │
│      │                                                                   │
│      └── race.slug ────► js/tracks.js: картинка, повороты, note           │
│                                                                          │
└──────────────────────────────────┬───────────────────────────────────────┘
                                   │ race.id / driver.id / team.id
                                   ▼
┌─ localStorage: 7 ключей данных + f1_outbox + f1_auth (JSON-строки) ──────┐
│                                                                          │
│   f1_selected_race ──► race.id                     (глобально)           │
│   f1_sessions      ──► { raceId: { sessionId: bool } }                    │
│   f1_predictions   ──► { raceId: { p1,p2,p3: driver.id, savedAt } }      │
│   f1_profile       ──► { name, team: team.id, onboarded, updatedAt,      │
│                          telegram?, authMethod?, signedInAt? }            │
│   f1_prefs         ──► { timeMode, userTimezone, theme: dark/light/null } │
│   f1_user_status   ──► { mode, updatedAt }                (глобально)     │
│   f1_friends       ──► [ { id, name, tg, status, note, … } ]              │
│                                                          (не связан       │
│                                                           с этапом)       │
│   f1_outbox        ──► { "<dataKey>": timestamp }         (служебный)     │
│   f1_auth          ──► сессия Supabase SDK                (служебный)     │
└──────────────────────────────────────────────────────────────────────────┘
```

Связи по шагам:

1. **Команда → пилоты (1:N).** `driver.teamId` ссылается на `team.id`. Используется в предикторе (`<optgroup>` по командам) и в подписях подиума.
2. **Результат → пилот (N:1).** `result.driverId` ссылается на `driver.id`. Имя, номер и команда берутся из справочника при рендере.
3. **Этап → сессии (1:5).** Сессии вложены в этап; их `start`/`durationMin` определяют, идёт ли заезд и завершилась ли гонка (`app.js:178–193`).
4. **Этап → отметки (1:1 по ключу).** `f1_sessions` — карта, где внешний ключ это `race.id`, внутренние ключи — `session.id`, значения — только `true`/`false`.
5. **Этап → прогноз (1:1 по ключу).** `f1_predictions` — карта по `race.id`; `p1`, `p2`, `p3` ссылаются на `driver.id`. Именно поэтому прогнозы разных этапов не перетирают друг друга.
6. **Профиль → команда (N:1).** `profile.team` ссылается на `team.id`; валидируется при записи, при неизвестном id сбрасывается на `ferrari`.
7. **Выбранный этап → этап (N:1).** `f1_selected_race` — просто строка `race.id`; используется при загрузке и переключении.
8. **Настройки и статус — глобальные.** К этапу не привязаны. `userTimezone` определяет основной/дополнительный пояс в паре с `race.localTimezone`.
9. **Друзья — независимый список.** С этапом не связаны; текст сообщения подставляет название текущего этапа в момент клика.

Чего в схеме нет: отдельных таблиц, внешних ключей СУБД и джойнов. Все связи — это совпадение строковых `id`, а «джойн» выполняется в момент рендера через `DRIVER_BY_ID`, `TEAM_BY_ID`, `RACE_BY_ID`.

---

## 6. Хранение данных

### 6.1. Базовые свойства

- Хранилище: `window.localStorage` домена (например, `http://localhost:5173`), объём порядка 5 МБ.
- 7 ключей данных (`DATA_KEYS`) плюс два служебных: `f1_outbox` и `f1_auth`. Все значения — JSON-строки (`storage.js`).
- Для авторизованного пользователя данные дополнительно синхронизируются с Supabase; между устройствами переносится облачный профиль, локальный `localStorage` остаётся кэшем. Без входа синхронизации нет.
- При недоступном хранилище включается прозрачный memory-fallback: чтение/запись идут в объект в памяти, данные живут до перезагрузки. Баннер `#storageWarning` показывается при старте.
- Тема и часть профиля читаются из `localStorage` ещё до первой отрисовки (inline-скрипты `index.html`), чтобы не было вспышки чужой темы/имени. Если `f1_prefs.theme` равен `null`, pre-paint скрипт берёт системную `prefers-color-scheme`.
- Кэш ответов API не сохраняется.
- Для проверки доступности один раз пишется и сразу удаляется служебный ключ `__f1_storage_probe__` (`storage.js:30–37`).

### 6.2. Кто и когда пишет каждый ключ

| Ключ | Сидинг | Запись пользователем |
|---|---|---|
| `f1_profile` | да | успешный `bootstrap_profile` (`telegram`/`authMethod: email`/`signedInAt`), сохранение имени и команды, выход (в облаке — полная очистка приватных ключей, локально — `telegram`/`authMethod`/`signedInAt` → `null`) |
| `f1_user_status` | да | переключатель статуса, «Я посмотрел» |
| `f1_sessions` | да, только дефолтный этап | переключение этапа (пустая карта), чекбоксы сессий, «Я посмотрел», кнопка «Отметить все» / «Снять отметки» |
| `f1_friends` | да | добавление, удаление, undo |
| `f1_predictions` | нет | сохранение/сброс прогноза |
| `f1_selected_race` | нет | при старте и при выборе этапа |
| `f1_prefs` | да | смена режима времени, пояса; первое ручное переключение темы (`null` → `dark`/`light`) |
| `f1_outbox` | нет | `writeHook` при каждой пользовательской записи; очистка после успешного push |
| `f1_auth` | нет | Supabase SDK при входе/обновлении/выходе; приложением не читается |

### 6.3. Нормализация и «самолечение»

На чтении данные не принимаются на веру — каждый загрузчик приводит их к схеме:

- `normalizeProfile` — имя 2–24 символа, команда из белого списка, ISO-дата; `@ник` приводится к `@handle` (убираются ссылка `t.me/`, лишние `@` и недопустимые символы), проверяется формат 5–32 символов; поля входа (`telegram`/`authMethod`/`signedInAt`) сохраняются только при `authMethod: "email"`, иначе профиль читается как гостевой;
- `normalizeStatus` — строгий enum, поддержка старого строкового формата;
- `normalizeSessions` — оставляет только сессии, существующие у этапа; всё, кроме `true`, становится `false`;
- `normalizeFriends` — проверка имени/статуса, дефолтные значения, лимит 40 записей;
- `normalizePredictions` — три уникальных существующих `driver.id`, иначе запись отбрасывается;
- `normalizePrefs` — строгие enum для режима, `null` для пояса по умолчанию и `null` для темы «следовать системе»; `userTimezone` проверяется через `Intl.DateTimeFormat` и при ошибке сбрасывается в `null`; любое другое значение темы читается как `null`.

Сессии, прогнозы и настройки после нормализации **перезаписываются** в хранилище, если нормализация что-то изменила (`storage.js:314–335`). Профиль, статус и друзья нормализуются в памяти при каждом чтении, но ключ перезаписывается только при следующем сохранении.

Битый JSON не чинится: `readJSON` вернёт `fallback`, а сидинг не перезапишет ключ, потому что он не `null`.

### 6.4. Миграции

Отдельной версии схемы нет, миграции определяются по форме данных:

| Что | Как |
|---|---|
| Старый id этапа `2026-sao-paulo` | Константа-алиас → `2026-brazil` (`storage.js:23–24`, `95–98`) |
| Плоские `f1_sessions` (без этапа) | Если ключей-этапов нет, а есть `fp1/quali/…` — оборачиваются в дефолтный этап (`storage.js:171–197`) |
| Одиночный старый прогноз | Объект с `p1..p3` превращается в карту по `raceId` (`storage.js:251–258`) |
| Старый строковый статус | `normalizeStatus` принимает и строку, и объект |
| Профиль без полей входа или старый демо-профиль | `normalizeProfile` оставляет `telegram/authMethod/signedInAt = null`, имя и команда сохраняются |
| Старый `f1_outbox`/`f1_auth` | Не входят в `DATA_KEYS`; `f1_outbox` фильтруется по известным ключам, `f1_auth` не читается приложением |
| Старое значение темы | `theme: "dark"` из v1.1 остаётся явным выбором; отсутствие поля или `null` означает системную тему |

### 6.5. Межвкладочная синхронизация

На `window.addEventListener('storage')` приложение перечитывает все ключи, обновляет `state`, этап, тему и перерисовывает экран. События `f1_outbox` и `f1_auth` игнорируются: очередь и сессия SDK не являются пользовательскими данными и не должны вызывать тост «Состояние обновлено в другой вкладке». Если открыта модалка, `syncAuthStepWithProfile()` уводит её с шага профиля на шаг входа после выхода в другой вкладке и обратно — после входа. Слияния нет: работает принцип «последняя запись побеждает».

### 6.6. Облачный слой Supabase

`js/cloud.js` включается только если в `js/config.js` заданы `url` (http/https), `anonKey` (≥ 20 символов), `enabled !== false` и загружен `window.supabase`. Иначе `isEnabled()` возвращает `false`, `init()` сразу помечает слой готовым, а все методы входа возвращают `{ ok: true, localOnly: true }`.

- **Auth:** `signInWithPassword({ email, password })` — обычный вход; `signUp({ email, password, options: { emailRedirectTo } })` — регистрация. Если в Supabase включено подтверждение почты, `signUp` не возвращает сессию и UI переходит на шаг `confirm`; `resend({ type: 'signup' })` повторяет письмо. `updateUser({ password })` задаёт или меняет пароль уже вошедшего пользователя. Запасной путь — `signInWithOtp({ email, options: { emailRedirectTo } })` отправляет код и magic link, `verifyOtp({ email, token, type: 'email' })` подтверждает шестизначный код. SDK хранит сессию в `f1_auth`, `detectSessionInUrl: true` обрабатывает magic link, `flowType: 'pkce'`. Пароли не сохраняются в приложении.
- **Профиль:** `fetchProfile()` читает `public.profiles`; если строки нет, `afterSignIn()` эмитит `needs-profile`, и приложение открывает шаг `profile`. `checkHandle()` вызывает RPC `is_handle_available`, `bootstrapProfile()` — RPC `bootstrap_profile`.
- **Pull:** после входа `pullAll()` параллельно читает `profiles`, `user_status`, `race_session_marks`, `predictions`, `friends`, `user_prefs`, собирает снимок и вызывает `STORE.applyCloudSnapshot()`. Отсутствующие `user_status`/`user_prefs` помечаются dirty и досылаются.
- **Push:** каждая запись через `STORE.save*()` попадает в `f1_outbox` через `setWriteHook`. `flushOutbox()` отправляет ключи в порядке `profile → status → predictions → sessions → friends → prefs`, чтобы серверный триггер `race_watched` не заблокировал прогноз после отметки гонки. Повтор — через 650 мс после записи, 30 с в фоне и при `online`/`visibilitychange`.
- **Конфликты:** источник истины для авторизованного пользователя — Supabase. Перед pull очередь досылается; если push не удался, серверный снимок не применяется, чтобы не потерять офлайн-правки. Между вкладками слияния нет.
- **Выход:** `signOut()` вызывает `client.auth.signOut()`, при ошибке — локальный `signOut({ scope: 'local' })`, затем сбрасывает `userId`, снимает `writeHook` и очищает `f1_outbox`. `handleLogout()` дополнительно очищает приватные локальные ключи.

Серверная схема: таблицы `profiles`, `user_status`, `user_prefs`, `predictions`, `race_session_marks`, `friends`; RLS по `auth.uid()`; RPC `bootstrap_profile` и `is_handle_available`. `profiles.telegram_handle` уникален, `team_id` ссылается на справочник команд, `predictions`/`race_session_marks`/`friends` привязаны к `user_id`/`owner_id`.

**Слой паддока (`js/app.js`, раздел PAD).** Работает через **тот же экземпляр клиента Supabase**, что и облачный слой: `padClient()` берёт его у `js/cloud.js` через `F1Cloud.getClient()`. Второй `supabase.createClient()` с тем же ключом хранилища не создаётся — иначе в консоли печатается «Multiple GoTrueClient instances detected in the same browser context», а состояние сессии может разойтись между экземплярами. Сессия общая: `storageKey: STORE.AUTH_KEY` (`f1_auth`), `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: true` — эти параметры задаёт `js/cloud.js` при создании клиента. Таблицы `paddock_profiles` и `paddock_predictions` — витрина паддока; чтение общее (`to anon, authenticated`), а **запись привязана к аккаунту**: `padUserId()` берёт `auth.uid()` из сессии, в payload идёт `user_id`, а политики RLS в `supabase/schema.sql` проверяют `auth.uid() = user_id` для `insert`/`update`/`delete`. Гость без сессии публиковать не может — `padPublishProfile()`/`padPublishPrediction()` возвращают `false` и показывают одну спокойную подсказку. Отказ RLS (код `42501`, «row-level security») распознаётся отдельно (`padIsRlsError()`) и не подменяется общим сообщением о недоступности облака.

**Колонка `paddock_predictions.round` — строка.** Приложение пишет туда `race.id` (`2026-<slug>`), поэтому колонка объявлена как `text`. Таблица, созданная вручную до этого, часто держала номер этапа, и запрос `round=eq.2026-united-arab-emirates` падал с `22P02 invalid input syntax for type integer`. Миграция в `supabase/schema.sql` снимает ограничения, завязанные на колонку `round` (по зависимости от колонки в `pg_constraint.conkey`, а не по имени и не по `contype`: у таблиц, созданных вручную, ограничение — `UNIQUE` с именем `paddock_predictions_username_round_key`, а не `PRIMARY KEY` `_pkey`), затем переводит колонку в `text` (с пересозданием ключа и индекса) и переписывает старые номера 1–23 в идентификаторы; она идемпотентна.

**Забор паддока разделён.** `padPull()` тянет статусы и прогнозы независимо: ошибка в одной таблице не обнуляет вторую, `PAD.ready` ставится по статусам. Технические сообщения Postgres/PostgREST (`invalid input syntax`, «column … does not exist», коды `22P02`/`42703`/`PGRST*`) переводятся `padErrorText()` в подсказку «схема базы устарела — выполните миграцию из `supabase/schema.sql» вместо сырого текста ошибки в тосте.

**Очки в паддоке и зачёт за сезон.** `padPodiumPoints()` считает +5 за точное место прогноза и +2 за пилота в топ-3 по официальному подиуму этапа. Видимость очков задаёт `padRacePointsVisible(race)`: гонка завершена, есть официальный подиум, этап отмечен просмотренным (`state.sessions[race.id].race === true`) и выключен режим «Без спойлеров» (`state.status.mode !== 'recording'`). То же правило применено к каждому этапу сезона, поэтому в накопительный зачёт попадают только те гонки, чьи итоги пользователю уже открыты, — иначе сумма раскрыла бы результат закрытой гонки. Свои прогнозы берутся из локального состояния (`state.predictions`, ключ — id этапа) и дополняются облачными строками по своему @username; прогнозы друзей — из `paddock_predictions`, которые `padPull()` забирает отдельным запросом по всем завершённым раундам (`padScoredRoundIds()`) и складывает в `PAD.season` (`@username` → id этапа → P1–P3). Зачёт рисует `renderStandings()` (вызывается из `renderFriends()`): участники отсортированы по убыванию очков, текущий пользователь помечен. Числительные склоняются хелперами `pluralRu()` / `pointsWord()` («1 очко», «2 очка», «5 очков», исключения 11–14).

---

## 7. Схема 2 — от нажатия «Зафиксировать прогноз» до записи и результата

```
[Пользователь] выбрал P1/P2/P3 и нажал «Зафиксировать прогноз»
        │
        ▼
submit формы #predictionForm ............................ app.js:2204
        │
        ▼
savePrediction(event) ................................... app.js:1667
  values = { p1, p2, p3 } — это driver.id из скрытых input кастомных driver-select
        │
        ├─ гонка отмечена просмотренной ──► форма закрывается, info-toast, выход
        ├─ выбрано меньше трёх ──► подсказка + error-toast + фокус, выход
        ├─ есть повтор пилота ───► is-invalid + error-toast, выход
        ▼
STORE.savePrediction(state.raceId, values) .............. storage.js:371
        │
        ├─ normalizePredictionEntry .................... storage.js:223
        │     • raceId известен? (иначе → defaultRaceId)
        │     • три уникальных id?
        │     • все id есть в F1_DATA.drivers?
        │     • savedAt = nowISO()
        │     └─ не прошло ──► null ──► error-toast, выход
        │
        ├─ predictions[raceId] = entry   (остальные этапы сохраняются)
        ▼
writeRaw('f1_predictions', JSON.stringify(predictions)) . storage.js:51
        memory[key] = value;  localStorage.setItem(key, value)
        │
        ▼
state.predictions[raceId] = saved; renderPrediction() ... app.js:1647
        │
        ▼
renderSavedPrediction() ................................. app.js:1613
  имена, номера и команды подставляются из справочника по driver.id
        │
        ▼
[РЕЗУЛЬТАТ] карточка «зафиксирован» с временем, тост
            «Прогноз зафиксирован…»; после F5 — та же карточка
```

### 7.1. Пример получившейся записи

```json
{
  "2026-las-vegas": {
    "raceId": "2026-las-vegas",
    "p1": "leclerc",
    "p2": "piastri",
    "p3": "hamilton",
    "savedAt": "2026-11-18T09:14:33.518Z"
  }
}
```

| Поле | Смысл |
|---|---|
| `"2026-las-vegas"` (внешний ключ) | `race.id`, к которому привязан прогноз. Из-за этого прогнозы этапов независимы |
| `raceId` | Дублирует ключ внутри записи; нормализуется при чтении |
| `p1`, `p2`, `p3` | Идентификаторы пилотов из `F1_DATA.drivers`. Не имена, не номера, не позиции |
| `savedAt` | ISO 8601 UTC, ставится кодом в момент сохранения |

В записи нет названий команд и этапа: они вычисляются при рендере. Поэтому переименование в `data.js` сразу отражается в интерфейсе, а удаление пилота сделает старый прогноз невалидным — при следующей загрузке он будет отброшен.

### 7.2. Соседние операции

| Действие | Что происходит |
|---|---|
| «Изменить» | `predictionEditing = true`, форма заполняется сохранёнными значениями (`app.js:1700`); после отметки гонки действие заблокировано |
| «Сбросить» | `clearPrediction` удаляет запись этапа; если карта опустела — удаляется весь ключ (`app.js:1710`, `storage.js:385–390`); после отметки гонки заблокировано |
| Переключение этапа | `selectRace` сохраняет новый `raceId` и перерисовывает прогноз уже для него (`app.js:605–629`) |
| F5 | `STORE.init()` → `normalizePredictions()` → карточка восстанавливается (`storage.js:314–335`, `app.js:2415`) |

### 7.3. Точки в коде

| Шаг | Место |
|---|---|
| Разметка формы | `index.html`, блок `#predictionForm` |
| Кастомные списки пилотов | `app.js`, `driverPickers` / `buildDriverOptions` / `renderDriverPickerValue` |
| Открытие, закрытие и выбор | `app.js`, `openDriverPicker` / `closeDriverPicker` / `selectDriverOption` |
| Сбор значений | `app.js`, `predictionValues` (скрытые `#p1Select`–`#p3Select`) |
| Подсказки и подсветка дублей | `app.js`, `updatePredictionHint` / `markDuplicateSelects` |
| Валидация и сохранение | `app.js`, `savePrediction` |
| Публичный API хранилища | `storage.js`, `savePrediction`/`clearPrediction` |
| Валидация записи | `storage.js`, `normalizePredictionEntry` |
| Нормализация карты | `storage.js`, `normalizePredictions` |
| Запись в браузер | `storage.js`, `writeRaw` |
| Отрисовка сохранённого | `app.js`, `renderSavedPrediction` |
| Очки за этап | `app.js`, `padPodiumPoints` / `padRacePointsVisible` / `scoreBadge` |
| Зачёт за сезон | `app.js`, `padOwnSeasonPredictions` / `padFriendSeasonPredictions` / `padSeasonPoints` / `renderStandings` |

### 7.4. Поток входа по e-mail и синхронизации

```
[Гость] кнопка «Войти по e-mail» в шапке / приветствие
        │
        ▼
openProfileModal('edit' | 'onboarding') ................. app.js
  step = welcome (только первый запуск) | email
        │
        ▼
handleEmailSubmit ....................................... app.js
  authMode = signin | signup; normalizeEmail → address
  ├─ e-mail/пароль пустые ──► field error, шаг не меняется
  ├─ signup и пароль < 8 ──► field error
  ├─ cloudEnabled() === false ──► field error «Supabase не настроен»
  └─ ок ──► CLOUD.signInWithPassword(address, password)
             или CLOUD.signUpWithPassword(address, password)
        │
        ├─ signup + подтверждение почты включено ──► шаг confirm
        │     resendConfirmation / «Изменить e-mail»
        ├─ нет строки в profiles ──► needs-profile, шаг profile
        └─ профиль есть ──► pullAll + adoptSession
                            closeProfileModal, тост «Вы вошли»
        │
        ▼
«Войти без пароля по ссылке» ──► handleMagicLink
  CLOUD.sendEmailCode(address) → signInWithOtp + emailRedirectTo
  шаг code, тост «Код и ссылка отправлены»
        │
        ▼
handleCodeSubmit ........................................ app.js
  ├─ не 6 цифр ──► ошибка «ровно шесть цифр»
  ├─ нет state.authEmail ──► возврат на шаг email
  └─ CLOUD.verifyEmailCode(email, code) → verifyOtp
        │
        ├─ нет строки в profiles ──► needs-profile, шаг profile
        └─ профиль есть ──► pullAll + adoptSession
                            closeProfileModal, тост «Вы вошли»
        │
        ▼
profileForm submit (needs-profile или редактор) ......... app.js
  @ник 5–32 + name 2–24 + team из 11
  CLOUD.checkHandle → is_handle_available
  CLOUD.bootstrapProfile → bootstrap_profile
  STORE.saveEmailAuth(handle)
        │
        ├─ отдельная форма пароля ──► CLOUD.updatePassword(password)
        │                             updateUser({ password })
        ▼
renderProfile(): шапка = имя · команда · @handle
        │
        ▼
«Выйти» ──► CLOUD.signOut()
            client.auth.signOut() / scope: 'local'
            clearLocalAccount():
              f1_profile → гостевой
              f1_user_status/f1_sessions/f1_predictions/f1_friends → удалены
              f1_prefs и f1_selected_race → сохранены
```

Особенности реализации:

- Вкладки «Вход / Регистрация» меняют только режим `state.authMode`, текст кнопки и `autocomplete` пароля. Оба режима используют один `#emailForm`; ошибки `invalid_credentials` и `weak_password` выводятся под полем пароля, остальные — под e-mail.
- `signUpWithPassword` различает два ответа Supabase: сессия пришла сразу → `afterSignIn()`; сессии нет (включено подтверждение почты) → `{ ok: true, needsConfirmation: true }` и шаг `confirm` с адресом и повторной отправкой.
- Magic link обрабатывает Supabase SDK (`detectSessionInUrl: true`). Событие `SIGNED_IN`/`INITIAL_SESSION` проходит через `afterSignIn()`; если модалка закрыта, показывается тост о входе.
- Шаг `welcome` показывается только при `onboarded !== true`; позже гостевая кнопка сразу открывает `email`.
- Степпер (`#authStepper`) виден на шагах `email`, `confirm`, `code` и на шаге `profile` после подтверждения. В режиме `edit` для уже авторизованного пользователя он скрыт: это обычный редактор профиля.
- Блок «Задать пароль для быстрого входа» показывается только авторизованному пользователю вне шага создания профиля; форма сворачивается при закрытии модалки и после успешного `updatePassword`.
- `handleCloudChange()` реагирует на `auth`, `needs-profile`, `signed-out`, `pulled`, `error`: перечитывает `STORE`, перерисовывает экран и обновляет облачный чип.
- При выходе модалка закрывается, шапка возвращается в гостевой вид. В локальном режиме `logoutProfile()` сохраняет имя и команду гостевого профиля; в облачном `clearLocalAccount()` очищает приватные ключи (профиль становится гостевым `Гонщик`/`ferrari`), а `f1_prefs` и `f1_selected_race` остаются.
- Без `js/config.js` или SDK `cloudEnabled()` ложно, `handleEmailSubmit` показывает ошибку, а приложение остаётся локальным. Сетевых вызовов под видом авторизации нет.

### 7.5. Кастомный выбор пилотов

```
[Пользователь] нажал на trigger P1/P2/P3
        │
        ▼
toggleDriverPicker(picker) .............................. app.js
  ├─ панель уже открыта ──► closeDriverPicker(picker, true)
  └─ иначе openDriverPicker(picker, true)
        │
        ▼
openDriverPicker
  closeAllDriverPickers(except) — одновременно открыт только один
  panel.hidden = false; root.is-open; aria-expanded="true"
  .predictor-card.is-dropdown-open — поднимает карточку над соседями
  фокус на выбранной опции или первой доступной
        │
        ▼
клик по [data-driver-id] / Enter / Space
        │
        ▼
selectDriverOption(picker, driverId)
  renderDriverPickerValue:
    • скрытый input.value = driver.id
    • is-selected + aria-selected на опции
    • trigger показывает акцент команды, #номер, имя, команду
  updatePredictionHint — проверка пустых и повторов
  closeDriverPicker(picker, true) — фокус возвращается на trigger
        │
        ▼
submit #predictionForm → savePrediction → STORE.savePrediction
  p1/p2/p3 = driver.id; запись и облачная очередь не изменились
```

- Панель — `role="listbox"`, опции — `button[role="option"]`, trigger — `role="combobox"` с `aria-controls` и `aria-expanded`. Группы команд подписаны через `role="group"` и `aria-label`, декоративные подписи скрыты от скринридера.
- Закрытие: клик вне `.driver-select`, Escape, выбор опции, повторное нажатие на trigger, переключение этапа или переход к сохранённому прогнозу. При закрытии по Escape фокус возвращается на trigger.
- `Tab`/`Shift+Tab` закрывают панель и не мешают обычной навигации; стрелки `↑`/`↓`/`Home`/`End` перемещают фокус по опциям.
- Скрытые `input` сохранены, поэтому `storage.js`, `f1_predictions` и Supabase-схема не требуют миграции. Внешний вид панели не влияет на формат данных.

---

## 8. Валидация и обязательность

| Данные | Обязательное условие | Поведение при нарушении |
|---|---|---|
| Профиль, имя | 2–24 символа | ошибка в модалке, сохранение блокируется; при чтении — `"Гонщик"` |
| Профиль, команда | Один из 11 id | при чтении — `ferrari` |
| Профиль, `@ник` | `@` + 5–32 символа, латиница/цифры/`_`, уникален в облаке | ошибка формы; при чтении ник отбрасывается, профиль гостевой |
| E-mail | непустой, до 254 символов, формат `name@domain.tld` | ошибка под полем, запрос в Supabase не отправляется |
| Пароль | непустой; при регистрации — не короче 8 символов | ошибка под полем пароля, запрос не отправляется |
| Подтверждение почты | ссылка или код из письма; проверяет Supabase Auth | ошибка/повторная отправка, сессия не создаётся |
| Статус | `live`/`recording`/`watched` | при чтении — `recording` |
| Друг, имя | ≥ 2 символов | ошибка формы |
| Друг, `tg` | ≥ 3 символов, латиница/цифры/`_`, уникален | ошибка формы |
| Друг, статус | один из трёх | ошибка формы |
| Прогноз | 3 заполненных, разных, существующих пилота | ошибка формы/тоста; запись не создаётся |
| Этап в прогнозе | известный `race.id` | при чтении — перенос на `defaultRaceId` |
| Выбранный этап | известный `race.id` | сохранение игнорируется |
| `timeMode`, `theme` | строгий enum; `theme: null` допустим | при чтении — `local`, `null` (системная тема) |
| `userTimezone` | валидный IANA-пояс или `null` | при чтении проверяется через `Intl`; неизвестное значение → `null` (пояс браузера) |

Общая модель: **UI проверяет ввод, хранилище повторно проверяет всё при чтении и записи**. Никакое значение из `localStorage` не считается доверенным.

---

## 9. Ограничения текущей реализации

### Платформа и хранение

- Браузер + необязательный Supabase: без `js/config.js` или сети приложение работает локально, аккаунт и синхронизация недоступны.
- Около 5 МБ, привязано к браузеру; очистка данных сайта стирает локальный кэш, но данные авторизованного пользователя остаются в Supabase.
- Нет версии схемы и формальных миграций: определение «старый/новый формат» эвристическое. Добавление новых полей придётся делать такими же эвристиками.
- Нет экспорта/импорта локального состояния — резервную копию без облака сделать нельзя.
- Memory-fallback живёт до перезагрузки; предупреждение показывается только при старте, а не в момент, когда хранилище отказало позже.
- Слияние между вкладками и устройствами отсутствует: последняя запись побеждает. Очередь `f1_outbox` не разрешает конфликты, а лишь досылает локальные изменения.
- Битый JSON не восстанавливается автоматически (кроме `f1_sessions` и `f1_predictions`, которые перезаписываются после нормализации).
- Облачный слой не делает realtime-подписок: статусы друзей обновляются только при pull/повторном входе, а не мгновенно.

### Данные

- Справочник — статический снимок. Новые результаты и переносы гонок обновляются только правкой `js/data.js`.
- API-проба не влияет на расписание; она читает первый элемент `MRData.RaceTable.Races`, то есть подтверждает сезон/раунд таблицы, а не «текущий раунд» в буквальном смысле.
- Финишные протоколы догружаются отдельно: общий `/ergast/f1/current/results.json?limit=100` отдаёт максимум 5 гонок за сезон, поэтому каждый прошедший этап без локального подиума опрашивается по кругу `/ergast/f1/{season}/{round}/results.json?limit=100`. Официальные подиумы из `js/data.js` не перезаписываются — API заполняет только `results: null`.
- Ответ API не кэшируется, офлайн-поведение полностью зависит от локального снимка.
- Лимит друзей — 40 записей; превышение обрезается молча (`storage.js:220`).
- Имя профиля обрезается до 24 символов молча (`app.js:1901`).
- При изменении состава сессий в `data.js` старые флаги неизвестных сессий исчезают; при удалении пилота его прогнозы отбрасываются.
- `getTeam()` и `getRace()` при неизвестном id возвращают первый элемент справочника (`app.js:140–150`), то есть ошибка данных может выглядеть как «Ferrari»/«Австралия», а не как пустое состояние.

### Поведение

- Стартовый этап вычисляется по текущей дате (`app.js:204–218`): этап, чья гонка началась не позже 4 дней назад, иначе ближайший будущий. Поведение первого запуска зависит от дня, а статическая разметка `index.html` при этом свёрстана под Сан-Паулу.
- Статус просмотра глобальный, отметка гонки — по этапу; итоги открываются только при комбинации «отмечено + не `recording`».
- Отметки сессий разрешены для любых этапов, включая будущие и уже завершённые. Прогноз можно сохранять, менять и сбрасывать, пока гонка не отмечена просмотренной, независимо от реального времени старта. После отметки гонки сохранённый прогноз только читается, форма и кнопки «Изменить»/«Сбросить» скрыты.
- `.ics` выгружает все 5 сессий выбранного этапа независимо от того, прошли они или нет; время в UTC.
- Нет автоматического обновления результатов после завершения будущих гонок и нет автоотметки «посмотрел».
- Запасной вариант ссылки `t.me/share/url` практически недостижим: при отсутствующем `tg` хранилище подставляет `@friend`, а UI не даёт сохранить друга без ника.
- Интерфейс и форматы дат — только русские; мультиязычности нет.

### Безопасность

- Spoiler Shield — клиентская защита: разметка подиума создаётся в DOM и при закрытом блоке скрывается визуально, через `inert` и `aria-hidden` (`app.js:947–1019`). Это защита от случайного спойлера, а не граница безопасности.
- Всё содержимое `localStorage` доступно любому скрипту на этом origin; CSP в проекте не задан. Сессия Supabase лежит в `f1_auth`.
- Пользовательские строки экранируются через `esc()`; текст тостов ставится через `textContent`; внешние ссылки открываются с `rel="noopener noreferrer"`.
- Аутентификация делегирована Supabase Auth: пароли передаются только в `signInWithPassword`/`signUp`/`updateUser` и не сохраняются в приложении или `localStorage`. Доступ к строкам должен ограничиваться RLS-политиками по `auth.uid()`; `anonKey` публичный и не является секретом. `service_role` в браузере не используется.
- Клиентская проверка ника (`checkHandle`) — UX-подсказка; окончательную уникальность обеспечивает ограничение в БД/RPC `bootstrap_profile`.
- Системная тема — только `prefers-color-scheme`; при `theme: null` приложение следует ОС, ручной выбор хранится в `f1_prefs`.

### Поддерживаемость

- Нет сборки и линтера. Ручная проверка в браузере дополнена smoke-тестами на `pytest` + `playwright` (§10).
- `js/app.js` — один IIFE примерно на 2,6 тыс. строк: состояние, вход, рендер и обработчики в одном файле, полная перерисовка блоков через `innerHTML`.
- Состояние дублируется: `state` в памяти и те же данные в `localStorage`; истина — хранилище, `state` обновляется после каждой записи.
- Нет полифиллов: используются `AbortController`, `Intl`, `TextEncoder`, `inert` (последний — с fallback), современный CSS.

---

## 10. Автотесты и деплой

### 10.1. Smoke-тесты

`tests/test_smoke.py` — pytest + `playwright.sync_api`, браузер Chromium (`playwright install chromium`). Тесты бьют по живому приложению, поднятому на `http://127.0.0.1:5173`.

| Тест | Сценарий |
|---|---|
| `test_login_podium_saved_and_survives_reload` | открыть сайт → войти по e-mail и паролю → выбрать трёх разных пилотов в `driver-select` на P1/P2/P3 → дождаться сохранения → `page.reload()` → сравнить пилотов сохранённого подиума |
| `test_login_with_wrong_password_shows_error` | открыть сайт → вход с неверным паролем → ошибка в `#emailPasswordError`/`#emailError` видна, вход не выполнен (`#profileButton[data-state="guest"]`) |

Состояния блока предиктора различаются явно: `form` (открыта форма), `saved` (показан сохранённый прогноз), `locked` (гонка отмечена просмотренной), `pending` (синхронизация ещё не завершилась). `_prediction_state()` читает состояние, `_wait_for_prediction_state()` ждёт конечного состояния, ничего не роняя, а `_open_prediction_form()` возвращает словарь `{state, editable, opened}` вместо прежнего жёсткого `pytest.fail` на двадцатисекундном ожидании кнопки «Изменить»: сохранённого прогноза на этапе ещё нет или правка закрыта по состоянию гонки — законное состояние приложения, его проверяет `_check_prediction_block()` (сверяет `#predictionFormWrap` / `#savedPrediction` / `#predictionLocked`), а тест убеждается, что состояние переживает `page.reload()`. `_unwatch_race()` больше не роняет тест, если гонку отметить не удалось: возвращается `False`, и сценарий уходит в ветку блокировки.

Конфигурация — переменные окружения `APP_URL` (по умолчанию `http://127.0.0.1:5173`), `SMOKE_TEST_EMAIL`, `SMOKE_TEST_PASSWORD`. Значения подхватываются из локального `.env` в корне проекта: минимальный разбор без `python-dotenv`. Без кредов тесты пропускаются через `pytest.skip` — маркер проверяется на этапе сбора, поэтому браузер не запускается.

Опора на разметку: `#profileButton` → `#profileModal` → `#emailStep` → `#emailInput`, `#emailPasswordInput`, `#emailSubmitBtn`; шаги `#welcomeEmailBtn`, `#profileStep`, `#profileHandleInput`, `#profileNameInput`, `#saveProfileBtn`. Предиктор: `#p1Trigger`–`#p3Trigger`, панели `#p1Panel`–`#p3Panel`, опции `.driver-option[data-driver-id]`, скрытые инпуты `#p1Select`–`#p3Select` (источник истины для `STORE.savePrediction`), подсказка `#predictionHint.is-ready`, кнопка `#savePredictionBtn`, сохранённый подиум — `#savedPrediction` с `.tag--success` и `.saved-podium__driver strong`.

Две особенности, которые ломают смоук-тест наивным кликом:

- Клик по `#p1Trigger`–`#p3Trigger` — это toggle (`toggleDriverPicker` в `js/app.js`): клик по открытой панели закрывает её. Состояние панели нужно проверять **до** клика, иначе второй клик закрывает панель и `wait_for(state="visible")` падает с «locator resolved to hidden `<div hidden=...>`». Панель также перекрывается липкой шапкой (`.site-header`, `position: sticky`, `z-index: 50`) — элемент перед кликом прокручивается в середину окна.
- Окно онбординга приложение открывает само через ~550 мс после загрузки (`maybeOpenOnboarding` в `js/app.js`): профиль не помечается onboarding'ом после входа, поэтому окно всплывает и после перезагрузки страницы. Его затемнение (`modal__backdrop`) перехватывает клики по форме предиктора — перед работой с предиктором окно нужно закрыть (Escape).

### 10.2. GitHub Actions

`.github/workflows/deploy.yml` — триггеры: push в `main` и `workflow_dispatch`. Шаги: `checkout` → `setup-python` → проверка секретов → генерация `js/config.js` из `SUPABASE_URL` и `SUPABASE_ANON_KEY` (структура как в `js/config.example.js`) → `pip install -r requirements.txt` и `playwright install --with-deps chromium` → фоновый `python -m http.server 5173 --bind 127.0.0.1` → `pytest` → подготовка `_site` (`index.html`, `css/`, `js/`, `assets/`, `.nojekyll`) → `actions/configure-pages` → `actions/upload-pages-artifact` → `actions/deploy-pages`.

Деплой выполняется только после успешных тестов (`if: success()`). Секреты репозитория: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SMOKE_TEST_EMAIL`, `SMOKE_TEST_PASSWORD` — все четыре обязательны, иначе пайплайн падает на старте. `js/config.js` в `.gitignore`, поэтому в публикуемый артефакт попадает только сгенерированная версия.

Job `smoke` идёт после `deploy` и проверяет уже опубликованную сборку по публичному HTTPS-адресу (`BASE_URL` = выход `deploy`). Перед запуском тестов шаг «Wait for GitHub Pages to respond» опрашивает страницу через `curl` до 30 секунд и ждёт HTTP 200 — после деплоя CDN отвечает не сразу, и без ожидания тест падал бы на кеше. Затем `npx playwright test tests/smoke.spec.js --reporter=list`; набор «вход по e-mail и синхронизация» получает `SMOKE_TEST_EMAIL` и `SMOKE_TEST_PASSWORD` из секретов и пропускается, если их нет.

Отдельный набор на Node — `tests/smoke.spec.js` (`playwright.config.js`, адрес из `BASE_URL`): публичная сборка без аккаунта (загрузка, блоки страницы, тема, консоль, кнопка «глазок») и аутентифицированный набор (вход по e-mail и паролю → смена статуса уикенда → отметка сессии → `page.reload()` → проверка, что вход, статус и отметка сохранились). Креды берутся только из `SMOKE_TEST_EMAIL`/`SMOKE_TEST_PASSWORD`, в файле их нет и в логах они не печатаются. В Playwright адрес страницы задаётся как `'./'`: абсолютный `'/'` отрезал бы подпуть `/F1-paddock-app/` из `baseURL` и приводил к 404 на корне домена.

---

## Приложение A. Соответствие PRD и реализации

После актуализации PRD 26 ноября 2026 расхождений по стартовому этапу, подписям статусов, Telegram-ссылке друга, таймауту API, ключам хранилища и входу по e-mail нет. Остаются продуктовые неоднозначности:

- Статус просмотра глобальный (`f1_user_status`), а отметка гонки — по этапу (`f1_sessions[raceId].race`).
- API подтверждает доступность сезона по первому элементу `MRData.RaceTable.Races`, а не текущий раунд.
- Spoiler Shield — клиентская UX-защита, а не security-boundary.

---

## Приложение B. Предложения на будущее (не реализовано)

1. **Версия схемы.** Ввести `f1_schema` с номером и явными шагами миграции вместо эвристик по форме объекта.
2. **Детерминированный стартовый экран.** Показывать в интерфейсе правило выбора стартового этапа и синхронизировать статическую разметку `index.html` с вычисленным этапом.
3. **Разделить «статус» и «отметку гонки».** Решить продуктово, должен ли статус быть по этапу; сейчас глобальный статус и per-race флаг сосуществуют.
4. **Настоящий fallback Telegram.** Не подставлять `@friend`, а вести в `t.me/share/url`; при желании — валидировать существование ника нельзя, но можно явно помечать друга как «без ника».
5. **Не переносить прогноз с неизвестным `raceId`** на Бразилию, а отбрасывать запись с диагностикой.
6. **Экспорт/импорт localStorage** (JSON-файл) как страховка от очистки данных и для переноса между устройствами.
7. **Модульность и тесты.** Разделить `app.js` на модули (state, render, time, predictor, friends, storage-adapter), добавить сборку и юнит-тесты для `storage.js` — это самый ценный кандидат на покрытие.
9. **Кэш API с TTL** и сохранение подтверждённого сезона/раунда, если понадобится реальная сверка данных.
10. **Спойлер-безопасный рендер.** Не вставлять подиум в DOM до открытия: строить разметку только после снятия маски.
11. **CSP и аудит экранирования** при добавлении любых новых мест вставки HTML.
12. **Realtime-статусы друзей.** Добавить Supabase Realtime или Edge Function для мгновенного обновления статусов без ручного pull; сейчас обмен идёт через очередь и повторный вход.
