/**
 * F1 Paddock — логика приложения.
 * Чистый ES6, без сборщика и внешних зависимостей.
 */
(function () {
  'use strict';

  var DATA = window.F1_DATA;
  var STORE = window.F1Store;
  var CLOUD = window.F1Cloud || null;

  var TEAM_BY_ID = {};
  var DRIVER_BY_ID = {};
  var RACE_BY_ID = {};
  DATA.teams.forEach(function (team) { TEAM_BY_ID[team.id] = team; });
  DATA.drivers.forEach(function (driver) { DRIVER_BY_ID[driver.id] = driver; });
  DATA.races.forEach(function (race) { RACE_BY_ID[race.id] = race; });

  var USER_TIMEZONE = (function () {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch (error) {
      return 'UTC';
    }
  })();

  // Timezone options for the dropdown (UTC-12:00 to UTC+14:00)
  var TIMEZONE_OPTIONS = [
    { value: 'Etc/GMT+12', label: 'UTC-12:00', cities: 'Baker Island, Howland Island' },
    { value: 'Etc/GMT+11', label: 'UTC-11:00', cities: 'American Samoa, Niue, Midway Atoll' },
    { value: 'Pacific/Honolulu', label: 'UTC-10:00', cities: 'Honolulu, Tahiti' },
    { value: 'America/Anchorage', label: 'UTC-09:00', cities: 'Anchorage, Juneau' },
    { value: 'America/Los_Angeles', label: 'UTC-08:00', cities: 'Los Angeles, Seattle, Vancouver, Tijuana' },
    { value: 'America/Denver', label: 'UTC-07:00', cities: 'Denver, Phoenix, Calgary, Chihuahua' },
    { value: 'America/Chicago', label: 'UTC-06:00', cities: 'Chicago, Houston, Mexico City, Winnipeg' },
    { value: 'America/New_York', label: 'UTC-05:00', cities: 'New York, Toronto, Miami, Lima, Bogotá' },
    { value: 'America/Caracas', label: 'UTC-04:00', cities: 'Caracas, Santiago, La Paz, Halifax' },
    { value: 'America/Sao_Paulo', label: 'UTC-03:00', cities: 'São Paulo, Buenos Aires, Montevideo, Brasília' },
    { value: 'America/Noronha', label: 'UTC-02:00', cities: 'Fernando de Noronha, South Georgia' },
    { value: 'Atlantic/Azores', label: 'UTC-01:00', cities: 'Azores, Cape Verde' },
    { value: 'UTC', label: 'UTC+00:00', cities: 'London, Dublin, Reykjavik, Accra, Casablanca (winter)' },
    { value: 'Europe/Paris', label: 'UTC+01:00', cities: 'Paris, Berlin, Rome, Madrid, Stockholm, Warsaw, Lagos, Algiers' },
    { value: 'Europe/Helsinki', label: 'UTC+02:00', cities: 'Helsinki, Athens, Istanbul, Cairo, Jerusalem, Kyiv, Beirut, Johannesburg' },
    { value: 'Europe/Moscow', label: 'UTC+03:00', cities: 'Moscow, St. Petersburg, Minsk, Riyadh, Nairobi, Tehran (winter), Tbilisi' },
    { value: 'Asia/Dubai', label: 'UTC+04:00', cities: 'Dubai, Abu Dhabi, Baku, Yerevan, Samara, Mauritius, Seychelles' },
    { value: 'Asia/Karachi', label: 'UTC+05:00', cities: 'Karachi, Tashkent, Yekaterinburg, Malé, Astana (west)' },
    { value: 'Asia/Kolkata', label: 'UTC+05:30', cities: 'Mumbai, New Delhi, Kolkata, Chennai, Colombo, Kathmandu' },
    { value: 'Asia/Kathmandu', label: 'UTC+05:45', cities: 'Kathmandu' },
    { value: 'Asia/Dhaka', label: 'UTC+06:00', cities: 'Dhaka, Almaty, Omsk, Novosibirsk, Thimphu' },
    { value: 'Asia/Bangkok', label: 'UTC+07:00', cities: 'Bangkok, Jakarta, Hanoi, Ho Chi Minh City, Krasnoyarsk' },
    { value: 'Asia/Singapore', label: 'UTC+08:00', cities: 'Singapore, Kuala Lumpur, Manila, Perth, Hong Kong, Taipei, Beijing, Shanghai, Irkutsk' },
    { value: 'Asia/Tokyo', label: 'UTC+09:00', cities: 'Tokyo, Seoul, Pyongyang, Yakutsk, Palau' },
    { value: 'Australia/Sydney', label: 'UTC+10:00', cities: 'Sydney, Melbourne, Brisbane, Guam, Vladivostok, Port Moresby' },
    { value: 'Pacific/Noumea', label: 'UTC+11:00', cities: 'Nouméa, Solomon Islands, Magadan, Srednekolymsk' },
    { value: 'Pacific/Auckland', label: 'UTC+12:00', cities: 'Auckland, Wellington, Fiji, Kamchatka, Marshall Islands' },
    { value: 'Pacific/Tongatapu', label: 'UTC+13:00', cities: 'Nuku\'alofa, Apia (DST), Phoenix Islands' },
    { value: 'Pacific/Kiritimati', label: 'UTC+14:00', cities: 'Kiritimati, Line Islands' }
  ];

  /* Светофор статуса: красный — идёт эфир, янтарный — запись без
     спойлеров, зелёный — гонка посмотрена. Индикатор у всех трёх
     режимов одинаковый, различается только цветом. */
  var STATUS_META = {
    live: {
      emoji: '●',
      badge: 'live',
      header: 'Live',
      title: 'Смотрю сейчас',
      text: 'Спойлеры разрешены. Итоги открыты, друзья могут обсуждать гонку.',
      toast: 'Режим Live включён: спойлеры разрешены.',
      tone: 'success'
    },
    recording: {
      emoji: '●',
      badge: 'запись',
      header: 'Щит',
      title: 'Смотрю в записи',
      text: 'Результаты этапа скрыты. Друзья видят, что вам нельзя писать о гонке.',
      toast: 'Spoiler Shield включён: результаты скрыты.',
      tone: 'warn'
    },
    watched: {
      emoji: '●',
      badge: 'разбор',
      header: 'Готово',
      title: 'Уже посмотрел',
      text: 'Итоги открыты. Можно перейти к разбору с теми, кто тоже посмотрел.',
      toast: 'Итоги открыты. Готово к разбору.',
      tone: 'success'
    }
  };

  /* Статусы друзей: короткая подпись для бейджа и одна спокойная строка
     состояния. Никаких пояснений «под каждым статусом» — карточка держит
     только суть: кто смотрит и о чём с ним говорить. */
  var FRIEND_META = {
    live: { label: 'Смотрит сейчас', state: 'Смотрит гонку прямо сейчас' },
    recording: { label: 'Без спойлеров', state: 'Смотрит в записи — спойлеры придержите' },
    watched: { label: 'Посмотрел', state: 'Готов к разбору гонки' }
  };

  // @ник в Telegram — публичное поле профиля, а не способ входа.
  var TELEGRAM_HANDLE_RE = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/;

  var systemThemeQuery = null;
  try {
    systemThemeQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  } catch (error) {
    systemThemeQuery = null;
  }

  var state = {
    profile: null,
    status: null,
    raceId: '',
    sessions: {},
    predictions: {},
    timeMode: 'local',
    userTimezone: null, // User-selected timezone (null = browser default)
    theme: null, // null = follow the system theme, 'dark'/'light' = explicit choice
    friends: [],
    predictionEditing: false,
    api: { status: 'loading', manual: false, season: null, round: null, error: null },
    modalMode: null,
    modalClosing: false,
    authStep: null,
    authEmail: '',
    authMode: 'signin',
    needsProfile: false,
    selectedTeam: 'ferrari',
    lastFocus: null,
    newFriendId: null,
    unlockPrompted: false,
    trackFocus: null,
    tzDropdownOpen: false,
    raceDropdownOpen: false,
    cloud: null,
    cloudEmail: ''
  };

  var modalCloseTimer = null;
  var onboardingScheduled = false;

  var el = {};

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function icon(name, extraClass) {
    return '<svg class="icon' + (extraClass ? ' ' + extraClass : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  /* Русское склонение числительных: 1 очко, 2–4 очка, 5–20 очков.
     Исключения — числа 11–14 (11 очков, 12 очков…), где форма «очков»
     единственная верная. Значение считается по модулю 100, поэтому
     21 → «очко», 22 → «очка», 25 → «очков». */
  function pluralRu(count, one, few, many) {
    var value = Math.abs(Math.round(Number(count) || 0)) % 100;
    var last = value % 10;
    if (last === 1 && value !== 11) return one;
    if (last >= 2 && last <= 4 && (value < 12 || value > 14)) return few;
    return many;
  }

  /* Очки в паддоке: «1 очко», «2 очка», «5 очков». */
  function pointsWord(count) {
    return pluralRu(count, 'очко', 'очка', 'очков');
  }

  function getTeam(teamId) {
    return TEAM_BY_ID[teamId] || DATA.teams[0];
  }

  function getDriver(driverId) {
    return DRIVER_BY_ID[driverId] || null;
  }

  function getRace(raceId) {
    return RACE_BY_ID[raceId] || DATA.races[0];
  }

  function currentRace() {
    return getRace(state.raceId);
  }

  function currentSessions() {
    return state.sessions[state.raceId] || {};
  }

  function ensureRaceSessions(raceId) {
    if (!state.sessions[raceId]) {
      var map = {};
      getRace(raceId).sessions.forEach(function (session) { map[session.id] = false; });
      state.sessions[raceId] = map;
      state.sessions = STORE.saveSessions(state.sessions);
    }
    return state.sessions[raceId];
  }

  function currentPrediction() {
    return state.predictions[state.raceId] || null;
  }

  function getRaceSession(race) {
    return (race.sessions || []).filter(function (session) { return session.id === 'race'; })[0] || null;
  }

  function raceStart(race) {
    var raceSession = getRaceSession(race);
    if (raceSession) return new Date(raceSession.start).getTime();
    if (!race.sessions || !race.sessions.length) return 0;
    return new Date(race.sessions[0].start).getTime();
  }

  function raceEnd(race) {
    var raceSession = getRaceSession(race);
    if (!raceSession) return raceStart(race);
    return new Date(raceSession.start).getTime() + raceSession.durationMin * 60 * 1000;
  }

  function raceFinished(race) {
    return Date.now() >= raceEnd(race);
  }

  function raceWatched(race) {
    var sessions = state.sessions[race.id] || {};
    return sessions.race === true;
  }

  // Прогноз фиксируется не по часам, а по действию пользователя: пока гонка
  // не отмечена просмотренной, прогноз можно менять даже после реального старта.
  // Отметка гонки означает, что пользователь уже знает итоги этапа.
  function predictionLocked(race) {
    return raceWatched(race);
  }

  function hasOfficialResults(race) {
    return raceFinished(race) && Boolean(race.results && race.results.length === 3);
  }

  function computeDefaultRaceId() {
    var now = Date.now();
    var fourDays = 4 * 24 * 60 * 60 * 1000;
    var recent = DATA.races.filter(function (race) {
      var start = raceStart(race);
      return start <= now && now - start <= fourDays;
    }).sort(function (a, b) { return raceStart(a) - raceStart(b); });
    if (recent.length) return recent[recent.length - 1].id;

    var upcoming = DATA.races.filter(function (race) { return raceStart(race) > now; })
      .sort(function (a, b) { return raceStart(a) - raceStart(b); });
    if (upcoming.length) return upcoming[0].id;

    return DATA.races[DATA.races.length - 1].id;
  }

  function lapsLabel(number) {
    var mod10 = number % 10;
    var mod100 = number % 100;
    var word = 'кругов';
    if (mod10 === 1 && mod100 !== 11) word = 'круг';
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) word = 'круга';
    return number + ' ' + word;
  }

  function driverName(driver) {
    if (!driver) return 'Пилот';
    return driver.firstName + ' ' + driver.lastName;
  }

  function capitalize(value) {
    var string = String(value || '');
    return string.charAt(0).toUpperCase() + string.slice(1);
  }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).slice(0, 2);
    var result = parts.map(function (part) {
      return Array.from(part)[0] || '';
    }).join('');
    return (result || '?').toUpperCase();
  }

  function avatarHue(name) {
    var hash = 0;
    String(name || '').split('').forEach(function (character) {
      hash = (hash * 31 + character.charCodeAt(0)) % 360;
    });
    return hash;
  }

  function formatTime(date, timeZone) {
    var options = {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: timeZone || undefined
    };
    try {
      return new Intl.DateTimeFormat('ru-RU', options).format(date);
    } catch (error) {
      // Неизвестный пояс не должен ронять расписание: показываем время в системном.
      delete options.timeZone;
      return new Intl.DateTimeFormat('ru-RU', options).format(date);
    }
  }

  function formatDate(date, timeZone) {
    var options = {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: timeZone || undefined
    };
    var formatted;
    try {
      formatted = new Intl.DateTimeFormat('ru-RU', options).format(date);
    } catch (error) {
      delete options.timeZone;
      formatted = new Intl.DateTimeFormat('ru-RU', options).format(date);
    }
    return capitalize(formatted.replace(',', ''));
  }

  function formatStamp(iso) {
    if (!iso) return '';
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    var now = new Date();
    var time = formatTime(date);
    if (date.toDateString() === now.toDateString()) return 'сегодня, ' + time;
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).format(date).replace(',', '');
  }

  function getTimezoneOffsetLabel(timeZone) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone,
        timeZoneName: 'longOffset'
      }).formatToParts(new Date());
      var value = parts.filter(function (part) { return part.type === 'timeZoneName'; })[0];
      return value ? value.value.replace('GMT', 'UTC') : 'UTC';
    } catch (error) {
      return 'UTC';
    }
  }

  function formatDuration(minutes) {
    if (minutes >= 90) {
      var hours = Math.floor(minutes / 60);
      var rest = minutes % 60;
      return hours + ' ч' + (rest ? ' ' + rest + ' мин' : '');
    }
    return minutes + ' мин';
  }

  function getSessionState(session) {
    var now = Date.now();
    var start = new Date(session.start).getTime();
    var end = start + session.durationMin * 60 * 1000;
    if (now > end) return { key: 'done', label: 'Завершено' };
    if (now >= start) return { key: 'live', label: 'В эфире' };
    return { key: 'upcoming', label: 'Скоро' };
  }

  function watchedCount() {
    return currentRace().sessions.filter(function (session) {
      return currentSessions()[session.id] === true;
    }).length;
  }

  function telegramProfileUrl(handle) {
    var clean = String(handle || '').replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '');
    return clean ? 'https://t.me/' + clean : 'https://t.me/';
  }

  function shareText(friend) {
    var raceName = currentRace().nameRu;
    if (friend.status === 'watched') {
      return friend.name + ', я уже посмотрел ' + raceName + '. Разберём итоги? 🏁';
    }
    return friend.name + ', я смотрю ' + raceName + ' в лайве. Обсудим гонку? 🏎️';
  }

  function shareUrl(friend) {
    var clean = normalizeTelegram(friend.tg).replace(/^@/, '');
    var text = encodeURIComponent(shareText(friend));
    // Прямой чат с другом; Telegram подставляет текст там, где поддерживает ?text=.
    return clean ? 'https://t.me/' + clean + '?text=' + text
      : 'https://t.me/share/url?text=' + text;
  }

  function normalizeTelegram(value) {
    var clean = String(value || '').trim().replace(/\s+/g, '');
    clean = clean.replace(/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\//i, '');
    clean = clean.replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '');
    return clean ? '@' + clean.slice(0, 32) : '';
  }

  function makeId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function motionBehavior() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  }

  /* ---------------------------------------------------------------- static */

  function buildRaceOptions(filter) {
    filter = (filter || '').toLowerCase().trim();
    var selectedId = state.raceId;

    var matches = DATA.races.filter(function (race) {
      if (!filter) return true;
      var haystack = [
        'r' + race.round,
        String(race.round),
        race.nameRu,
        race.nameEn,
        race.shortRu,
        race.city,
        race.country,
        race.circuit,
        race.circuitShort,
        race.weekendLabel,
        race.format
      ].join(' ').toLowerCase();
      return haystack.indexOf(filter) >= 0;
    });

    el.racesList.innerHTML = matches.length
      ? matches.map(function (race) {
          var selected = race.id === selectedId;
          return '' +
            '<button class="race-option" type="button" role="option"' +
              ' data-race-id="' + esc(race.id) + '"' +
              ' aria-selected="' + selected + '"' +
              ' tabindex="' + (selected ? '0' : '-1') + '">' +
              '<span class="race-option__round">R' + race.round + '</span>' +
              '<span class="race-option__cc" aria-hidden="true">' + esc(race.countryCode) + '</span>' +
              '<span class="race-option__copy">' +
                '<span class="race-option__name">' + esc(race.nameRu) + '</span>' +
                '<span class="race-option__meta">' + esc(race.circuitShort) + ' · ' + esc(race.weekendLabel) + '</span>' +
              '</span>' +
              icon('check', 'race-option__check') +
            '</button>';
        }).join('')
      : '<p class="race-popover__empty">Ничего не нашлось</p>';
  }

  function renderRaceSelect() {
    var race = currentRace();
    el.raceSelectCC.textContent = race.countryCode || '';
    el.raceSelectName.textContent = race.shortRu || race.nameRu;
    el.raceSelectBtn.title = 'R' + race.round + ' · ' + race.nameRu + ' · ' + race.weekendLabel;
  }

  function raceOptionButtons() {
    return $all('[data-race-id]', el.racesList);
  }

  function positionRacePanel() {
    if (!state.raceDropdownOpen) return;

    var rect = el.raceSelectBtn.getBoundingClientRect();
    var viewportWidth = document.documentElement.clientWidth;
    var viewportHeight = window.innerHeight;

    if (rect.bottom < 0 || rect.top > viewportHeight) {
      closeRaceDropdown(false);
      return;
    }

    var width = Math.min(Math.max(rect.width + 80, 320), viewportWidth - 24);
    var left = Math.min(Math.max(12, rect.left), viewportWidth - width - 12);

    el.racePanel.style.width = Math.round(width) + 'px';
    el.racePanel.style.left = Math.round(left) + 'px';
    el.racePanel.style.top = '0px';

    var height = el.racePanel.offsetHeight;
    var top = rect.bottom + 8;
    if (top + height > viewportHeight - 12) {
      var above = rect.top - height - 8;
      top = above >= 12 ? above : Math.max(12, viewportHeight - height - 12);
    }
    el.racePanel.style.top = Math.round(top) + 'px';
  }

  function openRaceDropdown() {
    if (state.raceDropdownOpen) return;

    state.raceDropdownOpen = true;
    buildRaceOptions('');
    el.raceSearch.value = '';
    el.racePanel.hidden = false;
    el.raceSelectBtn.setAttribute('aria-expanded', 'true');
    positionRacePanel();
    el.raceSearch.focus();

    var selected = el.racesList.querySelector('[aria-selected="true"]');
    if (selected) selected.scrollIntoView({ block: 'nearest' });
  }

  function closeRaceDropdown(restoreFocus) {
    if (!state.raceDropdownOpen) return;

    state.raceDropdownOpen = false;
    el.racePanel.hidden = true;
    el.raceSelectBtn.setAttribute('aria-expanded', 'false');
    el.raceSearch.value = '';
    if (restoreFocus) el.raceSelectBtn.focus();
  }

  function toggleRaceDropdown() {
    if (state.raceDropdownOpen) closeRaceDropdown(true);
    else openRaceDropdown();
  }

  function renderTimeMode() {
    var track = state.timeMode === 'track';
    $all('.time-mode__btn').forEach(function (button) {
      var active = button.dataset.timeMode === state.timeMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    var race = currentRace();
    var userTz = getEffectiveTimezone();
    el.timeModeLabel.textContent = track ? 'Время на трассе' : 'Время в вашем поясе';
    el.tzInline.textContent = track ? race.localTimezone : userTz;
    el.timeModeHint.title = track
      ? 'Показано местное время трассы. Переключитесь на «Моё время», чтобы увидеть время браузера.'
      : 'Показано время вашего браузера. Переключитесь на «Время трассы», чтобы увидеть время на автодроме.';
  }

  function renderStatic() {
    var race = currentRace();
    el.gpRound.textContent = race.round;
    el.gpFormat.textContent = race.format;
    el.gpWeekend.textContent = race.weekendLabel;
    el.gpTitle.textContent = race.nameRu;
    el.gpNameEn.textContent = race.nameEn;
    el.gpCircuit.textContent = race.circuit;
    el.gpCountry.textContent = race.city + ', ' + race.country;
    el.predictorRound.textContent = 'R' + race.round;
    el.statLength.textContent = race.lengthKm.toFixed(3);
    el.statLaps.textContent = race.laps;
    el.statTurns.textContent = race.turns;
    el.statDistance.textContent = race.distanceKm.toFixed(1);
    el.watchedTotal.textContent = race.sessions.length;
    el.gpStageLabel.textContent = 'Сезон ' + DATA.season + ' · Этап ' + race.round;
    el.sessionList.setAttribute('aria-label', 'Сессии: ' + race.nameRu);

    var index = DATA.races.indexOf(race);
    el.prevRaceBtn.disabled = index <= 0;
    el.nextRaceBtn.disabled = index >= DATA.races.length - 1;
    el.gpRoundMark.textContent = 'R' + race.round;

    renderRaceSelect();
    renderTrack();
    renderTimeMode();
    document.title = 'F1 Paddock · ' + race.nameRu + ' · R' + race.round;
  }

  function trackData(race) {
    var data = (window.F1_TRACKS && window.F1_TRACKS[race.slug]) || {};
    return {
      image: data.image || '',
      corners: Array.isArray(data.corners) ? data.corners : [],
      note: data.note || ''
    };
  }

  function trackMetaLabel(race) {
    return race.lengthKm.toFixed(3) + ' км · ' + race.turns + ' поворотов · ' + lapsLabel(race.laps);
  }

  function renderTrack() {
    var race = currentRace();
    var track = trackData(race);
    var meta = trackMetaLabel(race);

    el.trackImage.src = track.image;
    el.trackImage.alt = 'Схема трассы ' + race.circuit + ' с номерами поворотов';
    el.trackSectionTitle.textContent = race.circuit;
    el.trackSectionMeta.textContent = meta;
    el.trackDetailsBtn.textContent = 'Карта трассы и повороты';

    if (track.corners.length) {
      var preview = track.corners.slice(0, 3).map(function (corner) {
        return '<span class="track-chip"><b>' + esc(corner.turns) + '</b>' + esc(corner.name) + '</span>';
      }).join('');
      if (track.corners.length > 3) {
        preview += '<span class="track-chip"><b>+' + (track.corners.length - 3) + '</b> ещё</span>';
      }
      el.trackNamesPreview.innerHTML = preview;
    } else {
      el.trackNamesPreview.innerHTML = '<span class="track-copy__empty">' +
        esc(track.note || 'Исторических названий нет — используйте номера на схеме.') + '</span>';
    }
  }

  function renderTrackDialog() {
    var race = currentRace();
    var track = trackData(race);
    el.trackDialogTitle.textContent = race.circuit;
    el.trackDialogMeta.textContent = trackMetaLabel(race);
    el.trackDialogImage.src = track.image;
    el.trackDialogImage.alt = 'Схема трассы ' + race.circuit + ' с номерами поворотов';

    if (track.corners.length) {
      el.trackDialogLegend.innerHTML = track.corners.map(function (corner) {
        return '<div class="track-corner">' +
          '<span class="track-corner__turn">' + esc(corner.turns) + '</span>' +
          '<span class="track-corner__name">' + esc(corner.name) + '</span>' +
        '</div>';
      }).join('');
      el.trackDialogNote.textContent = track.note ||
        'Перечислены исторические названия; повороты без имени обозначены только номерами.';
    } else {
      el.trackDialogLegend.innerHTML = '<p class="track-legend-empty">' +
        esc(track.note || 'У этого автодрома нет устоявшихся названий поворотов.') +
        '</p>';
      el.trackDialogNote.textContent = 'Номера на схеме соответствуют официальной разметке трассы.';
    }
  }

  function openTrackDialog(trigger) {
    if (!el.trackDialog) return;
    renderTrackDialog();
    state.trackFocus = trigger || el.trackVisual;
    document.body.classList.add('modal-open');
    if (typeof el.trackDialog.showModal === 'function') {
      el.trackDialog.showModal();
    } else {
      el.trackDialog.setAttribute('open', '');
    }
    el.closeTrackBtn.focus();
  }

  function closeTrackDialog() {
    if (!el.trackDialog) return;
    if (typeof el.trackDialog.close === 'function') el.trackDialog.close();
    else el.trackDialog.removeAttribute('open');
    document.body.classList.remove('modal-open');
  }

  function selectRace(raceId) {
    var race = getRace(raceId);
    if (!race) return;
    if (race.id === state.raceId) {
      renderStatic();
      return;
    }

    state.raceId = race.id;
    STORE.saveSelectedRace(race.id);
    ensureRaceSessions(race.id);
    state.predictionEditing = false;
    state.unlockPrompted = false;

    renderStatic();
    renderSessions();
    renderProgress();
    renderResults();
    renderStatus();
    fillPredictionSelects(null);
    renderPrediction();
    renderFriends();
    renderTimeMode();
    /* Прогнозы друзей привязаны к этапу — на новом круге подтягиваем свои. */
    padPull().then(function () {
      renderFriends();
    });
    toast('Этап сезона: ' + race.nameRu + '.', 'info', { icon: 'flag', duration: 2800 });
  }

  function setTimeMode(mode) {
    if (mode !== 'local' && mode !== 'track') return;
    if (mode === state.timeMode) return;
    state.timeMode = mode;
    STORE.savePrefs({ timeMode: mode });
    renderTimeMode();
    renderSessions();
  }

  function getEffectiveTimezone() {
    // Return user-selected timezone if set, otherwise browser default
    return state.userTimezone || USER_TIMEZONE;
  }

  // Нативный select дублирует чип в шапке на ширинах ≤1180 px, где чип скрыт.
  function buildTimezoneSelect() {
    if (!el.tzSelect) return;
    var current = getEffectiveTimezone();
    var options = TIMEZONE_OPTIONS.slice();
    var known = options.some(function (option) { return option.value === current; });
    if (!known) {
      options.unshift({
        value: current,
        label: getTimezoneOffsetLabel(current),
        cities: current
      });
    }
    el.tzSelect.innerHTML = options.map(function (option) {
      return '<option value="' + esc(option.value) + '">' +
        esc(getTimezoneOffsetLabel(option.value) + ' — ' + option.cities) +
        '</option>';
    }).join('');
    el.tzSelect.value = current;
  }

  function renderTimezone() {
    var tz = getEffectiveTimezone();
    var offset = getTimezoneOffsetLabel(tz);
    el.tzLabel.textContent = tz + ' · ' + offset;
    el.tzChip.title = 'Выбранный часовой пояс: ' + tz + ' (' + offset + ')';
    el.tzInline.textContent = tz;
    if (el.tzSelect) {
      var hasValue = false;
      for (var index = 0; index < el.tzSelect.options.length; index += 1) {
        if (el.tzSelect.options[index].value === tz) {
          hasValue = true;
          break;
        }
      }
      if (!hasValue) buildTimezoneSelect();
      el.tzSelect.value = tz;
    }
  }

  function buildTimezoneOptions(filter) {
    filter = (filter || '').toLowerCase().trim();
    var tz = getEffectiveTimezone();

    el.tzListbox.innerHTML = TIMEZONE_OPTIONS
      .filter(function (option) {
        if (!filter) return true;
        var searchText = (option.value + ' ' + option.label + ' ' + getTimezoneOffsetLabel(option.value) + ' ' + option.cities).toLowerCase();
        return searchText.indexOf(filter) >= 0;
      })
      .map(function (option) {
        var selected = option.value === tz;
        var offsetLabel = getTimezoneOffsetLabel(option.value);
        return '' +
          '<button class="tz-dropdown__option' + (selected ? ' is-selected' : '') + '"' +
            ' role="option"' +
            ' data-tz-value="' + esc(option.value) + '"' +
            ' aria-selected="' + selected + '"' +
            ' tabindex="' + (selected ? '0' : '-1') + '">' +
            '<span class="tz-dropdown__option__label">' + esc(offsetLabel) + (option.cities ? ' — ' + esc(option.cities) : '') + '</span>' +
            '<span class="tz-dropdown__option__offset">' + esc(offsetLabel) + '</span>' +
          '</button>';
      })
      .join('');
  }

  function toggleTimezoneDropdown() {
    if (state.tzDropdownOpen) {
      closeTimezoneDropdown();
    } else {
      openTimezoneDropdown();
    }
  }

  function openTimezoneDropdown() {
    state.tzDropdownOpen = true;
    el.tzDropdown.setAttribute('aria-expanded', 'true');
    el.tzPanel.hidden = false;
    el.tzChip.setAttribute('aria-expanded', 'true');
    buildTimezoneOptions('');
    el.tzSearch.value = '';
    el.tzSearch.focus();

    // Focus the selected option
    var selected = el.tzListbox.querySelector('[aria-selected="true"]');
    if (selected) selected.focus();
  }

  function closeTimezoneDropdown() {
    state.tzDropdownOpen = false;
    el.tzDropdown.setAttribute('aria-expanded', 'false');
    el.tzPanel.hidden = true;
    el.tzChip.setAttribute('aria-expanded', 'false');
    el.tzSearch.value = '';
  }

  function filterTimezoneOptions(filter) {
    buildTimezoneOptions(filter);
    // Focus first visible option
    var first = el.tzListbox.querySelector('[data-tz-value]');
    if (first) first.focus();
  }

  function selectTimezone(tzValue) {
    if (!tzValue) return;

    state.userTimezone = tzValue;
    STORE.savePrefs({ timeMode: state.timeMode, userTimezone: tzValue });
    renderTimezone();
    renderSessions();
    renderTimeMode();
    closeTimezoneDropdown();
    toast('Часовой пояс изменён на ' + getTimezoneOffsetLabel(tzValue) + '.', 'success', { icon: 'globe' });
  }

  function applyTeam(teamId) {
    var team = getTeam(teamId);
    document.documentElement.setAttribute('data-team', team.id);
    el.profileTeamName.textContent = team.name;
    el.profileTeam.style.setProperty('--team-color', team.accent);
    el.profileTeam.title = team.fullName;
    if (el.accountTeam) {
      el.accountTeam.style.setProperty('--team-color', team.accent);
      el.accountTeam.title = team.fullName;
    }
    if (el.accountTeamName) el.accountTeamName.textContent = team.name;
  }

  function isSignedIn(profile) {
    var current = profile || state.profile;
    return Boolean(current && current.telegram && current.authMethod === 'email');
  }

  function resolvedTheme() {
    if (state.theme === 'light' || state.theme === 'dark') return state.theme;
    return systemThemeQuery && systemThemeQuery.matches ? 'light' : 'dark';
  }

  function renderTheme() {
    var light = resolvedTheme() === 'light';
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    if (el.themeToggle) {
      el.themeToggle.setAttribute('aria-pressed', String(light));
      var label = light ? 'Включить тёмную тему' : 'Включить светлую тему';
      el.themeToggle.setAttribute('aria-label', label);
      el.themeToggle.title = label;
    }
    var meta = document.getElementById('themeColor');
    if (meta) meta.setAttribute('content', light ? '#F4F3F0' : '#0F1117');
  }

  function toggleTheme() {
    // Первое ручное переключение фиксирует явный выбор и отключает следование системе.
    state.theme = resolvedTheme() === 'light' ? 'dark' : 'light';
    STORE.savePrefs({ theme: state.theme });
    renderTheme();
  }

  function initSystemThemeListener() {
    if (!systemThemeQuery) return;
    var onChange = function () {
      if (state.theme === null) renderTheme();
    };
    if (typeof systemThemeQuery.addEventListener === 'function') {
      systemThemeQuery.addEventListener('change', onChange);
    } else if (typeof systemThemeQuery.addListener === 'function') {
      systemThemeQuery.addListener(onChange);
    }
  }

  function renderProfile() {
    var profile = state.profile;
    var team = getTeam(profile.team);
    var signedIn = isSignedIn(profile);

    el.profileButton.dataset.state = signedIn ? 'auth' : 'guest';
    el.profileGuest.hidden = signedIn;
    el.profileAccountChip.hidden = !signedIn;

    el.profileName.textContent = profile.name;
    el.profileAvatar.textContent = initials(profile.name);
    el.profileTg.textContent = signedIn ? profile.telegram : '';
    el.profileButton.setAttribute('aria-label', signedIn
      ? 'Профиль: ' + profile.name + ', ' + team.name + ', ' + profile.telegram
      : 'Войти по e-mail');
    el.profileActionLabel.textContent = signedIn ? 'Изменить профиль:' : 'Войти по e-mail';

    if (el.accountAvatar) el.accountAvatar.textContent = initials(profile.name);
    if (el.accountName) el.accountName.textContent = profile.name;
    if (el.logoutBtn) el.logoutBtn.hidden = !signedIn && !state.needsProfile;

    applyTeam(team.id);
  }

  /* ----------------------------------------------------------------- cloud */

  function cloudEnabled() {
    return Boolean(CLOUD && CLOUD.getStatus().enabled);
  }

  function cloudStatus() {
    if (CLOUD && typeof CLOUD.getStatus === 'function') return CLOUD.getStatus();
    return {
      enabled: false,
      ready: true,
      signedIn: false,
      hasSession: false,
      needsProfile: false,
      online: true,
      syncing: false,
      email: '',
      error: null
    };
  }

  function renderCloudStatus() {
    if (!el.cloudPill) return;
    var status = cloudStatus();
    state.cloud = status;
    state.cloudEmail = status.email || '';

    var view = {
      state: 'local',
      label: 'Локально',
      title: 'Облако не настроено: данные хранятся только в этом браузере.'
    };

    if (status.enabled) {
      if (!status.ready) {
        view = { state: 'loading', label: 'Облако…', title: 'Подключаем облако Supabase.' };
      } else if (status.needsProfile) {
        view = { state: 'ready', label: 'Профиль', title: 'E-mail подтверждён. Завершите профиль, чтобы включить синхронизацию.' };
      } else if (!status.signedIn) {
        view = { state: 'ready', label: 'Локально', title: 'Войдите по e-mail, чтобы синхронизировать данные с облаком.' };
      } else if (status.syncing) {
        view = { state: 'syncing', label: 'Синхронизация…', title: 'Сохраняем изменения в Supabase.' };
      } else if (!status.online) {
        view = { state: 'offline', label: 'Офлайн', title: 'Нет сети: изменения ждут отправки в облако.' };
      } else if (status.error) {
        view = { state: 'error', label: 'Ошибка облака', title: 'Не удалось синхронизировать: ' + status.error };
      } else {
        view = { state: 'synced', label: 'Облако', title: 'Профиль и прогнозы синхронизированы с Supabase.' };
      }
    }

    el.cloudPill.dataset.state = view.state;
    el.cloudLabel.textContent = view.label;
    el.cloudPill.title = view.title;

    if (el.welcomeEmailBtn) el.welcomeEmailBtn.hidden = !status.enabled;
  }

  function normalizeEmail(value) {
    var email = String(value || '').trim().toLowerCase();
    if (!email || email.length > 254) return '';
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : '';
  }

  function setBusy(button, busy) {
    if (!button) return;
    button.disabled = Boolean(busy);
    if (busy) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }

  function refreshFromStore() {
    state.profile = STORE.loadProfile();
    state.status = STORE.loadStatus();
    state.sessions = STORE.loadSessions();
    state.friends = STORE.loadFriends();
    state.predictions = STORE.loadPredictions();
    var prefs = STORE.loadPrefs();
    state.timeMode = prefs.timeMode;
    state.userTimezone = prefs.userTimezone;
    state.theme = prefs.theme;
    var selectedRace = STORE.loadSelectedRace();
    if (selectedRace) state.raceId = selectedRace;
    ensureRaceSessions(state.raceId);
    state.predictionEditing = false;
  }

  function renderFromStore() {
    applyTeam(state.profile.team);
    renderTheme();
    renderProfile();
    syncAuthStepWithProfile();
    renderStatic();
    renderTimezone();
    renderStatus();
    renderSessions();
    renderProgress();
    renderResults();
    fillPredictionSelects(null);
    renderPrediction();
    renderFriends();
    renderCloudStatus();
  }

  function handleCloudChange(status, reason) {
    state.cloud = status;
    state.cloudEmail = status.email || '';

    if (reason === 'pulled' || reason === 'auth') {
      if (reason === 'auth') {
        state.needsProfile = false;
        state.authEmail = status.email || state.authEmail || '';
      }
      refreshFromStore();
      renderFromStore();
      padRefreshIdentity();

      // Magic link приходит без открытой модалки. OTP-сценарий
      // завершает handleCodeSubmit, поэтому здесь его не трогаем.
      if (reason === 'auth' && el.profileModal.hidden) {
        toast('Вы вошли: ' + (status.email || state.profile.telegram) + '.', 'success', { icon: 'user' });
      }
      return;
    }

    if (reason === 'password-recovery') {
      /* Возврат по ссылке восстановления: профиль уже подтверждён, осталось
         задать новый пароль — открываем профиль и форму пароля. */
      refreshFromStore();
      renderFromStore();
      openProfileModal('edit');
      goToAuthStep('profile');
      togglePasswordForm();
      window.setTimeout(function () {
        if (el.newPasswordInput) el.newPasswordInput.focus();
      }, 80);
      toast('Ссылка для восстановления принята. Задайте новый пароль.', 'info', { icon: 'lock' });
      return;
    }

    if (reason === 'needs-profile') {
      state.needsProfile = true;
      state.authEmail = status.email || state.authEmail || '';
      refreshFromStore();
      renderFromStore();

      // Magic link без записи в profiles: сразу открываем шаг профиля.
      if (el.profileModal.hidden) {
        openProfileModal('onboarding');
        state.selectedTeam = state.profile.team;
        goToAuthStep('profile');
        toast('E-mail подтверждён. Заполните профиль, чтобы включить синхронизацию.', 'info', { icon: 'user' });
      }
      return;
    }

    if (reason === 'signed-out') {
      state.needsProfile = false;
      state.authEmail = '';
      if (isSignedIn()) state.profile = STORE.logoutProfile();
      refreshFromStore();
      renderFromStore();
      padRefreshIdentity();
      return;
    }

    renderCloudStatus();
  }

  function renderSessions() {
    var race = currentRace();
    var watchedMap = ensureRaceSessions(race.id);
    var trackMode = state.timeMode === 'track';
    var userTz = getEffectiveTimezone();
    var primaryZone = trackMode ? race.localTimezone : userTz;
    var secondaryZone = trackMode ? userTz : race.localTimezone;
    var secondaryLabel = trackMode ? 'у вас' : 'на трассе';

    el.sessionList.innerHTML = race.sessions.map(function (session) {
      var watched = watchedMap[session.id] === true;
      var sessionState = getSessionState(session);
      var start = new Date(session.start);
      var end = new Date(start.getTime() + session.durationMin * 60 * 1000);
      var secondaryTime = formatTime(start, secondaryZone);
      var stateBadge = sessionState.key === 'live'
        ? '<span class="session-state state--live"><i class="pulse-dot" aria-hidden="true"></i>В эфире</span>'
        : '<span class="session-state state--' + sessionState.key + '">' + sessionState.label + '</span>';
      var subtitle = session.subtitle ? esc(session.subtitle) + ' · ' : '';

      return '' +
        '<li class="session' + (watched ? ' is-watched' : '') + '" data-session-id="' + session.id + '" data-state="' + sessionState.key + '">' +
          '<span class="session__code" aria-hidden="true">' + esc(session.code) + '</span>' +
          '<div class="session__main">' +
            '<div class="session__title-row">' +
              '<h3 class="session__name">' + esc(session.name) + '</h3>' +
              stateBadge +
            '</div>' +
            '<p class="session__sub">' + subtitle + formatDuration(session.durationMin) + '</p>' +
          '</div>' +
          '<div class="session__when">' +
            '<span class="session__date">' + esc(formatDate(start, primaryZone)) + '</span>' +
            '<span class="session__time">' + formatTime(start, primaryZone) + '–' + formatTime(end, primaryZone) + '</span>' +
          '</div>' +
          '<div class="session__track">' +
            '<span class="session__track-label">' + secondaryLabel + '</span>' +
            '<span class="session__track-time">' + secondaryTime + '</span>' +
          '</div>' +
          '<label class="session__toggle">' +
            '<input class="session__checkbox" type="checkbox" data-session-toggle="' + session.id + '"' + (watched ? ' checked' : '') + ' aria-label="Посмотрел: ' + esc(session.name) + '">' +
            '<span class="checkbox" aria-hidden="true">' + icon('check') + '</span>' +
            '<span class="session__toggle-text">Посмотрел</span>' +
          '</label>' +
        '</li>';
    }).join('');
  }

  /* ------------------------------------------------------ calendar (.ics) */

  var ICS_LINE_LIMIT = 73;

  function icsEscape(value) {
    return String(value == null ? '' : value)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function icsStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  // RFC 5545 §3.1: fold long lines at ~73 octets without splitting a
  // multi-byte character; every continuation line starts with one space.
  function icsFold(line) {
    var encoder = new TextEncoder();
    if (encoder.encode(line).length <= ICS_LINE_LIMIT) return line;

    var parts = [];
    var current = '';
    var size = 0;

    Array.from(line).forEach(function (character) {
      var characterSize = encoder.encode(character).length;
      if (size + characterSize > ICS_LINE_LIMIT) {
        parts.push(current);
        current = ' ' + character;
        size = 1 + characterSize;
      } else {
        current += character;
        size += characterSize;
      }
    });
    parts.push(current);

    return parts.join('\r\n');
  }

  function buildRaceIcs(race) {
    var stamp = icsStamp(new Date());
    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//F1 Paddock//RU',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:' + icsEscape('F1 · ' + race.nameRu),
      'X-WR-TIMEZONE:UTC'
    ];

    race.sessions.forEach(function (session) {
      var start = new Date(session.start);
      var end = new Date(start.getTime() + session.durationMin * 60 * 1000);

      lines.push(
        'BEGIN:VEVENT',
        'UID:f1-' + race.id + '-' + session.id + '@f1-paddock.local',
        'DTSTAMP:' + stamp,
        'DTSTART:' + icsStamp(start),
        'DTEND:' + icsStamp(end),
        'SUMMARY:' + icsEscape(race.nameRu + ' · ' + session.name),
        'LOCATION:' + icsEscape(race.circuit + ', ' + race.city),
        'DESCRIPTION:' + icsEscape(session.name + ' (' + session.code + ') · ' + race.nameEn + ' · ' + race.circuit),
        'CATEGORIES:Formula 1',
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      );
    });

    lines.push('END:VCALENDAR');

    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  function downloadRaceIcs() {
    var race = currentRace();
    var blob = new Blob([buildRaceIcs(race)], { type: 'text/calendar;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');

    link.href = url;
    link.download = 'f1-2026-' + race.slug + '.ics';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);

    toast('Расписание этапа сохранено в .ics', 'success', { icon: 'calendar' });
  }

  function refreshSessionStates() {
    currentRace().sessions.forEach(function (session) {
      var row = el.sessionList.querySelector('[data-session-id="' + session.id + '"]');
      if (!row) return;
      var sessionState = getSessionState(session);
      row.setAttribute('data-state', sessionState.key);
      var badge = row.querySelector('.session-state');
      if (!badge) return;
      if (sessionState.key === 'live') {
        badge.className = 'session-state state--live';
        badge.innerHTML = '<i class="pulse-dot" aria-hidden="true"></i>В эфире';
      } else {
        badge.className = 'session-state state--' + sessionState.key;
        badge.textContent = sessionState.label;
      }
    });
  }

  function renderProgress() {
    var race = currentRace();
    var total = race.sessions.length;
    var count = watchedCount();
    var remaining = total - count;

    el.watchedCount.textContent = count;
    el.progressBar.setAttribute('aria-valuemax', String(total));
    el.progressBar.setAttribute('aria-valuenow', String(count));
    var watchedMap = currentSessions();
    el.progressBar.innerHTML = race.sessions.map(function (session) {
      return '<span class="progress__segment' + (watchedMap[session.id] === true ? ' is-filled' : '') + '"></span>';
    }).join('');

    if (count === total) {
      el.progressHint.textContent = 'Уикенд закрыт — можно обсуждать.';
    } else if (count === 0) {
      el.progressHint.textContent = 'Пока ничего не отмечено.';
    } else if (remaining === 1) {
      el.progressHint.textContent = 'Осталась одна сессия.';
    } else {
      el.progressHint.textContent = 'Осталось ' + remaining + ' из ' + total + ' сессий.';
    }

    renderMarkAllButton(count, total);
  }

  // «Отметить все» работает как переключатель: пока отмечены не все сессии
  // этапа, кнопка помечает оставшиеся; когда отмечены все — снимает отметки,
  // чтобы случайный клик можно было быстро откатить.
  function renderMarkAllButton(count, total) {
    if (!el.markAllSessionsBtn) return;
    var allWatched = count === total && total > 0;
    el.markAllSessionsBtn.innerHTML = (allWatched ? icon('undo') : icon('check')) +
      '<span>' + (allWatched ? 'Снять отметки' : 'Отметить все') + '</span>';
    el.markAllSessionsBtn.dataset.state = allWatched ? 'clear' : 'mark';
    el.markAllSessionsBtn.title = allWatched
      ? 'Снять отметки со всех сессий этапа'
      : 'Отметить все сессии этапа как просмотренные';
    el.markAllSessionsBtn.disabled = total === 0;
  }

  // Массовая отметка сессий этапа: прогресс, форма прогноза, localStorage
  // и облачная очередь обновляются тем же путём, что и одиночный чекбокс.
  function setAllSessionsWatched(watched) {
    var race = currentRace();
    var total = race.sessions.length;
    var watchedMap = ensureRaceSessions(race.id);

    race.sessions.forEach(function (session) {
      watchedMap[session.id] = watched;
    });
    state.sessions = STORE.saveSessions(state.sessions);
    state.unlockPrompted = false;

    renderSessions();
    renderProgress();
    renderResults();
    renderStatus();
    renderFriends();
    renderPrediction();

    if (!watched) {
      toast('Отметки сессий сняты.', 'info', { icon: 'refresh', duration: 2600 });
      return;
    }

    toast('Все ' + total + ' сессий этапа отмечены как просмотренные.', 'success', { icon: 'check' });

    if (state.status.mode === 'recording' && !state.unlockPrompted) {
      state.unlockPrompted = true;
      toast('Открыть итоги этапа?', 'info', {
        icon: 'shield',
        duration: 8000,
        action: {
          label: 'Открыть',
          onClick: function () { setStatus('watched'); }
        }
      });
    }
  }

  function renderResults() {
    var race = currentRace();
    var show = hasOfficialResults(race);
    el.resultsPanel.hidden = !show;
    el.resultsPanel.classList.toggle('has-results', show);
    el.resultsPanel.classList.remove('is-pending');

    if (!show) {
      el.resultsBody.innerHTML = '';
      updateResultsMask();
      return;
    }

    var podium = race.results.slice().sort(function (a, b) {
      return a.position - b.position;
    });

    var rows = podium.map(function (entry) {
      var driver = getDriver(entry.driverId);
      if (!driver) return '';
      var team = getTeam(driver.teamId);
      return '' +
        '<div class="podium__row" data-position="' + entry.position + '">' +
          '<span class="podium__pos">P' + entry.position + '</span>' +
          '<span class="podium__driver">' +
            '<strong>' + esc(driverName(driver)) + '</strong>' +
            '<small>' + esc(team.name) + ' · <span class="driver-num">#' + esc(driver.number) + '</span></small>' +
          '</span>' +
          '<span class="podium__result">' + esc(entry.gap) + '</span>' +
        '</div>';
    }).join('');

    el.resultsBody.innerHTML = '<div class="podium">' + rows + '</div>' +
      '<p class="results__source">Официальный результат · Formula 1</p>';
    updateResultsMask();
  }

  function updateResultsMask() {
    var race = currentRace();
    var show = !el.resultsPanel.hidden && hasOfficialResults(race);
    var watched = raceWatched(race);
    var masked = show && (!watched || state.status.mode === 'recording');

    el.resultsPanel.classList.toggle('is-masked', masked);
    el.resultsPanel.dataset.masked = String(masked);

    try {
      el.resultsBody.inert = masked;
    } catch (error) {
      /* inert не критичен для работы */
    }
    if (masked) el.resultsBody.setAttribute('aria-hidden', 'true');
    else el.resultsBody.removeAttribute('aria-hidden');

    if (!show) return;

    if (!watched) {
      el.resultsVeilTitle.textContent = 'Гонка не отмечена';
      el.resultsVeilText.textContent = 'Отметьте гонку, чтобы открыть подиум.';
      el.revealResultsBtn.hidden = false;
      el.revealResultsBtn.textContent = 'Я посмотрел';
      el.revealResultsBtn.dataset.resultsAction = 'mark-watched';
    } else if (state.status.mode === 'recording') {
      el.resultsVeilTitle.textContent = 'Итоги скрыты';
      el.resultsVeilText.textContent = 'Режим «Без спойлеров» ещё включён.';
      el.revealResultsBtn.hidden = false;
      el.revealResultsBtn.textContent = 'Открыть итоги';
      el.revealResultsBtn.dataset.resultsAction = 'open';
    } else {
      el.revealResultsBtn.hidden = true;
    }
  }

  function renderStatus() {
    var mode = state.status.mode;
    var meta = STATUS_META[mode] || STATUS_META.recording;

    document.documentElement.setAttribute('data-spoiler', mode);

    $all('.segmented__btn', el.statusControl).forEach(function (button) {
      var active = button.dataset.mode === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', String(active));
      button.tabIndex = active ? 0 : -1;
    });

    el.statusControl.dataset.mode = mode;
    el.shieldBadge.dataset.mode = mode;
    /* Бейдж собран из двух узлов: точка-сигнал светофора и подпись,
       поэтому текст обновляем отдельно от индикатора. */
    if (el.shieldBadgeLabel) el.shieldBadgeLabel.textContent = meta.badge;
    el.shieldBadge.title = 'Текущий статус: ' + meta.title;
    el.headerShield.dataset.mode = mode;
    el.headerShieldText.textContent = meta.header;
    el.headerShield.title = 'Spoiler Shield: ' + meta.title;
    el.shieldDetail.dataset.mode = mode;
    el.shieldDetailEmoji.textContent = meta.emoji;
    el.shieldDetailTitle.textContent = meta.title;

    var race = currentRace();
    var finished = raceFinished(race);
    var watched = raceWatched(race);
    var detailText = meta.text;
    if (!finished) {
      detailText = 'Гонка ещё впереди. Результаты появятся только после финиша.';
    } else if (!watched) {
      detailText = mode === 'recording'
        ? 'Результаты скрыты: гонка ещё не отмечена просмотренной.'
        : 'Отметьте гонку просмотренной, чтобы открыть официальный подиум.';
    } else if (mode === 'recording') {
      detailText = 'Гонка отмечена, но Spoiler Shield всё ещё скрывает итоги.';
    }
    el.shieldDetailText.textContent = detailText;

    if (state.status.updatedAt) {
      el.statusUpdatedAt.textContent = formatStamp(state.status.updatedAt);
      el.statusUpdatedAt.dateTime = state.status.updatedAt;
      el.statusUpdatedAt.title = 'Статус сохранён: ' + state.status.updatedAt;
    } else {
      el.statusUpdatedAt.textContent = 'только что';
      el.statusUpdatedAt.removeAttribute('datetime');
    }

    updateResultsMask();
  }

  function setStatus(mode) {
    if (!STATUS_META[mode]) return;
    if (mode === state.status.mode) return;

    state.status = STORE.saveStatus(mode);
    state.unlockPrompted = false;
    renderStatus();
    renderFriends();
    padPublishProfile();

    var meta = STATUS_META[mode];
    toast(meta.toast, meta.tone, { icon: mode === 'recording' ? 'shield' : 'check' });
  }

  /* ------------------------------------------------------------------ API */

  function apiTimeoutSeconds() {
    return Math.round((window.F1_API_TIMEOUT_MS || 9000) / 1000);
  }

  function updateSourceUI() {
    var api = state.api;
    var stateName = api.status;
    var label = 'Синхронизация…';
    var title = 'Проверяем доступность Jolpica API';

    if (stateName === 'api') {
      label = 'Jolpica API';
      title = 'Источник: Jolpica API · сезон ' + api.season + ', раунд ' + api.round;
    } else if (stateName === 'offline') {
      label = 'Офлайн';
      title = 'Нет сети — используется встроенный снимок данных';
    } else if (stateName === 'fallback') {
      label = 'Локальный кэш';
      title = api.error === 'timeout'
        ? 'Jolpica API не ответила за ' + apiTimeoutSeconds() + ' секунд — используется локальный снимок'
        : 'Jolpica API недоступна — используется локальный снимок';
    } else if (api.manual) {
      label = 'Обновление…';
      title = 'Запрашиваем свежие данные у Jolpica API';
    }

    /* Капсула источника убрана из шапки, поэтому состояние пробы API
       показываем в подвале — информация не теряется, а шапка остаётся
       чистой. */
    if (el.footerSourceLabel) el.footerSourceLabel.textContent = label;
    if (!el.sourcePill) return;
    el.sourcePill.dataset.state = stateName;
    el.sourceLabel.textContent = label;
    el.sourcePill.title = title;
  }

  var apiRequest = null;
  var apiSequence = 0;

  function abortApiRequest() {
    if (!apiRequest) return;
    var request = apiRequest;
    apiRequest = null;
    window.clearTimeout(request.timer);
    window.clearTimeout(request.watchdog);
    try {
      request.controller.abort();
    } catch (error) {
      /* transport already settled */
    }
    // Transports normally reject on abort; if they silently ignore it, settle
    // the UI state anyway so the header cannot stay on «Синхронизация…».
    if (typeof request.finish === 'function') {
      request.finish(fallbackApiState(request.manual, 'timeout'), null);
    }
    if (typeof request.resolve === 'function') request.resolve(null);
  }

  function fallbackApiState(manual, error) {
    return {
      status: navigator.onLine === false ? 'offline' : 'fallback',
      manual: Boolean(manual),
      season: null,
      round: null,
      error: error
    };
  }

  function fetchJson(url) {
    return fetch(url, {
      mode: 'cors',
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .catch(function () { return null; });
  }

  // Гонка считается прошедшей, если её сессия race уже стартовала.
  function raceAlreadyStarted(race) {
    var sessions = race.sessions || [];
    for (var i = 0; i < sessions.length; i++) {
      if (sessions[i].id !== 'race') continue;
      var start = Date.parse(sessions[i].start);
      if (!isNaN(start)) return start < Date.now();
    }
    return false;
  }

  // Базовый endpoint отдаёт максимум 5 гонок за сезон, поэтому протоколы
  // догружаются по кругу для этапов без локального подиума.
  function fetchApiResults() {
    var tasks = [fetchJson(window.F1_API_RESULTS_URL)];
    var season = DATA.season || '2026';
    DATA.races.forEach(function (race) {
      if (race.results && race.results.length) return;
      if (!raceAlreadyStarted(race)) return;
      tasks.push(fetchJson(window.F1_API_ROUND_RESULTS_BASE + '/' + season + '/' + race.round + '/results.json?limit=100'));
    });
    return Promise.all(tasks).then(function (payloads) {
      var applied = false;
      payloads.forEach(function (payload) {
        if (applyApiResults(payload)) applied = true;
      });
      return applied;
    });
  }

  function apiDriverId(apiId) {
    if (!apiId) return null;
    var raw = String(apiId).toLowerCase();
    var parts = raw.split('_');
    var last = parts[parts.length - 1];
    if (DRIVER_BY_ID[last]) return last;
    if (DRIVER_BY_ID[raw]) return raw;
    return null;
  }

  // Заполняет подиум только у этапов, где его ещё нет: статический снимок
  // с официальными результатами не перезаписывается.
  function applyApiResults(payload) {
    var apiRaces = payload && payload.MRData && payload.MRData.RaceTable && payload.MRData.RaceTable.Races;
    if (!Array.isArray(apiRaces)) return false;
    var applied = false;
    apiRaces.forEach(function (apiRace) {
      if (!apiRace || !Array.isArray(apiRace.Results) || !apiRace.Results.length) return;
      var round = Number(apiRace.round);
      var target = null;
      for (var i = 0; i < DATA.races.length; i++) {
        if (DATA.races[i].round === round) { target = DATA.races[i]; break; }
      }
      if (!target || (target.results && target.results.length)) return;
      var podium = [];
      apiRace.Results.forEach(function (entry) {
        var id = apiDriverId(entry.Driver && entry.Driver.driverId);
        if (!id) return;
        podium.push({
          position: Number(entry.position),
          driverId: id,
          gap: entry.Time && entry.Time.time ? entry.Time.time : ''
        });
      });
      if (podium.length < 3) return;
      podium.sort(function (a, b) { return a.position - b.position; });
      target.results = podium.slice(0, 3);
      target.apiResults = true;
      applied = true;
    });
    return applied;
  }

  function syncApi(manual) {
    var timeoutMs = window.F1_API_TIMEOUT_MS || 9000;
    abortApiRequest();

    var controller = new AbortController();
    var request = {
      controller: controller,
      timer: null,
      watchdog: null,
      done: false,
      seq: ++apiSequence,
      manual: Boolean(manual),
      resolve: null,
      finish: null
    };
    apiRequest = request;

    // Resolved by finish() even when the transport never settles, so callers
    // (the «Обновить данные» button) always get their cleanup callback.
    var settled = new Promise(function (resolve) {
      request.resolve = resolve;
    });

    state.api = {
      status: 'loading',
      manual: Boolean(manual),
      season: null,
      round: null,
      error: null
    };
    updateSourceUI();

    function finish(nextState, toastKind) {
      if (request.done || request.seq !== apiSequence) return;
      request.done = true;
      window.clearTimeout(request.timer);
      window.clearTimeout(request.watchdog);
      if (apiRequest === request) apiRequest = null;
      state.api = nextState;
      updateSourceUI();
      if (typeof request.resolve === 'function') request.resolve(nextState);
      if (!manual || !toastKind) return;
      if (toastKind === 'success') {
        toast('Jolpica API ответила: сезон ' + nextState.season + ', раунд ' + nextState.round + '.', 'success', { icon: 'globe' });
      } else {
        toast(
          toastKind === 'timeout'
            ? 'Jolpica не ответила за ' + apiTimeoutSeconds() + ' секунд. Работаем на локальном кэше.'
            : 'Jolpica недоступна. Работаем на локальном кэше.',
          'warn',
          { icon: 'info' }
        );
      }
    }

    request.finish = finish;

    request.timer = window.setTimeout(function () {
      try {
        controller.abort();
      } catch (error) {
        /* ignore */
      }
    }, timeoutMs);

    // Watchdog: even if the transport never settles (blocked proxy, throttled tab),
    // the header must leave «Синхронизация…» and fall back to the local snapshot.
    request.watchdog = window.setTimeout(function () {
      finish(fallbackApiState(manual, 'timeout'), 'timeout');
      try {
        controller.abort();
      } catch (error) {
        /* ignore */
      }
    }, timeoutMs + 1000);

    fetch(window.F1_API_URL, {
      signal: controller.signal,
      mode: 'cors',
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(function (payload) {
        var races = payload && payload.MRData && payload.MRData.RaceTable && payload.MRData.RaceTable.Races;
        if (!Array.isArray(races) || !races.length) {
          throw new Error('Пустой ответ API');
        }
        var race = races[0];
        return fetchApiResults().then(function (applied) {
          if (applied) {
            renderResults();
            renderStatus();
          }
          finish({
            status: 'api',
            manual: Boolean(manual),
            season: race.season || DATA.season,
            round: race.round || currentRace().round,
            error: null
          }, 'success');
        });
      })
      .catch(function (error) {
        var timedOut = Boolean(error && error.name === 'AbortError');
        finish(fallbackApiState(manual, timedOut ? 'timeout' : 'network'), timedOut ? 'timeout' : 'network');
      });

    return settled;
  }

  /* -------------------------------------------------------------- profile */

  function renderTeamGrid() {
    el.teamGrid.innerHTML = DATA.teams.map(function (team) {
      var selected = team.id === state.selectedTeam;
      return '' +
        '<button type="button" class="team-option' + (selected ? ' is-selected' : '') + '"' +
          ' data-team-option="' + team.id + '"' +
          ' aria-pressed="' + selected + '"' +
          ' style="--team-color:' + team.accent + ';--team-color-2:' + team.accent2 + ';--team-ink:' + team.ink + '">' +
          '<span class="team-option__swatch" aria-hidden="true"></span>' +
          '<span class="team-option__name">' + esc(team.name) + '</span>' +
          '<span class="team-option__check" aria-hidden="true">' + icon('check') + '</span>' +
        '</button>';
    }).join('');
  }

  function setPageInert(isInert) {
    ['.site-header', 'main', '.site-footer', '.skip-link'].forEach(function (selector) {
      var node = $(selector);
      if (node) node.inert = isInert;
    });
  }

  function resetAuthForms() {
    state.authEmail = '';
    state.authMode = 'signin';

    [el.emailInput, el.emailPasswordInput, el.codeInput, el.profileHandleInput, el.profileNameInput, el.newPasswordInput, el.repeatPasswordInput].forEach(function (input) {
      if (!input) return;
      input.value = '';
      input.classList.remove('is-invalid');
      input.setAttribute('aria-invalid', 'false');
    });

    [el.emailError, el.emailPasswordError, el.codeError, el.profileHandleError, el.profileNameError, el.newPasswordError, el.repeatPasswordError].forEach(function (node) {
      if (!node) return;
      node.hidden = true;
      node.textContent = '';
    });

    collapsePasswordForm();
  }

  function setFieldError(input, errorNode, message) {
    if (errorNode) {
      errorNode.textContent = message;
      errorNode.hidden = false;
    }
    if (input) {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  }

  function clearFieldError(input, errorNode) {
    if (errorNode) {
      errorNode.hidden = true;
      errorNode.textContent = '';
    }
    if (input) {
      input.classList.remove('is-invalid');
      input.setAttribute('aria-invalid', 'false');
    }
  }

  function authStepCopy(step) {
    var firstRunProfile = state.needsProfile;

    if (step === 'welcome') {
      return {
        title: 'Вход в паддок',
        desc: 'Войдите по e-mail и паролю, создайте аккаунт или запросите ссылку без пароля. Или продолжите как гость — данные останутся в браузере.'
      };
    }
    if (step === 'email') {
      return {
        title: state.authMode === 'signup' ? 'Создать аккаунт' : 'Ваш e-mail',
        desc: state.authMode === 'signup'
          ? 'Задайте e-mail и пароль. Если в Supabase включено подтверждение почты, пришлём письмо со ссылкой.'
          : 'Войдите с паролем. Если пароль забыт или не задан, запросите ссылку для входа без пароля.'
      };
    }
    if (step === 'code') {
      return {
        title: 'Код из письма',
        desc: 'Введите шесть цифр из письма или откройте ссылку в этом браузере — вход произойдёт автоматически.'
      };
    }
    if (step === 'confirm') {
      return {
        title: 'Подтвердите почту',
        desc: 'Аккаунт создан, но Supabase просит подтвердить e-mail. Откройте ссылку из письма в этом браузере.'
      };
    }
    return {
      title: firstRunProfile ? 'Профиль в паддоке' : 'Изменить профиль',
      desc: firstRunProfile
        ? 'E-mail подтверждён. Укажите @ник в Telegram, имя и любимую команду — после этого включится синхронизация.'
        : 'Смените @ник, никнейм или любимую команду — изменения уйдут в облако. Здесь же можно задать пароль.'
    };
  }

  function renderAuthMode() {
    var signup = state.authMode === 'signup';
    if (el.emailSubmitBtn) el.emailSubmitBtn.textContent = signup ? 'Создать аккаунт' : 'Войти';
    if (el.emailHint) {
      el.emailHint.textContent = signup
        ? 'Новый аккаунт создаётся на вкладке «Регистрация».'
        : 'Введите ваш e-mail';
    }
    if (el.emailPasswordHint) {
      el.emailPasswordHint.textContent = signup
        ? 'Минимум 8 символов. Пароль хранит Supabase Auth.'
        : 'Введите пароль или запросите ссылку для входа без пароля.';
    }
    if (el.emailModeHint) {
      el.emailModeHint.querySelector('span').textContent = signup
        ? 'После регистрации пришлём письмо, если в Supabase включено подтверждение почты.'
        : 'Войдите с паролем или запросите ссылку для входа без пароля.';
    }
    if (el.emailPasswordInput) {
      el.emailPasswordInput.setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
    }
    if (el.authModeButtons) {
      el.authModeButtons.forEach(function (button) {
        var active = button.dataset.authMode === state.authMode;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', String(active));
      });
    }
  }

  function renderAuthStep() {
    var step = state.authStep || 'welcome';
    var copy = authStepCopy(step);
    var signedIn = isSignedIn();

    el.profileModal.dataset.step = step;
    el.authWelcomeStep.hidden = step !== 'welcome';
    el.codeStep.hidden = step !== 'code';
    el.emailStep.hidden = step !== 'email';
    el.confirmStep.hidden = step !== 'confirm';
    el.profileStep.hidden = step !== 'profile';

    el.profileModalTitle.textContent = copy.title;
    el.profileModalDesc.textContent = copy.desc;

    // Степпер — только для входа. Редактор уже авторизованного профиля
    // остаётся обычным окном настроек без «1 — 2 — 3».
    el.authStepper.hidden = step === 'welcome' ||
      (state.modalMode === 'edit' && signedIn && !state.needsProfile);
    var order = ['email', 'code', 'profile'];
    var activeIndex = step === 'confirm' ? 1 : order.indexOf(step);
    $all('[data-step]', el.authStepper).forEach(function (item, index) {
      item.classList.toggle('is-active', index === activeIndex);
      item.classList.toggle('is-complete', index < activeIndex);
    });

    renderAuthMode();

    el.accountAvatar.textContent = initials(state.profile.name);
    el.accountName.textContent = state.profile.name;
    if (el.accountEmail) el.accountEmail.textContent = state.authEmail || state.cloudEmail || '—';
    if (el.codeEmail) el.codeEmail.textContent = state.authEmail || state.cloudEmail || 'вашу почту';
    if (el.confirmEmail) el.confirmEmail.textContent = state.authEmail || state.cloudEmail || 'вашу почту';
    el.logoutBtn.hidden = !signedIn && !state.needsProfile;
    el.skipProfileBtn.hidden = Boolean(state.needsProfile);
    el.skipProfileBtn.textContent = state.needsProfile ? 'Пропустить' : 'Отмена';
    el.saveProfileBtn.textContent = state.needsProfile ? 'Создать профиль' : 'Сохранить';

    // Пароль можно задать только у существующего аккаунта; на шаге создания
    // профиля блок скрыт, чтобы не отвлекать от @ника и команды.
    if (el.profilePasswordBlock) {
      var canSetPassword = signedIn && !state.needsProfile;
      el.profilePasswordBlock.hidden = !canSetPassword;
      if (!canSetPassword) collapsePasswordForm();
    }

    if (step === 'profile') {
      if (el.profileHandleField) el.profileHandleField.hidden = !state.needsProfile;
      if (el.profileHandleInput) el.profileHandleInput.value = '';
      el.profileNameInput.value = state.profile.name === 'Гонщик' ? '' : state.profile.name;
      renderTeamGrid();
      applyTeam(state.selectedTeam);
    }

    window.requestAnimationFrame(function () {
      var dialog = $('.modal__dialog', el.profileModal);
      if (dialog) dialog.focus();
      var target = step === 'welcome' ? el.welcomeEmailBtn
        : step === 'email' ? el.emailInput
        : step === 'code' ? el.codeInput
        : step === 'confirm' ? el.resendConfirmBtn
        : state.needsProfile && el.profileHandleInput ? el.profileHandleInput
        : el.profileNameInput;
      if (target) {
        target.focus();
        if (step === 'code') target.select();
      }
    });
  }

  function goToAuthStep(step) {
    state.authStep = step;
    renderAuthStep();
    var dialog = $('.modal__dialog', el.profileModal);
    if (dialog) dialog.scrollTop = 0;
  }

  function openProfileModal(mode) {
    if (!el.profileModal.hidden || state.modalClosing) return;

    state.modalMode = mode;
    state.selectedTeam = state.profile.team;
    var focusSource = document.activeElement;
    state.lastFocus = focusSource && focusSource !== document.body && typeof focusSource.focus === 'function'
      ? focusSource
      : el.profileButton;

    resetAuthForms();
    if (state.needsProfile) {
      state.authStep = 'profile';
    } else {
      state.authStep = mode === 'onboarding'
        ? 'welcome'
        : (isSignedIn() ? 'profile' : 'email');
    }

    el.profileModal.hidden = false;
    el.profileModal.classList.remove('is-closing');
    el.profileModal.classList.add('is-open');
    document.body.classList.add('modal-open');
    setPageInert(true);
    renderAuthStep();
  }

  function markOnboarded() {
    if (!state.profile.onboarded) {
      state.profile = STORE.saveProfile({ onboarded: true });
    }
  }

  function finalizeProfileClose() {
    if (!state.modalClosing) return;

    state.modalClosing = false;
    window.clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
    state.modalMode = null;
    state.authStep = null;

    el.profileModal.hidden = true;
    el.profileModal.classList.remove('is-open', 'is-closing');
    document.body.classList.remove('modal-open');
    setPageInert(false);

    var focusTarget = state.lastFocus;
    state.lastFocus = null;
    if (focusTarget && document.contains(focusTarget) && typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    } else if (el.profileButton) {
      el.profileButton.focus();
    }
  }

  /**
   * Self-healing for overlay state: keeps `inert` / `body.modal-open` in sync with
   * what is actually visible. Runs on page restore and tab visibility change, so a
   * throttled frame or timer can never leave the whole page non-interactive.
   */
  function reconcileOverlays() {
    if (state.modalClosing) finalizeProfileClose();

    var profileOpen = Boolean(el.profileModal && !el.profileModal.hidden);
    var trackOpen = Boolean(el.trackDialog && (el.trackDialog.open === true || el.trackDialog.hasAttribute('open')));

    if (profileOpen) {
      if (!el.profileModal.classList.contains('is-open')) el.profileModal.classList.add('is-open');
    } else if (el.profileModal) {
      el.profileModal.classList.remove('is-open', 'is-closing');
    }

    setPageInert(profileOpen);
    document.body.classList.toggle('modal-open', profileOpen || trackOpen);
  }

  function closeProfileModal(skipOnboarding) {
    if (el.profileModal.hidden || state.modalClosing) return;

    var wasOnboarding = state.modalMode === 'onboarding';
    if (wasOnboarding && skipOnboarding) markOnboarded();

    state.modalClosing = true;
    el.profileModal.classList.add('is-closing');
    document.body.classList.remove('modal-open');
    applyTeam(state.profile.team);

    window.clearTimeout(modalCloseTimer);
    // animationend finishes the close earlier; this timer is the fallback for
    // reduced-motion setups and throttled/occluded frames.
    modalCloseTimer = window.setTimeout(finalizeProfileClose, 240);
  }

  async function handleEmailSubmit(event) {
    event.preventDefault();
    var address = normalizeEmail(el.emailInput.value);
    var password = el.emailPasswordInput ? el.emailPasswordInput.value : '';
    var signup = state.authMode === 'signup';

    clearFieldError(el.emailInput, el.emailError);
    clearFieldError(el.emailPasswordInput, el.emailPasswordError);

    if (!address) {
      setFieldError(el.emailInput, el.emailError, 'Введите корректный e-mail, например you@example.com.');
      return;
    }
    if (!password) {
      setFieldError(el.emailPasswordInput, el.emailPasswordError, 'Введите пароль.');
      return;
    }
    if (signup && password.length < 8) {
      setFieldError(el.emailPasswordInput, el.emailPasswordError, 'Пароль должен содержать минимум 8 символов.');
      return;
    }
    if (!cloudEnabled()) {
      setFieldError(el.emailInput, el.emailError, 'Вход по e-mail недоступен: Supabase не настроен. Можно продолжить как гость.');
      return;
    }

    setBusy(el.emailSubmitBtn, true);
    var result = signup
      ? await CLOUD.signUpWithPassword(address, password)
      : await CLOUD.signInWithPassword(address, password);
    setBusy(el.emailSubmitBtn, false);

    if (!result.ok) {
      if (result.code === 'invalid_credentials' || result.code === 'weak_password') {
        setFieldError(el.emailPasswordInput, el.emailPasswordError, result.message);
      } else {
        setFieldError(el.emailInput, el.emailError, result.message || 'Не удалось выполнить вход. Попробуйте ещё раз.');
      }
      return;
    }

    state.authEmail = address;

    if (result.needsConfirmation) {
      el.confirmEmail.textContent = address;
      goToAuthStep('confirm');
      toast('Аккаунт создан. Проверьте почту и откройте ссылку для подтверждения.', 'info', { icon: 'mail' });
      return;
    }

    if (result.needsProfile) {
      state.needsProfile = true;
      state.selectedTeam = state.profile.team;
      refreshFromStore();
      renderFromStore();
      goToAuthStep('profile');
      toast(
        signup ? 'Аккаунт создан. Заполните профиль, чтобы включить синхронизацию.' : 'E-mail подтверждён. Заполните профиль, чтобы включить синхронизацию.',
        'success',
        { icon: 'check' }
      );
      return;
    }

    state.needsProfile = false;
    refreshFromStore();
    renderFromStore();
    closeProfileModal(false);
    toast('Вы вошли: ' + (result.email || address) + '.', 'success', { icon: 'user' });
  }

  async function handleMagicLink() {
    var address = normalizeEmail(el.emailInput.value);
    clearFieldError(el.emailInput, el.emailError);

    if (!address) {
      setFieldError(el.emailInput, el.emailError, 'Сначала введите e-mail, на который отправить ссылку.');
      return;
    }
    if (!cloudEnabled()) {
      setFieldError(el.emailInput, el.emailError, 'Вход по ссылке недоступен: Supabase не настроен. Можно продолжить как гость.');
      return;
    }

    setBusy(el.magicLinkBtn, true);
    var result = await CLOUD.sendEmailCode(address);
    setBusy(el.magicLinkBtn, false);

    if (!result.ok) {
      setFieldError(el.emailInput, el.emailError, result.message || 'Не удалось отправить письмо. Попробуйте ещё раз.');
      return;
    }

    state.authEmail = address;
    el.codeInput.value = '';
    clearFieldError(el.codeInput, el.codeError);
    if (el.codeEmail) el.codeEmail.textContent = address;
    goToAuthStep('code');
    toast('Код и ссылка для входа отправлены на ' + address + '.', 'info', { icon: 'mail' });
  }

  /* Восстановление пароля: письмо со ссылкой возвращает пользователя на
     текущий origin + pathname — туда же, откуда он ушёл. */
  async function handleForgotPassword() {
    var address = normalizeEmail(el.emailInput.value);
    clearFieldError(el.emailInput, el.emailError);

    if (!address) {
      setFieldError(el.emailInput, el.emailError, 'Укажите e-mail, на который прислать ссылку для восстановления.');
      return;
    }
    if (!cloudEnabled()) {
      setFieldError(el.emailInput, el.emailError, 'Восстановление пароля недоступно: Supabase не настроен.');
      return;
    }

    /* Восстановление имеет смысл только для существующего аккаунта. */
    if (state.authMode !== 'signin') {
      state.authMode = 'signin';
      renderAuthMode();
    }

    setBusy(el.forgotPasswordBtn, true);
    var result = await CLOUD.sendPasswordReset(address);
    setBusy(el.forgotPasswordBtn, false);

    if (!result.ok) {
      setFieldError(el.emailInput, el.emailError, result.message || 'Не удалось отправить ссылку. Попробуйте ещё раз.');
      return;
    }

    el.emailPasswordInput.value = '';
    toast('Ссылка для восстановления отправлена на ' + address + '.', 'info', {
      icon: 'mail',
      duration: 7000
    });
  }

  async function handleResendConfirmation() {
    var address = state.authEmail || state.cloudEmail;
    if (!address) {
      goToAuthStep('email');
      return;
    }
    if (!cloudEnabled()) {
      toast('Повторная отправка недоступна: Supabase не настроен.', 'warn', { icon: 'warning' });
      return;
    }

    setBusy(el.resendConfirmBtn, true);
    var result = await CLOUD.resendConfirmation(address);
    setBusy(el.resendConfirmBtn, false);

    if (!result.ok) {
      toast(result.message || 'Не удалось отправить письмо повторно.', 'error', { icon: 'warning' });
      return;
    }
    toast('Письмо отправлено повторно на ' + address + '.', 'success', { icon: 'mail' });
  }

  function handleConfirmChangeEmail() {
    el.emailInput.value = state.authEmail || state.cloudEmail || '';
    clearFieldError(el.emailInput, el.emailError);
    clearFieldError(el.emailPasswordInput, el.emailPasswordError);
    state.authMode = 'signin';
    goToAuthStep('email');
    toast('Измените e-mail или войдите с паролем.', 'info', { icon: 'user' });
  }

  function collapsePasswordForm() {
    if (el.passwordForm) el.passwordForm.hidden = true;
    if (el.profilePasswordToggle) {
      el.profilePasswordToggle.setAttribute('aria-expanded', 'false');
      el.profilePasswordToggle.textContent = 'Задать пароль для быстрого входа';
    }
    [el.newPasswordInput, el.repeatPasswordInput].forEach(function (input) {
      if (!input) return;
      input.value = '';
      input.classList.remove('is-invalid');
      input.setAttribute('aria-invalid', 'false');
    });
    [el.newPasswordError, el.repeatPasswordError].forEach(function (node) {
      if (!node) return;
      node.hidden = true;
      node.textContent = '';
    });
  }

  function togglePasswordForm() {
    if (!el.passwordForm) return;
    var open = el.passwordForm.hidden;
    el.passwordForm.hidden = !open;
    if (el.profilePasswordToggle) {
      el.profilePasswordToggle.setAttribute('aria-expanded', String(open));
      el.profilePasswordToggle.textContent = open ? 'Скрыть форму пароля' : 'Задать пароль для быстрого входа';
    }
    if (open) {
      clearFieldError(el.newPasswordInput, el.newPasswordError);
      clearFieldError(el.repeatPasswordInput, el.repeatPasswordError);
      window.requestAnimationFrame(function () {
        if (el.newPasswordInput) el.newPasswordInput.focus();
      });
    } else {
      collapsePasswordForm();
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    var password = el.newPasswordInput ? el.newPasswordInput.value : '';
    var repeat = el.repeatPasswordInput ? el.repeatPasswordInput.value : '';

    clearFieldError(el.newPasswordInput, el.newPasswordError);
    clearFieldError(el.repeatPasswordInput, el.repeatPasswordError);

    if (password.length < 8) {
      setFieldError(el.newPasswordInput, el.newPasswordError, 'Пароль должен содержать минимум 8 символов.');
      return;
    }
    if (password !== repeat) {
      setFieldError(el.repeatPasswordInput, el.repeatPasswordError, 'Пароли не совпадают.');
      return;
    }
    if (!cloudEnabled()) {
      setFieldError(el.newPasswordInput, el.newPasswordError, 'Смена пароля недоступна: Supabase не настроен.');
      return;
    }

    setBusy(el.savePasswordBtn, true);
    var result = await CLOUD.updatePassword(password);
    setBusy(el.savePasswordBtn, false);

    if (!result.ok) {
      setFieldError(el.newPasswordInput, el.newPasswordError, result.message || 'Не удалось сохранить пароль. Попробуйте ещё раз.');
      return;
    }

    collapsePasswordForm();
    toast('Пароль сохранён. Теперь можно входить по e-mail и паролю.', 'success', { icon: 'lock' });
  }

  async function handleCodeSubmit(event) {
    event.preventDefault();
    var code = el.codeInput.value.replace(/\D/g, '').slice(0, 6);
    clearFieldError(el.codeInput, el.codeError);

    if (code.length !== 6) {
      setFieldError(el.codeInput, el.codeError, 'Введите ровно шесть цифр из письма.');
      return;
    }
    if (!state.authEmail) {
      goToAuthStep('email');
      return;
    }

    setBusy(el.codeSubmitBtn, true);
    var result = await CLOUD.verifyEmailCode(state.authEmail, code);
    setBusy(el.codeSubmitBtn, false);

    if (!result.ok) {
      el.codeInput.value = '';
      var message = result.code === 'invalid_code'
        ? 'Неверный или истёкший код. Запросите новое письмо и попробуйте снова.'
        : (result.message || 'Не удалось подтвердить код. Проверьте соединение и попробуйте снова.');
      setFieldError(el.codeInput, el.codeError, message);
      el.codeInput.select();
      return;
    }

    if (result.needsProfile) {
      state.needsProfile = true;
      state.selectedTeam = state.profile.team;
      refreshFromStore();
      renderFromStore();
      goToAuthStep('profile');
      toast('E-mail подтверждён. Заполните профиль, чтобы включить синхронизацию.', 'success', { icon: 'check' });
      return;
    }

    state.needsProfile = false;
    refreshFromStore();
    renderFromStore();
    closeProfileModal(false);
    toast('Вы вошли: ' + (result.email || state.authEmail) + '.', 'success', { icon: 'user' });
  }

  function handleChangeEmail() {
    el.emailInput.value = state.authEmail || '';
    clearFieldError(el.emailInput, el.emailError);
    clearFieldError(el.emailPasswordInput, el.emailPasswordError);
    clearFieldError(el.codeInput, el.codeError);
    state.authMode = 'signin';
    goToAuthStep('email');
    toast('Введите e-mail и пароль или запросите новую ссылку.', 'info', { icon: 'user' });
  }

  function handleGuestChoice() {
    closeProfileModal(true);
    toast('Вы продолжили как гость. Прогнозы, друзья и настройки останутся в браузере.', 'info', { icon: 'user' });
  }

  function clearLocalAccount() {
    var prefs = STORE.loadPrefs();
    var snapshot = {};
    // Приватные данные аккаунта не остаются гостю в этом браузере:
    // они уже сохранены в облаке и вернутся при следующем входе.
    snapshot[STORE.KEYS.profile] = {
      name: 'Гонщик',
      team: 'ferrari',
      onboarded: true,
      telegram: null,
      authMethod: null,
      signedInAt: null
    };
    snapshot[STORE.KEYS.status] = null;
    snapshot[STORE.KEYS.sessions] = null;
    snapshot[STORE.KEYS.predictions] = null;
    snapshot[STORE.KEYS.friends] = null;
    snapshot[STORE.KEYS.selectedRace] = state.raceId || null;
    snapshot[STORE.KEYS.prefs] = {
      timeMode: prefs.timeMode,
      userTimezone: prefs.userTimezone,
      theme: prefs.theme
    };
    STORE.applyCloudSnapshot(snapshot);
    refreshFromStore();
  }

  async function handleLogout() {
    if (!isSignedIn() && !state.needsProfile && !cloudStatus().hasSession) return;

    var wasCloud = cloudEnabled();
    setBusy(el.logoutBtn, true);
    var result = CLOUD ? await CLOUD.signOut() : { ok: true, localOnly: true };
    setBusy(el.logoutBtn, false);

    if (result && result.warning) {
      toast('Локальная сессия очищена, но облако ответило ошибкой: ' + result.warning, 'warn', { icon: 'warning' });
    }

    if (wasCloud) {
      clearLocalAccount();
    } else {
      state.profile = STORE.logoutProfile();
      refreshFromStore();
    }
    renderFromStore();

    state.needsProfile = false;
    state.authEmail = '';
    closeProfileModal(false);
    toast(
      wasCloud
        ? 'Вы вышли из аккаунта. Данные сохранены в облаке и вернутся при следующем входе.'
        : 'Вы вышли из аккаунта. Прогнозы, друзья и настройки сохранены в браузере.',
      'info',
      { icon: 'user' }
    );
  }

  function syncAuthStepWithProfile() {
    if (el.profileModal.hidden || state.modalClosing) return;
    if (!isSignedIn() && !state.needsProfile && state.authStep === 'profile') {
      goToAuthStep('welcome');
      return;
    }
    if ((isSignedIn() || state.needsProfile) && state.modalMode === 'edit' && state.authStep === 'welcome') {
      goToAuthStep('profile');
    }
  }

  /* --------------------------------------------------------------- friend */

  /* Живой слой паддока ----------------------------------------------------
     Общая база статусов и прогнозов по @username. Работает поверх того же
     клиента Supabase, что и облачный слой (js/cloud.js), и SDK
     @supabase/supabase-js@2: ключи берутся из js/config.js, сессия — из
     `f1_auth`. Без ключей, без сети или при запрете RLS приложение остаётся
     полностью рабочим на localStorage: все функции ниже просто возвращают
     false и ничего не ломают. */

  var PAD_TABLES = {
    profiles: 'paddock_profiles',
    predictions: 'paddock_predictions'
  };
  var PAD_IDENTITY_KEY = 'f1_paddock_identity';

  var PAD = {
    client: null,
    ready: false,
    username: '',
    displayName: '',
    profiles: {},
    predictions: {},
    /* Прогнозы за сезон: @username → { id этапа → { p1, p2, p3 } }. */
    season: {},
    remote: [],
    query: '',
    searchTimer: null,
    warned: false
  };

  function padStorage() {
    try {
      return window.localStorage;
    } catch (error) {
      return null;
    }
  }

  /* @username в нормализованном виде: без пробелов, в нижнем регистре.
     Тот же формат, что и у Telegram-ника, поэтому ссылка на чат строится
     из того же значения. */
  function padHandle(value) {
    if (typeof value !== 'string') return '';
    var handle = value.trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-z][a-z0-9_]{4,31}$/.test(handle)) return '';
    return '@' + handle;
  }

  function padLoadIdentity() {
    var store = padStorage();
    if (!store) return null;
    try {
      var raw = JSON.parse(store.getItem(PAD_IDENTITY_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return null;
      var handle = padHandle(raw.username);
      var name = typeof raw.displayName === 'string'
        ? raw.displayName.replace(/\s+/g, ' ').trim().slice(0, 24)
        : '';
      if (!handle && !name) return null;
      /* signedIn — правка сделана внутри аккаунта. Такая версия главнее
         автоподстановки из профиля аккаунта. */
      return { username: handle, displayName: name, signedIn: raw.signedIn === true };
    } catch (error) {
      return null;
    }
  }

  function padSaveIdentity(identity) {
    var store = padStorage();
    if (!store) return;
    try {
      store.setItem(PAD_IDENTITY_KEY, JSON.stringify({
        username: identity.username,
        displayName: identity.displayName,
        /* Правка сделана внутри аккаунта: такая версия главнее гостевой
           и не перетирается профилем аккаунта при следующем входе. */
        signedIn: isSignedIn(),
        updatedAt: new Date().toISOString()
      }));
    } catch (error) {
      /* Приватный режим: идентичность живёт только в памяти вкладки. */
    }
  }

  /* Профиль аккаунта как источник имени и @ника для паддока: у вошедшего
     пользователя эти данные уже есть, вводить их второй раз не нужно. */
  function padAccountIdentity() {
    if (!isSignedIn()) return null;
    var profile = state.profile;
    if (!profile) return null;
    var handle = padHandle(profile.telegram);
    var name = typeof profile.name === 'string'
      ? profile.name.replace(/\s+/g, ' ').trim().slice(0, 24)
      : '';
    if (!handle && !name) return null;
    return { username: handle, displayName: name };
  }

  /* Итоговая идентичность паддока:
       1) ручная правка внутри аккаунта — она главнее всего;
       2) профиль аккаунта — автоподстановка имени и @ника;
       3) гостевой профиль из localStorage — текущее поведение гостя.
     Гость без профиля остаётся «Гость паддока» / «ник не задан». */
  function padSyncIdentity() {
    var manual = padLoadIdentity();
    var account = padAccountIdentity();

    if (manual && manual.signedIn) {
      PAD.username = manual.username;
      PAD.displayName = manual.displayName;
      return;
    }
    if (account) {
      /* Ник в профиле аккаунта главнее гостевой версии; если в аккаунте
         ника нет, оставляем гостевой — он введён вручную. */
      PAD.username = account.username || (manual ? manual.username : '');
      PAD.displayName = account.displayName || (manual ? manual.displayName : '');
      return;
    }
    if (manual) {
      PAD.username = manual.username;
      PAD.displayName = manual.displayName;
      return;
    }
    PAD.username = '';
    PAD.displayName = '';
  }

  /* Клиент Supabase для паддока — тот же экземпляр, что и в облачном слое
     (js/cloud.js). Отдельный GoTrueClient с тем же ключом хранилища
     (`f1_auth`) печатает в консоли предупреждение «Multiple GoTrueClient
     instances detected ...» и может разойтись с основной сессией по
     состоянию, поэтому второй клиент не создаётся. */
  function padClient() {
    if (PAD.client) return PAD.client;
    if (!CLOUD || typeof CLOUD.getClient !== 'function') return null;
    PAD.client = CLOUD.getClient();
    return PAD.client;
  }

  /* Текущий пользователь паддока. Запись в paddock_profiles и
     paddock_predictions идёт только от авторизованного пользователя: иначе
     любой гость с публичным anon-ключом переписал бы чужую строку по
     @username. Политики RLS проверяют то же самое на сервере. */
  async function padUserId() {
    var client = padClient();
    if (!client) return '';
    try {
      var result = await client.auth.getUser();
      if (result.error || !result.data || !result.data.user) return '';
      return result.data.user.id || '';
    } catch (error) {
      return '';
    }
  }

  /* Отказ политики RLS: сервер не пропустил запись. Молчать об этом нельзя —
     пользователь должен понимать, почему его статус не опубликован. */
  function padIsRlsError(error) {
    if (!error) return false;
    if (error.code === '42501') return true;
    return /row-level security|permission denied|violates row-level/i.test(
      String(error.message || error)
    );
  }

  /* Текст ошибки для пользователя. Технические сообщения PostgREST и
     Postgres переводятся в понятную подсказку: в тост попадал сырой
     «invalid input syntax for type integer», из которого нельзя было
     понять, что делать. */
  function padErrorText(error) {
    if (!error) return 'неизвестная ошибка';
    if (typeof error === 'string') return error;
    var message = error.message || String(error);
    if (/invalid input syntax|does not exist|column .* of relation|22P02|42703|PGRST/i.test(message)) {
      return 'схема базы устарела — выполните миграцию из supabase/schema.sql';
    }
    return message;
  }

  /* Одна спокойная подсказка за сессию: облако может быть не настроено, и
     об этом достаточно сказать один раз, а не на каждое действие. */
  function padNotice(message) {
    if (PAD.warned) return;
    PAD.warned = true;
    toast(message, 'warn', { icon: 'warning' });
  }

  /* Регистрация и обновление своей строки в paddock_profiles: ник, имя,
     текущий статус уикенда и время изменения. */
  async function padPublishProfile() {
    var client = padClient();
    if (!client || !PAD.username) return false;
    var userId = await padUserId();
    if (!userId) {
      padNotice('Войдите в аккаунт, чтобы публиковать свой статус в паддоке.');
      return false;
    }
    var payload = {
      username: PAD.username,
      user_id: userId,
      display_name: PAD.displayName,
      status: state.status.mode,
      updated_at: new Date().toISOString()
    };
    try {
      var existing = await client.from(PAD_TABLES.profiles)
        .select('username')
        .eq('username', PAD.username)
        .maybeSingle();
      if (existing.error) throw existing.error;
      var result = existing.data
        ? await client.from(PAD_TABLES.profiles)
            .update(payload)
            .eq('username', PAD.username)
            .eq('user_id', userId)
            .select('username')
        : await client.from(PAD_TABLES.profiles).insert(payload).select('username');
      if (result.error) throw result.error;
      if (existing.data && (!result.data || !result.data.length)) {
        padNotice('@username ' + PAD.username + ' уже занят другим аккаунтом.');
        return false;
      }
      PAD.ready = true;
      return true;
    } catch (error) {
      if (padIsRlsError(error)) {
        padNotice('Запись отклонена политикой безопасности (RLS): войдите в аккаунт и обновите профиль паддока.');
      } else {
        padNotice('Облако паддока недоступно: ' + padErrorText(error));
      }
      return false;
    }
  }

  /* Свой прогноз на этап уходит в paddock_predictions отдельной строкой. */
  async function padPublishPrediction(values) {
    var client = padClient();
    if (!client || !PAD.username) return false;
    var userId = await padUserId();
    if (!userId) {
      padNotice('Войдите в аккаунт, чтобы публиковать прогноз в паддоке.');
      return false;
    }
    var round = currentRace().id;
    var payload = {
      username: PAD.username,
      user_id: userId,
      round: round,
      p1: values.p1,
      p2: values.p2,
      p3: values.p3,
      updated_at: new Date().toISOString()
    };
    try {
      var existing = await client.from(PAD_TABLES.predictions)
        .select('username')
        .eq('username', PAD.username)
        .eq('round', round)
        .maybeSingle();
      if (existing.error) throw existing.error;
      var result = existing.data
        ? await client.from(PAD_TABLES.predictions)
            .update(payload)
            .eq('username', PAD.username)
            .eq('round', round)
            .eq('user_id', userId)
        : await client.from(PAD_TABLES.predictions).insert(payload);
      if (result.error) throw result.error;
      return true;
    } catch (error) {
      if (padIsRlsError(error)) {
        padNotice('Прогноз отклонён политикой безопасности (RLS): войдите в аккаунт.');
      } else {
        padNotice('Прогноз не отправлен в облако: ' + padErrorText(error));
      }
      return false;
    }
  }

  /* Забор актуальных статусов и прогнозов на текущий этап.
     Статусы и прогнозы тянутся независимо: устаревшая схема базы (например,
     колонка paddock_predictions.round ещё числовая, а приложение пишет
     идентификатор этапа) не должна обнулять статусы друзей — из-за одного
     неверного поля раньше гас весь паддок. */
  async function padPull() {
    var client = padClient();
    if (!client) return false;

    var profilesOk = false;
    try {
      var profilesResult = await client.from(PAD_TABLES.profiles)
        .select('username,display_name,status,updated_at')
        .limit(200);
      if (profilesResult.error) throw profilesResult.error;

      var profiles = {};
      (profilesResult.data || []).forEach(function (row) {
        if (!row || !row.username) return;
        /* Ключ — нормализованный @username, поэтому база может хранить его
           и со «@», и без — поиск друзей работает в обоих случаях. */
        var key = padHandle(row.username) || String(row.username).toLowerCase();
        profiles[key] = row;
      });
      PAD.profiles = profiles;
      profilesOk = true;
    } catch (error) {
      padNotice('Статусы паддока недоступны: ' + padErrorText(error));
    }

    try {
      var predictionsResult = await client.from(PAD_TABLES.predictions)
        .select('username,round,p1,p2,p3')
        .eq('round', currentRace().id)
        .limit(200);
      if (predictionsResult.error) throw predictionsResult.error;

      var predictions = {};
      (predictionsResult.data || []).forEach(function (row) {
        if (!row || !row.username) return;
        var key = padHandle(row.username) || String(row.username).toLowerCase();
        predictions[key] = row;
      });
      PAD.predictions = predictions;
    } catch (error) {
      padNotice('Прогнозы паддока недоступны: ' + padErrorText(error));
    }

    /* Прогнозы за все завершённые этапы — основа сезонного зачёта. Забираем
       только те раунды, у которых есть официальный подиум: очки считаются
       именно по нему, а остальные раунды в сумму не войдут. */
    try {
      var scoredIds = padScoredRoundIds();
      if (scoredIds.length) {
        var seasonResult = await client.from(PAD_TABLES.predictions)
          .select('username,round,p1,p2,p3')
          .in('round', scoredIds)
          .limit(2000);
        if (seasonResult.error) throw seasonResult.error;

        var season = {};
        (seasonResult.data || []).forEach(function (row) {
          if (!row || !row.username || !row.round) return;
          var key = padHandle(row.username) || String(row.username).toLowerCase();
          if (!season[key]) season[key] = {};
          season[key][String(row.round)] = { p1: row.p1, p2: row.p2, p3: row.p3 };
        });
        PAD.season = season;
      }
    } catch (error) {
      padNotice('Зачёт за сезон недоступен: ' + padErrorText(error));
    }

    PAD.ready = profilesOk;
    return profilesOk;
  }

  /* Этапы, по которым считаются очки: гонка завершена и у неё есть
     официальный подиум. */
  function padScoredRoundIds() {
    return DATA.races
      .filter(function (race) { return hasOfficialResults(race); })
      .map(function (race) { return race.id; });
  }

  /* Поиск по базе профилей: совпадения по нику и по имени. */
  async function padSearchProfiles(query) {
    var client = padClient();
    if (!client) return [];
    var clean = query.replace(/[%_,()]/g, ' ').trim();
    if (!clean) return [];
    try {
      var result = await client.from(PAD_TABLES.profiles)
        .select('username,display_name,status,updated_at')
        .or('username.ilike.%' + clean + '%,display_name.ilike.%' + clean + '%')
        .limit(10);
      if (result.error) throw result.error;
      return result.data || [];
    } catch (error) {
      return [];
    }
  }

  /* Демо-друзья появляются только когда паддок пуст и в базе пока никого
     нет — чтобы первый экран не выглядел выключенным. */
  function padEnsureDemoFriends() {
    if (Object.keys(PAD.profiles).length) return false;
    if (state.friends.length) return false;
    var defaults = (DATA && DATA.defaultFriends) || [];
    if (!defaults.length) return false;
    state.friends = defaults.map(function (friend) {
      return {
        id: friend.id,
        name: friend.name,
        tg: friend.tg,
        status: friend.status,
        note: friend.note || '',
        createdAt: friend.createdAt,
        mock: true
      };
    });
    STORE.saveFriends(state.friends);
    return true;
  }

  /* Собственные прогнозы демо-друзей. Это запасной вариант для пустой базы:
     у каждого друга своя тройка, и она никогда не совпадает с официальным
     подиумом этапа — иначе прогноз друга можно было бы спутать с итогом. */
  var PAD_DEMO_PREDICTIONS = {
    '@alex_live': { p1: 'norris', p2: 'russell', p3: 'piastri' },
    '@maya_onboard': { p1: 'verstappen', p2: 'leclerc', p3: 'alonso' },
    '@danya_f1': { p1: 'hamilton', p2: 'hadjar', p3: 'colapinto' }
  };

  /* Официальный подиум этапа — только для блока «Подиум гонки». Друзьям
     он не подставляется никогда: прогноз друга берётся из строки
     paddock_predictions, а у демо-друзей — из своих троек выше.
     С указанием этапа работает и сезонный зачёт: там нужен подиум каждого
     раунда, а не только текущего. */
  function padOfficialPodium(race) {
    var target = race || currentRace();
    var results = (target && target.results) || [];
    return results.slice()
      .sort(function (a, b) { return (a.position || 0) - (b.position || 0); })
      .map(function (entry) {
        return entry && entry.driverId;
      })
      .filter(Boolean);
  }

  /* Очки в паддоке: +5 за точное место прогноза, +2 за пилота в топ-3.
     Считаем по официальному подиуму завершённого этапа. */
  function padPodiumPoints(prediction, official) {
    if (!prediction || !official || !official.length) return null;
    var keys = ['p1', 'p2', 'p3'];
    var points = 0;
    var exact = 0;

    keys.forEach(function (key, index) {
      var guess = prediction[key];
      if (!guess) return;
      if (official[index] === guess) {
        points += 5;
        exact += 1;
      } else if (official.indexOf(guess) >= 0) {
        points += 2;
      }
    });

    return { points: points, exact: exact };
  }

  /* Очки видны только там, где пользователю уже открыты итоги этапа: гонка
     отмечена просмотренной и выключен режим «Без спойлеров». Иначе бейдж
     выдавал бы результат, который ещё скрыт. */
  function podiumPointsVisible() {
    return padRacePointsVisible(currentRace());
  }

  /* То же правило для произвольного этапа — на нём построен сезонный зачёт:
     очки этапа попадают в сумму только тогда, когда итоги этого этапа
     пользователю уже открыты. */
  function padRacePointsVisible(race) {
    if (!hasOfficialResults(race)) return false;
    if (!raceWatched(race)) return false;
    return state.status.mode !== 'recording';
  }

  /* Аккуратный бейдж с очками: кубок, число и подпись. Подпись согласуется
     с числом: «1 очко», «2 очка», «5 очков» — и уточняет, что это очки за
     конкретный уикенд, а не за весь сезон. */
  function scoreBadge(score, extraClass) {
    if (!score) return '';
    return '' +
      '<span class="score-badge' + (extraClass ? ' ' + extraClass : '') + '"' +
        ' title="Очки в паддоке за этот уикенд: за точное место — 5, за пилота в топ-3 — 2">' +
        icon('trophy') +
        '<span class="score-badge__value">' + score.points + '</span>' +
        '<span class="score-badge__label">' + pointsWord(score.points) + ' за уикенд</span>' +
      '</span>';
  }

  function padSameOrder(first, second) {
    if (!first || !second || first.length !== second.length) return false;
    for (var i = 0; i < first.length; i++) {
      if (first[i] !== second[i]) return false;
    }
    return true;
  }

  /* Собственный прогноз друга на текущий этап — из paddock_predictions. */
  function padFriendPrediction(friend) {
    var handle = padHandle(friend.tg);
    var row = handle ? PAD.predictions[handle] : null;
    if (row && row.p1 && row.p2 && row.p3) {
      return { p1: row.p1, p2: row.p2, p3: row.p3 };
    }

    /* Записи за этап нет — у реального друга это пустое состояние,
       у демо-друга — собственная тройка, если она не совпадает с итогом. */
    if (friend.mock) {
      var demo = handle ? PAD_DEMO_PREDICTIONS[handle] : null;
      if (demo) {
        var demoOrder = [demo.p1, demo.p2, demo.p3];
        if (!padSameOrder(demoOrder, padOfficialPodium())) return demo;
      }
    }
    return null;
  }

  function padIsFriend(handle) {
    return state.friends.some(function (friend) {
      return padHandle(friend.tg) === handle;
    });
  }

  /* Старт живого слоя: поднимаем идентификацию из localStorage, тянем базу
     и только потом решаем, нужны ли демо-друзья. Без ключей Supabase всё
     остаётся ровно как раньше — локальный режим. */
  function initPaddock() {
    /* Идентичность паддока: профиль аккаунта подставляется сам, ручная
       версия (в т.ч. гостя) берётся из localStorage. */
    padSyncIdentity();
    renderPaddockIdentity();

    if (!padClient()) {
      padOfferInvite();
      return;
    }
    padPull().then(function (ok) {
      if (!ok) {
        padOfferInvite();
        return;
      }
      padEnsureDemoFriends();
      renderFriends();
      /* Своя строка в paddock_profiles: статус и имя видны друзьям сразу. */
      padPublishProfile();
      padOfferInvite();
    });
  }

  /* Актуальный статус друга: строка из базы важнее локального значения,
     которое остаётся запасным вариантом, пока профиля ещё нет. */
  function padFriendStatus(friend) {
    var handle = padHandle(friend.tg);
    var row = handle ? PAD.profiles[handle] : null;
    if (row && row.status && FRIEND_META[row.status]) return row.status;
    return friend.status && FRIEND_META[friend.status] ? friend.status : 'live';
  }

  /* Плашки P1–P3 по прогнозу друга: позиция, имя пилота и его номер.
     Цифры — в моно шрифте с табличными значениями, чтобы колонки совпадали. */
  function friendPodium(prediction) {
    var keys = ['p1', 'p2', 'p3'];
    var chips = keys.map(function (key, index) {
      var driver = getDriver(prediction[key]);
      if (!driver) return '';
      return '' +
        '<span class="friend-chip" data-position="' + (index + 1) + '">' +
          '<span class="friend-chip__pos">P' + (index + 1) + '</span>' +
          '<span class="friend-chip__name">' + esc(driverName(driver)) + '</span>' +
          '<span class="friend-chip__num">#' + esc(driver.number) + '</span>' +
        '</span>';
    }).join('');
    return '<div class="friend-chips">' + chips + '</div>';
  }

  function friendCard(friend) {
    var status = padFriendStatus(friend);
    var meta = FRIEND_META[status] || FRIEND_META.watched;
    var isNew = state.newFriendId === friend.id;
    var handle = normalizeTelegram(friend.tg) || friend.tg;
    var action;

    if (status === 'recording') {
      action = '' +
        '<button class="btn btn--sm btn--locked" type="button" disabled aria-describedby="lock-' + esc(friend.id) + '">' +
          icon('lock') + 'Чат закрыт' +
        '</button>';
    } else {
      action = '' +
        '<a class="btn btn--sm btn--tg"' +
          ' href="' + esc(shareUrl(friend)) + '"' +
          ' target="_blank" rel="noopener noreferrer">' +
          icon('telegram') + 'Обсудить в TG' +
        '</a>';
    }

    /* Нижняя зона карточки — только суть: собственный прогноз друга, а если
       его нет — одна спокойная строка. Для друга в записи прогноз скрыт, а
       строка поясняет закрытый чат, поэтому на неё ссылается
       aria-describedby кнопки. */
    var prediction = status === 'recording' ? null : padFriendPrediction(friend);
    var body = prediction
      ? friendPodium(prediction)
      : '<p class="friend-card__state"' +
          (status === 'recording' ? ' id="lock-' + esc(friend.id) + '"' : '') +
          '>' + esc(status === 'recording' ? meta.state : 'Прогноз на этап ещё не сделан') + '</p>';

    /* Очки друга показываем там же, где открыты итоги, и только если друг
       не в режиме «Без спойлеров»: иначе это был бы спойлер. */
    var friendScore = prediction && status !== 'recording' && podiumPointsVisible()
      ? padPodiumPoints(prediction, padOfficialPodium())
      : null;
    var scoreBlock = friendScore
      ? '<div class="friend-card__score">' + scoreBadge(friendScore, 'score-badge--friend') + '</div>'
      : '';

    return '' +
      '<article class="friend-card' + (isNew ? ' is-new' : '') + '" data-status="' + status + '" data-friend-id="' + esc(friend.id) + '">' +
        '<div class="friend-card__top">' +
          '<span class="avatar avatar--friend" style="--avatar-h:' + avatarHue(friend.name) + '" aria-hidden="true">' + esc(initials(friend.name)) + '</span>' +
          '<div class="friend-card__id">' +
            '<h3>' + esc(friend.name) + '</h3>' +
            '<a href="' + esc(telegramProfileUrl(handle)) + '" target="_blank" rel="noopener noreferrer">' + esc(handle) + '</a>' +
          '</div>' +
          '<span class="friend-badge" data-status="' + status + '"><span class="friend-dot" aria-hidden="true"></span>' + meta.label + '</span>' +
        '</div>' +
        body +
        scoreBlock +
        '<div class="friend-card__action">' +
          action +
          '<button class="icon-btn icon-btn--danger friend-card__remove" type="button" data-remove-friend="' + esc(friend.id) + '" aria-label="Удалить ' + esc(friend.name) + ' из паддока" title="Удалить друга">' +
            icon('trash') +
          '</button>' +
        '</div>' +
      '</article>';
  }

  function renderFriends() {
    renderStandings();

    el.friendsCount.textContent = state.friends.length;

    if (!state.friends.length) {
      el.friendsGrid.innerHTML = '' +
        '<div class="friends-empty">' +
          '<span class="friends-empty__icon" aria-hidden="true">' + icon('user') + '</span>' +
          '<div><strong>В паддоке пока тихо</strong>' +
          '<p>Найдите друга по @username и добавьте его в паддок.</p></div>' +
        '</div>';
      return;
    }

    el.friendsGrid.innerHTML = state.friends.map(function (friend) {
      // Друг в записи спойлеры не обсуждает — даже если итоги этапа открыты.
      return friendCard(friend);
    }).join('');
    if (state.newFriendId) {
      var createdId = state.newFriendId;
      window.setTimeout(function () {
        if (state.newFriendId === createdId) state.newFriendId = null;
      }, 1400);
    }
  }

  /* ------------------------------------------------- зачёт за сезон */

  /* Свои прогнозы за сезон. Локальное состояние — основной источник: там
     лежат все правки пользователя. Облачные строки дополняют его теми
     этапами, которых в локальном состоянии нет. */
  function padOwnSeasonPredictions() {
    var map = {};
    var handle = PAD.username;
    if (handle && PAD.season[handle]) {
      Object.keys(PAD.season[handle]).forEach(function (raceId) {
        map[raceId] = PAD.season[handle][raceId];
      });
    }
    Object.keys(state.predictions || {}).forEach(function (raceId) {
      var prediction = state.predictions[raceId];
      if (!prediction || !prediction.p1) return;
      map[raceId] = { p1: prediction.p1, p2: prediction.p2, p3: prediction.p3 };
    });
    return map;
  }

  /* Прогнозы друга за сезон: строки paddock_predictions по его @username.
     У демо-друга таких строк нет — у него известна только тройка текущего
     этапа, и она никогда не совпадает с официальным подиумом. */
  function padFriendSeasonPredictions(friend) {
    var handle = padHandle(friend.tg);
    var map = {};
    if (handle && PAD.season[handle]) {
      Object.keys(PAD.season[handle]).forEach(function (raceId) {
        map[raceId] = PAD.season[handle][raceId];
      });
    }
    if (friend.mock && handle) {
      var demo = PAD_DEMO_PREDICTIONS[handle];
      if (demo && !map[currentRace().id]) {
        var demoOrder = [demo.p1, demo.p2, demo.p3];
        if (!padSameOrder(demoOrder, padOfficialPodium())) {
          map[currentRace().id] = { p1: demo.p1, p2: demo.p2, p3: demo.p3 };
        }
      }
    }
    return map;
  }

  /* Сумма очков за сезон по сохранённым прогнозам. Учитываются только этапы,
     чьи итоги пользователю уже открыты: пока гонка не отмечена
     просмотренной, её очки не попадают в сумму — иначе зачёт раскрыл бы
     результат закрытой гонки. */
  function padSeasonPoints(predictions) {
    var total = 0;
    var rounds = 0;
    Object.keys(predictions).forEach(function (raceId) {
      var race = RACE_BY_ID[raceId];
      if (!race || !padRacePointsVisible(race)) return;
      var score = padPodiumPoints(predictions[raceId], padOfficialPodium(race));
      if (!score) return;
      total += score.points;
      rounds += 1;
    });
    return { points: total, rounds: rounds };
  }

  /* Участники зачёта: пользователь и его друзья. Порядок — по убыванию
     очков, при равенстве по имени. */
  function padStandingsRows() {
    var rows = [{
      key: '__me__',
      name: PAD.displayName || 'Вы',
      handle: PAD.username,
      isMe: true,
      predictions: padOwnSeasonPredictions()
    }];

    state.friends.forEach(function (friend) {
      rows.push({
        key: friend.id,
        name: friend.name,
        handle: padHandle(friend.tg),
        isMe: false,
        predictions: padFriendSeasonPredictions(friend)
      });
    });

    rows.forEach(function (row) {
      row.score = padSeasonPoints(row.predictions);
      row.hasPrediction = Object.keys(row.predictions).length > 0;
    });

    rows.sort(function (a, b) {
      if (b.score.points !== a.score.points) return b.score.points - a.score.points;
      return String(a.name).localeCompare(String(b.name), 'ru');
    });
    return rows;
  }

  /* Зачёт за сезон: компактный список участников паддока с суммой очков.
     Текущий пользователь помечен, порядок — по убыванию очков. */
  function renderStandings() {
    if (!el.paddockStandings) return;

    var rows = padStandingsRows();
    var me = rows.filter(function (row) { return row.isMe; })[0] || null;
    var hasData = rows.some(function (row) { return row.hasPrediction; });

    if (!hasData) {
      el.paddockStandings.hidden = true;
      el.paddockStandings.innerHTML = '';
      return;
    }
    el.paddockStandings.hidden = false;

    /* Режим «Без спойлеров»: суммы скрыты целиком, даже своя. */
    if (state.status.mode === 'recording') {
      el.paddockStandings.innerHTML = '' +
        '<div class="paddock-standings__head">' +
          '<h3 class="paddock-standings__title">Зачёт за сезон</h3>' +
        '</div>' +
        '<p class="paddock-standings__note">Очки за сезон скрыты: включён режим «Без спойлеров».</p>';
      return;
    }

    var items = rows.map(function (row, index) {
      return '' +
        '<li class="paddock-standing' + (row.isMe ? ' is-me' : '') + '">' +
          '<span class="paddock-standing__rank">' + (index + 1) + '</span>' +
          '<span class="paddock-standing__who">' +
            '<span class="paddock-standing__name">' + esc(row.name) +
              (row.isMe ? '<span class="paddock-standing__me">вы</span>' : '') +
            '</span>' +
            '<span class="paddock-standing__handle' + (row.handle ? '' : ' is-placeholder') + '">' +
              esc(row.handle || 'ник не задан') + '</span>' +
          '</span>' +
          '<span class="paddock-standing__points">' +
            '<span class="paddock-standing__value">' + row.score.points + '</span> ' + pointsWord(row.score.points) +
          '</span>' +
        '</li>';
    }).join('');

    /* Этапы с сохранённым прогнозом, чьи итоги ещё скрыты: их очки в сумму
       не вошли, и об этом лучше сказать прямо. */
    var hidden = 0;
    if (me) {
      Object.keys(me.predictions).forEach(function (raceId) {
        var race = RACE_BY_ID[raceId];
        if (!race || !hasOfficialResults(race)) return;
        if (!raceWatched(race)) hidden += 1;
      });
    }

    var rounds = me ? me.score.rounds : 0;
    var hint = hidden
      ? 'Очки за ' + hidden + ' ' + pluralRu(hidden, 'этап', 'этапа', 'этапов') +
        ', которые вы ещё не отметили просмотренными, не показываются: иначе зачёт раскрыл бы итог гонки.'
      : 'За точное место — 5 очков, за пилота в топ-3 — 2 очка. В зачёт идут только отмеченные просмотренными этапы.';

    el.paddockStandings.innerHTML = '' +
      '<div class="paddock-standings__head">' +
        '<h3 class="paddock-standings__title">Зачёт за сезон</h3>' +
        '<span class="paddock-standings__scope">учтено ' + rounds + ' ' +
          pluralRu(rounds, 'этап', 'этапа', 'этапов') + '</span>' +
      '</div>' +
      '<ol class="paddock-standings__list">' + items + '</ol>' +
      '<p class="paddock-standings__hint">' + esc(hint) + '</p>';
  }

  /* Плашка собственной идентификации в паддоке. */
  function renderPaddockIdentity() {
    /* Профиль аккаунта подставляется автоматически, но поля ввода при этом
       не раскрываются: правка — только по клику на иконку. */
    padSyncIdentity();
    if (!el.paddockIdName) return;
    var label = PAD.displayName || (PAD.username ? PAD.username.replace(/^@/, '') : '');
    var hasIdentity = Boolean(label);
    var chipName = hasIdentity ? label : 'Гость паддока';
    el.paddockIdName.textContent = chipName;
    el.paddockIdHandle.textContent = PAD.username || 'ник не задан';
    el.paddockIdHandle.classList.toggle('is-placeholder', !PAD.username);
    el.paddockIdAvatar.textContent = hasIdentity ? initials(chipName) : 'Г';
    el.paddockIdChip.title = PAD.username ? 'Изменить имя и @username' : 'Задать имя и @username';
    el.paddockIdNameInput.value = PAD.displayName;
    el.paddockIdHandleInput.value = PAD.username;
  }

  function openPaddockIdentityForm() {
    el.paddockIdForm.hidden = false;
    el.paddockIdChip.setAttribute('aria-expanded', 'true');
    el.paddockIdNameInput.focus();
  }

  /* Профиль аккаунта изменился (вход, выход, синхронизация из облака) —
     плашка паддока подхватывает новое имя и @ник. Поля ввода при этом
     остаются закрытыми. */
  function padRefreshIdentity() {
    renderPaddockIdentity();
    renderStandings();
  }

  function closePaddockIdentityForm() {
    el.paddockIdForm.hidden = true;
    el.paddockIdChip.setAttribute('aria-expanded', 'false');
  }

  /* Живые совпадения: сначала уже добавленные друзья, затем профили из базы. */
  function renderFriendResults() {
    var results = el.friendResults;
    var query = PAD.query.trim();
    if (!query) {
      results.hidden = true;
      results.innerHTML = '';
      return;
    }

    var html = '';
    var lower = query.toLowerCase();
    state.friends.forEach(function (friend) {
      var name = (friend.name || '').toLowerCase();
      var handle = (friend.tg || '').toLowerCase();
      if (name.indexOf(lower) < 0 && handle.indexOf(lower) < 0) return;
      html += '' +
        '<button class="paddock-result" type="button" data-friend-focus="' + esc(friend.id) + '">' +
          '<span class="avatar avatar--friend paddock-result__avatar" style="--avatar-h:' + avatarHue(friend.name) + '" aria-hidden="true">' + esc(initials(friend.name)) + '</span>' +
          '<span class="paddock-result__copy">' +
            '<span class="paddock-result__name">' + esc(friend.name) + '</span>' +
            '<span class="paddock-result__handle">' + esc(friend.tg) + '</span>' +
          '</span>' +
          '<span class="tag tag--ghost paddock-result__tag">уже в паддоке</span>' +
        '</button>';
    });

    PAD.remote.forEach(function (row) {
      var handle = padHandle(row.username);
      if (!handle || handle === PAD.username || padIsFriend(handle)) return;
      var name = row.display_name || handle.replace(/^@/, '');
      html += '' +
        '<button class="paddock-result" type="button" data-friend-add="' + esc(handle) + '">' +
          '<span class="avatar avatar--friend paddock-result__avatar" style="--avatar-h:' + avatarHue(name) + '" aria-hidden="true">' + esc(initials(name)) + '</span>' +
          '<span class="paddock-result__copy">' +
            '<span class="paddock-result__name">' + esc(name) + '</span>' +
            '<span class="paddock-result__handle">' + esc(handle) + '</span>' +
          '</span>' +
          '<span class="tag paddock-result__tag">добавить</span>' +
        '</button>';
    });

    if (!html) {
      html = '<p class="paddock-result__empty">Никого не нашли. Проверьте @username.</p>';
    }
    results.innerHTML = html;
    results.hidden = false;
  }

  function padAddFriend(handle, displayName) {
    var normalized = padHandle(handle);
    if (!normalized) {
      showFriendError('Укажите @username: латиница, цифры или подчёркивание, не короче 5 символов.');
      return false;
    }
    if (normalized === PAD.username) {
      showFriendError('Это ваш собственный @username.');
      return false;
    }
    if (padIsFriend(normalized)) {
      showFriendError('Этот друг уже в паддоке.');
      return false;
    }

    var row = PAD.profiles[normalized];
    var fallback = FRIEND_META[el.friendStatus.value] ? el.friendStatus.value : 'live';
    var status = row && row.status && FRIEND_META[row.status] ? row.status : fallback;
    var name = String(displayName || (row && row.display_name) || normalized.replace(/^@/, ''))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24) || normalized;

    var friend = {
      id: makeId('friend'),
      name: name,
      tg: normalized,
      status: status,
      createdAt: new Date().toISOString(),
      mock: false
    };
    state.friends = state.friends.concat(friend);
    STORE.saveFriends(state.friends);
    state.newFriendId = friend.id;
    renderFriends();
    toast('Друг добавлен: ' + name + '.', 'success', { icon: 'user' });

    if (!STORE.isAvailable()) {
      toast('localStorage недоступен: изменения не сохранятся после перезагрузки.', 'warn', { icon: 'warning' });
    }
    return true;
  }

  function addFriend(event) {
    event.preventDefault();
    el.friendError.hidden = true;

    var query = el.friendName.value.trim();
    var handle = padHandle(el.friendTg.value) || padHandle(query);

    if (!handle) {
      /* Может быть выбран профиль из базы — ищем точное совпадение по нику. */
      var exact = PAD.remote.filter(function (row) {
        return String(row.username || '').toLowerCase() === query.toLowerCase();
      })[0];
      if (exact && padHandle(exact.username)) {
        handle = padHandle(exact.username);
        padAddFriend(handle, exact.display_name);
        el.friendName.value = '';
        el.friendTg.value = '';
        PAD.query = '';
        PAD.remote = [];
        renderFriendResults();
        return;
      }
      showFriendError('Укажите @username или выберите друга из списка.');
      el.friendName.focus();
      return;
    }

    var known = PAD.profiles[handle];
    el.friendTg.value = handle;
    padAddFriend(handle, known ? known.display_name : '');
    el.friendName.value = '';
    el.friendTg.value = '';
    PAD.query = '';
    PAD.remote = [];
    renderFriendResults();
  }

  function showFriendError(message) {
    el.friendError.textContent = message;
    el.friendError.hidden = false;
  }

  /* ------------------------------------------------- ссылка-приглашение */

  /* Ссылка-приглашение: адрес текущей страницы с параметром ?friend=@username.
     Ник в ссылке — публичное поле паддока, а не учётные данные. */
  function padInviteUrl() {
    if (!PAD.username) return '';
    var base = window.location.origin + window.location.pathname;
    return base + '?friend=' + encodeURIComponent(PAD.username);
  }

  /* Копирование без Clipboard API (например, в http без secure context). */
  function padCopyFallback(text) {
    var area = null;
    try {
      area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', 'readonly');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch (error) {
      if (area && area.parentNode) area.parentNode.removeChild(area);
      return false;
    }
  }

  async function copyInviteLink() {
    if (!PAD.username) {
      toast('Сначала задайте свой @username в паддоке.', 'warn', { icon: 'warning' });
      openPaddockIdentityForm();
      return;
    }

    var url = padInviteUrl();
    var copied = false;

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch (error) {
      copied = false;
    }
    if (!copied) copied = padCopyFallback(url);

    if (copied) {
      toast('Ссылка-приглашение скопирована: ' + PAD.username + '.', 'success', { icon: 'check' });
    } else {
      toast('Скопируйте ссылку вручную: ' + url, 'info', { icon: 'info', duration: 9000 });
    }
  }

  /* Ник из адресной строки: ?friend=@username. */
  function padHandleFromQuery() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var raw = params.get('friend');
      return raw ? padHandle(raw) : '';
    } catch (error) {
      return '';
    }
  }

  /* Параметр убирается из адреса, чтобы перезагрузка не повторяла подсказку. */
  function padClearQueryParam() {
    try {
      if (!window.history || typeof window.history.replaceState !== 'function') return;
      var url = window.location.origin + window.location.pathname + window.location.hash;
      window.history.replaceState({}, '', url);
    } catch (error) {
      /* Параметр останется в адресе — на работу это не влияет. */
    }
  }

  /* Приглашение по ссылке: друга предлагаем добавить в паддок одной кнопкой.
     Добавление подтверждается пользователем — молчаливых правок не делаем. */
  function padOfferInvite() {
    var handle = padHandleFromQuery();
    if (!handle) return;
    padClearQueryParam();

    if (handle === PAD.username) {
      toast('Это ссылка-приглашение самого паддока.', 'info', { icon: 'info' });
      return;
    }
    if (padIsFriend(handle)) {
      toast('Этот друг уже в паддоке.', 'info', { icon: 'user' });
      return;
    }

    var row = PAD.profiles[handle];
    var name = (row && row.display_name) || handle.replace(/^@/, '');
    toast('Вас пригласили в паддок: ' + handle + '.', 'info', {
      icon: 'user',
      duration: 12000,
      action: {
        label: 'Добавить в паддок',
        onClick: function () { padAddFriend(handle, name); }
      }
    });
  }

  function removeFriend(friendId) {
    var index = state.friends.findIndex(function (friend) { return friend.id === friendId; });
    if (index < 0) return;

    var removed = state.friends[index];
    state.friends = state.friends.slice(0, index).concat(state.friends.slice(index + 1));
    STORE.saveFriends(state.friends);
    renderFriends();

    toast('Друг удалён: ' + removed.name, 'info', {
      icon: 'trash',
      duration: 6500,
      action: {
        label: 'Вернуть',
        onClick: function () {
          var insertAt = Math.min(index, state.friends.length);
          state.friends = state.friends.slice(0, insertAt).concat([removed], state.friends.slice(insertAt));
          STORE.saveFriends(state.friends);
          renderFriends();
          toast('Возвращён в паддок: ' + removed.name, 'success', { icon: 'undo' });
        }
      }
    });
  }

  /* ------------------------------------------------------------- predictor */

  var driverPickerCache = null;

  function driverPickers() {
    if (!driverPickerCache) {
      driverPickerCache = [
        { position: 'p1', label: 'Победитель', root: el.p1Picker, trigger: el.p1Trigger, panel: el.p1Panel, valueEl: el.p1TriggerValue, input: el.p1Select },
        { position: 'p2', label: 'Второе место', root: el.p2Picker, trigger: el.p2Trigger, panel: el.p2Panel, valueEl: el.p2TriggerValue, input: el.p2Select },
        { position: 'p3', label: 'Третье место', root: el.p3Picker, trigger: el.p3Trigger, panel: el.p3Panel, valueEl: el.p3TriggerValue, input: el.p3Select }
      ];
    }
    return driverPickerCache;
  }

  function pickerOpen(picker) {
    return Boolean(picker && picker.panel && picker.panel.hidden === false);
  }

  function closeDriverPicker(picker, focusTrigger) {
    if (!picker) return;
    picker.panel.hidden = true;
    picker.root.classList.remove('is-open');
    picker.trigger.setAttribute('aria-expanded', 'false');
    var card = picker.root.closest('.predictor-card');
    if (card) card.classList.remove('is-dropdown-open');
    if (focusTrigger) picker.trigger.focus();
  }

  function closeAllDriverPickers(except) {
    driverPickers().forEach(function (picker) {
      if (picker !== except && pickerOpen(picker)) closeDriverPicker(picker, false);
    });
  }

  function buildDriverOptions() {
    var groups = DATA.teams.map(function (team) {
      var drivers = DATA.drivers.filter(function (driver) { return driver.teamId === team.id; });
      if (!drivers.length) return '';

      var options = drivers.map(function (driver) {
        return '' +
          '<button class="driver-option" type="button" role="option" aria-selected="false" data-driver-id="' + esc(driver.id) + '" style="--driver-color:' + esc(team.accent) + '">' +
            '<span class="driver-option__bar" aria-hidden="true"></span>' +
            '<span class="driver-option__number">' + esc(driver.number) + '</span>' +
            '<span class="driver-option__copy">' +
              '<strong>' + esc(driverName(driver)) + '</strong>' +
              '<small>' + esc(driver.code) + '</small>' +
            '</span>' +
            '<span class="driver-option__check" aria-hidden="true">' + icon('check') + '</span>' +
          '</button>';
      }).join('');

      return '' +
        '<div class="driver-select__group" role="group" aria-label="' + esc(team.name) + '">' +
          '<p class="driver-select__group-label" aria-hidden="true"><i style="background:' + esc(team.accent) + '"></i>' + esc(team.name) + '</p>' +
          options +
        '</div>';
    }).join('');

    driverPickers().forEach(function (picker) {
      picker.panel.innerHTML = groups;
    });
  }

  function renderDriverPickerValue(picker, driverId) {
    var driver = getDriver(driverId);
    picker.input.value = driver ? driver.id : '';

    $all('[data-driver-id]', picker.panel).forEach(function (option) {
      var selected = Boolean(driver) && option.dataset.driverId === driver.id;
      option.classList.toggle('is-selected', selected);
      option.setAttribute('aria-selected', String(selected));
    });

    if (!driver) {
      picker.root.classList.remove('has-value');
      picker.valueEl.innerHTML = '<span class="driver-select__placeholder">Выберите пилота</span>';
      return;
    }

    var team = getTeam(driver.teamId);
    picker.root.classList.add('has-value');
    picker.valueEl.innerHTML = '' +
      '<span class="driver-select__driver">' +
        '<span class="driver-select__number">' + esc(driver.number) + '</span>' +
        '<span class="driver-select__name">' + esc(driverName(driver)) + '</span>' +
        '<span class="driver-select__team">' + esc(team.name) + '</span>' +
      '</span>';
  }

  function openDriverPicker(picker, focusOption) {
    closeAllDriverPickers(picker);
    picker.panel.hidden = false;
    picker.root.classList.add('is-open');
    picker.trigger.setAttribute('aria-expanded', 'true');
    var card = picker.root.closest('.predictor-card');
    if (card) card.classList.add('is-dropdown-open');

    if (focusOption) {
      var selected = picker.panel.querySelector('[data-driver-id][aria-selected="true"]');
      var target = selected || picker.panel.querySelector('[data-driver-id]');
      if (target) target.focus();
    }
  }

  function toggleDriverPicker(picker) {
    if (pickerOpen(picker)) closeDriverPicker(picker, true);
    else openDriverPicker(picker, true);
  }

  function selectDriverOption(picker, driverId) {
    renderDriverPickerValue(picker, driverId);
    updatePredictionHint();
    closeDriverPicker(picker, true);
  }

  function predictionValues() {
    return {
      p1: el.p1Select.value,
      p2: el.p2Select.value,
      p3: el.p3Select.value
    };
  }

  function markDuplicateSelects(values) {
    var counts = {};
    Object.keys(values).forEach(function (key) {
      if (values[key]) counts[values[key]] = (counts[values[key]] || 0) + 1;
    });
    driverPickers().forEach(function (picker) {
      picker.root.classList.remove('is-invalid');
      if (picker.input.value && counts[picker.input.value] > 1) picker.root.classList.add('is-invalid');
    });
  }

  function updatePredictionHint() {
    var values = predictionValues();
    var selected = [values.p1, values.p2, values.p3].filter(Boolean);
    var unique = selected.filter(function (value, index, list) { return list.indexOf(value) === index; });

    el.predictionHint.classList.remove('is-error', 'is-ready');
    driverPickers().forEach(function (picker) {
      picker.root.classList.remove('is-invalid');
    });

    if (selected.length < 3) {
      el.predictionHint.textContent = 'Выберите трёх разных пилотов.';
      return;
    }
    if (unique.length < 3) {
      el.predictionHint.textContent = 'Пилот не может занимать две позиции. Выберите другого.';
      el.predictionHint.classList.add('is-error');
      markDuplicateSelects(values);
      return;
    }
    el.predictionHint.textContent = 'Готово к фиксации. Прогноз сохранится локально.';
    el.predictionHint.classList.add('is-ready');
  }

  function renderSavedPrediction(prediction) {
    var rows = ['p1', 'p2', 'p3'].map(function (key, index) {
      var driver = getDriver(prediction[key]);
      var team = driver ? getTeam(driver.teamId) : getTeam('ferrari');
      return '' +
        '<div class="saved-podium__row" data-position="' + (index + 1) + '">' +
          '<span class="saved-podium__pos">P' + (index + 1) + '</span>' +
          '<span class="saved-podium__driver">' +
            '<strong>' + esc(driverName(driver)) + '</strong>' +
            '<small>' + esc(team.name) + (driver ? ' · <span class="driver-num">#' + esc(driver.number) + '</span>' : '') + '</small>' +
          '</span>' +
        '</div>';
    }).join('');

    var locked = predictionLocked(currentRace());
    var actions = locked
      ? '<p class="saved-prediction__locked">Гонка отмечена просмотренной — прогноз зафиксирован.</p>'
      : '<div class="saved-prediction__actions">' +
          '<button class="btn btn--secondary btn--sm" type="button" data-prediction-action="edit">' + icon('edit') + 'Изменить</button>' +
          '<button class="btn btn--ghost btn--sm btn--danger-text" type="button" data-prediction-action="clear">Сбросить</button>' +
        '</div>';

    /* Очки за прогноз считаются только по открытым итогам этапа. */
    var score = podiumPointsVisible() ? padPodiumPoints(prediction, padOfficialPodium()) : null;
    var scoreBlock = score
      ? '<div class="saved-prediction__score">' + scoreBadge(score) + '</div>'
      : '';

    /* Итог за сезон — отдельно от очков этого уикенда, чтобы было видно,
       где счёт за этап, а где за весь сезон. В режиме «Без спойлеров»
       сумма скрыта целиком. */
    var season = state.status.mode === 'recording' ? null : padSeasonPoints(padOwnSeasonPredictions());
    var seasonLine = season
      ? '<p class="saved-prediction__season">За сезон набрано ' + season.points + ' ' +
          pointsWord(season.points) + '.</p>'
      : '';

    el.savedPrediction.innerHTML = '' +
      '<div class="saved-prediction__head">' +
        '<span class="tag tag--success">' + icon('check') + 'зафиксирован</span>' +
        '<time class="saved-prediction__time">' + esc(formatStamp(prediction.savedAt)) + '</time>' +
      '</div>' +
      scoreBlock +
      seasonLine +
      '<div class="saved-podium">' + rows + '</div>' +
      actions;
  }

  function fillPredictionSelects(prediction) {
    closeAllDriverPickers();
    driverPickers().forEach(function (picker) {
      renderDriverPickerValue(picker, prediction ? prediction[picker.position] : '');
    });
    updatePredictionHint();
  }

  function renderPrediction() {
    var prediction = currentPrediction();
    var editing = state.predictionEditing;
    var locked = predictionLocked(currentRace());
    var showForm = (!prediction || editing) && !locked;

    el.predictionFormWrap.hidden = !showForm;
    el.predictionLocked.hidden = !(locked && !prediction);
    el.savedPrediction.hidden = !prediction || showForm;

    if (!showForm) closeAllDriverPickers();

    if (showForm) {
      if (prediction && editing) {
        fillPredictionSelects(prediction);
      } else {
        updatePredictionHint();
      }
      return;
    }

    if (prediction) renderSavedPrediction(prediction);
  }

  function savePrediction(event) {
    event.preventDefault();

    if (predictionLocked(currentRace())) {
      state.predictionEditing = false;
      renderPrediction();
      toast('Гонка отмечена просмотренной — прогноз зафиксирован.', 'info', { icon: 'shield' });
      return;
    }

    var values = predictionValues();
    var selected = [values.p1, values.p2, values.p3].filter(Boolean);
    var unique = selected.filter(function (value, index, list) { return list.indexOf(value) === index; });

    if (selected.length < 3) {
      updatePredictionHint();
      el.predictionHint.classList.add('is-error');
      el.predictionHint.textContent = 'Заполните все три позиции.';
      var empty = driverPickers().filter(function (picker) { return !picker.input.value; })[0];
      if (empty) empty.trigger.focus();
      toast('Прогноз не сохранён: заполните все три позиции.', 'error', { icon: 'warning' });
      return;
    }
    if (unique.length < 3) {
      updatePredictionHint();
      markDuplicateSelects(values);
      toast('Пилот не может занимать две позиции.', 'error', { icon: 'warning' });
      return;
    }

    var saved = STORE.savePrediction(state.raceId, values);
    if (!saved) {
      toast('Не удалось сохранить прогноз. Проверьте выбранных пилотов.', 'error', { icon: 'warning' });
      return;
    }
    state.predictions[state.raceId] = saved;
    state.predictionEditing = false;
    renderPrediction();
    renderStandings();
    padPublishPrediction(values);
    toast('Прогноз зафиксирован. Удачи на старте!', 'success', { icon: 'trophy' });
  }

  function editPrediction() {
    if (!currentPrediction()) return;
    if (predictionLocked(currentRace())) {
      toast('Гонка отмечена просмотренной — прогноз зафиксирован.', 'info', { icon: 'shield' });
      return;
    }
    state.predictionEditing = true;
    renderPrediction();
    window.setTimeout(function () {
      el.p1Trigger.focus();
      el.predictionFormWrap.scrollIntoView({ behavior: motionBehavior(), block: 'nearest' });
    }, 30);
  }

  function clearPrediction() {
    if (predictionLocked(currentRace())) return;
    STORE.clearPrediction(state.raceId);
    delete state.predictions[state.raceId];
    state.predictionEditing = false;
    fillPredictionSelects(null);
    renderPrediction();
    renderStandings();
    toast('Прогноз сброшен. Можно собрать новый.', 'info', { icon: 'refresh' });
  }

  /* ----------------------------------------------------------------- init */

  function cacheElements() {
    el.sourcePill = $('#sourcePill');
    el.sourceLabel = $('#sourceLabel');
    el.footerSourceLabel = $('#footerSourceLabel');
    el.tzChip = $('#tzChip');
    el.tzLabel = $('#tzLabel');
    el.tzDropdown = $('#tzDropdown');
    el.tzPanel = $('#tzPanel');
    el.tzSearch = $('#tzSearch');
    el.tzListbox = $('#tzListbox');
    el.tzSelect = $('#tzSelect');
    el.profileButton = $('#profileButton');
    el.themeToggle = $('#themeToggle');
    el.profileGuest = $('#profileGuest');
    el.profileAccountChip = $('#profileAccountChip');
    el.profileActionLabel = $('#profileActionLabel');
    el.profileTg = $('#profileTg');
    el.profileAvatar = $('#profileAvatar');
    el.profileName = $('#profileName');
    el.profileTeam = $('#profileTeam');
    el.profileTeamName = $('#profileTeamName');
    el.headerShield = $('#headerShield');
    el.headerShieldText = $('#headerShieldText');

    el.gpRound = $('#gpRound');
    el.gpFormat = $('#gpFormat');
    el.gpWeekend = $('#gpWeekend');
    el.gpTitle = $('#gpTitle');
    el.gpNameEn = $('#gpNameEn');
    el.gpCircuit = $('#gpCircuit');
    el.gpCountry = $('#gpCountry');
    el.statLength = $('#statLength');
    el.statLaps = $('#statLaps');
    el.statTurns = $('#statTurns');
    el.statDistance = $('#statDistance');
    el.predictorRound = $('#predictorRound');
    el.raceSelectBtn = $('#raceSelectBtn');
    el.raceSelectCC = $('#raceSelectCC');
    el.raceSelectName = $('#raceSelectName');
    el.racePanel = $('#racePanel');
    el.raceSearch = $('#raceSearch');
    el.racesList = $('#racesList');
    el.prevRaceBtn = $('#prevRaceBtn');
    el.nextRaceBtn = $('#nextRaceBtn');
    el.gpRoundMark = $('#gpRoundMark');
    el.trackVisual = $('#trackVisual');
    el.trackImage = $('#trackImage');
    el.trackSectionTitle = $('#trackSectionTitle');
    el.trackSectionMeta = $('#trackSectionMeta');
    el.trackNamesPreview = $('#trackNamesPreview');
    el.trackDetailsBtn = $('#trackDetailsBtn');
    el.trackDialog = $('#trackDialog');
    el.trackDialogTitle = $('#trackDialogTitle');
    el.trackDialogMeta = $('#trackDialogMeta');
    el.trackDialogImage = $('#trackDialogImage');
    el.trackDialogLegend = $('#trackDialogLegend');
    el.trackDialogNote = $('#trackDialogNote');
    el.closeTrackBtn = $('#closeTrackBtn');
    el.tzInline = $('#tzInline');
    el.timeModeControl = $('#timeModeControl');
    el.timeModeHint = $('#timeModeHint');
    el.timeModeLabel = $('#timeModeLabel');
    el.exportIcsBtn = $('#exportIcsBtn');

    el.sessionList = $('#sessionList');
    el.progressBar = $('#progressBar');
    el.progressHint = $('#progressHint');
    el.watchedCount = $('#watchedCount');
    el.watchedTotal = $('#watchedTotal');
    el.markAllSessionsBtn = $('#markAllSessionsBtn');

    el.resultsPanel = $('#resultsPanel');
    el.resultsBody = $('#resultsBody');
    el.resultsVeil = $('#resultsVeil');
    el.resultsVeilTitle = $('#resultsVeilTitle');
    el.resultsVeilText = $('#resultsVeilText');
    el.revealResultsBtn = $('#revealResultsBtn');
    el.gpStageLabel = $('#gpStageLabel');
    el.refreshDataBtn = $('#refreshDataBtn');

    el.statusControl = $('#statusControl');
    el.shieldBadge = $('#shieldBadge');
    el.shieldBadgeLabel = $('#shieldBadgeLabel');
    el.shieldDetail = $('#shieldDetail');
    el.shieldDetailEmoji = $('#shieldDetailEmoji');
    el.shieldDetailTitle = $('#shieldDetailTitle');
    el.shieldDetailText = $('#shieldDetailText');
    el.statusUpdatedAt = $('#statusUpdatedAt');

    el.predictionForm = $('#predictionForm');
    el.predictionFormWrap = $('#predictionFormWrap');
    el.p1Select = $('#p1Select');
    el.p2Select = $('#p2Select');
    el.p3Select = $('#p3Select');
    el.p1Picker = $('#p1Picker');
    el.p2Picker = $('#p2Picker');
    el.p3Picker = $('#p3Picker');
    el.p1Trigger = $('#p1Trigger');
    el.p2Trigger = $('#p2Trigger');
    el.p3Trigger = $('#p3Trigger');
    el.p1TriggerValue = $('#p1TriggerValue');
    el.p2TriggerValue = $('#p2TriggerValue');
    el.p3TriggerValue = $('#p3TriggerValue');
    el.p1Panel = $('#p1Panel');
    el.p2Panel = $('#p2Panel');
    el.p3Panel = $('#p3Panel');
    el.predictionHint = $('#predictionHint');
    el.predictionLocked = $('#predictionLocked');
    el.savedPrediction = $('#savedPrediction');
    el.savePredictionBtn = $('#savePredictionBtn');

    el.friendsGrid = $('#friendsGrid');
    el.friendsCount = $('#friendsCount');
    el.paddockStandings = $('#paddockStandings');
    el.friendForm = $('#friendForm');
    el.friendName = $('#friendName');
    el.friendTg = $('#friendTg');
    el.friendStatus = $('#friendStatus');
    el.friendError = $('#friendError');
    el.friendResults = $('#friendResults');

    el.paddockId = $('#paddockId');
    el.paddockIdChip = $('#paddockIdChip');
    el.paddockIdAvatar = $('#paddockIdAvatar');
    el.paddockIdName = $('#paddockIdName');
    el.paddockIdHandle = $('#paddockIdHandle');
    el.paddockIdForm = $('#paddockIdForm');
    el.paddockIdNameInput = $('#paddockIdNameInput');
    el.paddockIdHandleInput = $('#paddockIdHandleInput');
    el.paddockIdCancel = $('#paddockIdCancel');
    el.copyInviteBtn = $('#copyInviteBtn');

    el.profileModal = $('#profileModal');
    el.profileModalTitle = $('#profileModalTitle');
    el.profileModalDesc = $('#profileModalDesc');
    el.authStepper = $('#authStepper');
    el.authWelcomeStep = $('#authWelcomeStep');
    el.welcomeGuestBtn = $('#welcomeGuestBtn');
    el.welcomeEmailBtn = $('#welcomeEmailBtn');
    el.emailStep = $('#emailStep');
    el.emailForm = $('#emailForm');
    el.emailInput = $('#emailInput');
    el.emailHint = $('#emailHint');
    el.emailError = $('#emailError');
    el.emailSubmitBtn = $('#emailSubmitBtn');
    el.emailGuestBtn = $('#emailGuestBtn');
    el.emailPasswordInput = $('#emailPasswordInput');
    el.emailPasswordHint = $('#emailPasswordHint');
    el.emailPasswordError = $('#emailPasswordError');
    el.emailModeHint = $('#emailModeHint');
    el.magicLinkBtn = $('#magicLinkBtn');
    el.forgotPasswordBtn = $('#forgotPasswordBtn');
    el.authModeButtons = $all('[data-auth-mode]', el.emailStep);
    el.confirmStep = $('#confirmStep');
    el.confirmEmail = $('#confirmEmail');
    el.resendConfirmBtn = $('#resendConfirmBtn');
    el.confirmChangeEmailBtn = $('#confirmChangeEmailBtn');
    el.codeStep = $('#codeStep');
    el.codeForm = $('#codeForm');
    el.codeInput = $('#codeInput');
    el.codeError = $('#codeError');
    el.codeEmail = $('#codeEmail');
    el.codeSubmitBtn = $('#codeSubmitBtn');
    el.changeEmailBtn = $('#changeEmailBtn');
    el.profileStep = $('#profileStep');
    el.profileAccount = $('#profileAccount');
    el.accountAvatar = $('#accountAvatar');
    el.accountName = $('#accountName');
    el.accountTeam = $('#accountTeam');
    el.accountTeamName = $('#accountTeamName');
    el.accountEmail = $('#accountEmail');
    el.logoutBtn = $('#logoutBtn');
    el.profileHandleField = $('#profileHandleField');
    el.profileHandleInput = $('#profileHandleInput');
    el.profileHandleError = $('#profileHandleError');
    el.profileNameInput = $('#profileNameInput');
    el.profileNameError = $('#profileNameError');
    el.teamGrid = $('#teamGrid');
    el.skipProfileBtn = $('#skipProfileBtn');
    el.saveProfileBtn = $('#saveProfileBtn');
    el.profilePasswordBlock = $('#profilePasswordBlock');
    el.profilePasswordToggle = $('#profilePasswordToggle');
    el.passwordForm = $('#passwordForm');
    el.newPasswordInput = $('#newPasswordInput');
    el.newPasswordError = $('#newPasswordError');
    el.repeatPasswordInput = $('#repeatPasswordInput');
    el.repeatPasswordError = $('#repeatPasswordError');
    el.savePasswordBtn = $('#savePasswordBtn');
    el.cancelPasswordBtn = $('#cancelPasswordBtn');

    el.storageWarning = $('#storageWarning');
    el.toastRegion = $('#toastRegion');
  }

  function applyInitialState() {
    el.progressHint.setAttribute('aria-live', 'polite');
    el.predictionHint.setAttribute('aria-live', 'polite');
    if (!STORE.isAvailable()) {
      el.storageWarning.hidden = false;
    }
  }

  function bindEvents() {
    el.profileButton.addEventListener('click', function () {
      openProfileModal('edit');
    });

    el.themeToggle.addEventListener('click', toggleTheme);

    el.trackVisual.addEventListener('click', function () {
      openTrackDialog(el.trackVisual);
    });

    el.trackDetailsBtn.addEventListener('click', function () {
      openTrackDialog(el.trackDetailsBtn);
    });

    el.closeTrackBtn.addEventListener('click', closeTrackDialog);

    el.trackDialog.addEventListener('click', function (event) {
      if (event.target === el.trackDialog) closeTrackDialog();
    });

    el.trackDialog.addEventListener('close', function () {
      document.body.classList.remove('modal-open');
      if (state.trackFocus && typeof state.trackFocus.focus === 'function') {
        state.trackFocus.focus();
      }
    });

    el.profileModal.addEventListener('click', function (event) {
      var closer = event.target.closest('[data-close-modal]');
      if (closer) closeProfileModal(true);
    });

    var profileDialog = $('.modal__dialog', el.profileModal);
    if (profileDialog) {
      profileDialog.addEventListener('animationend', function (event) {
        if (event.target === profileDialog && state.modalClosing) finalizeProfileClose();
      });
    }

    el.welcomeEmailBtn.addEventListener('click', function () {
      state.authMode = 'signin';
      goToAuthStep('email');
    });

    el.welcomeGuestBtn.addEventListener('click', handleGuestChoice);
    el.emailGuestBtn.addEventListener('click', handleGuestChoice);
    el.emailForm.addEventListener('submit', handleEmailSubmit);
    el.magicLinkBtn.addEventListener('click', handleMagicLink);
    if (el.forgotPasswordBtn) el.forgotPasswordBtn.addEventListener('click', handleForgotPassword);
    el.authModeButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        state.authMode = button.dataset.authMode === 'signup' ? 'signup' : 'signin';
        clearFieldError(el.emailInput, el.emailError);
        clearFieldError(el.emailPasswordInput, el.emailPasswordError);
        renderAuthMode();
        renderAuthStep();
        window.requestAnimationFrame(function () {
          if (el.emailInput) el.emailInput.focus();
        });
      });
    });
    el.codeForm.addEventListener('submit', handleCodeSubmit);
    el.changeEmailBtn.addEventListener('click', handleChangeEmail);
    el.resendConfirmBtn.addEventListener('click', handleResendConfirmation);
    el.confirmChangeEmailBtn.addEventListener('click', handleConfirmChangeEmail);
    el.logoutBtn.addEventListener('click', handleLogout);

    el.emailInput.addEventListener('input', function () {
      clearFieldError(el.emailInput, el.emailError);
    });

    el.emailPasswordInput.addEventListener('input', function () {
      clearFieldError(el.emailPasswordInput, el.emailPasswordError);
    });

    el.profilePasswordToggle.addEventListener('click', togglePasswordForm);
    el.cancelPasswordBtn.addEventListener('click', collapsePasswordForm);
    el.passwordForm.addEventListener('submit', handlePasswordSubmit);
    el.newPasswordInput.addEventListener('input', function () {
      clearFieldError(el.newPasswordInput, el.newPasswordError);
    });
    el.repeatPasswordInput.addEventListener('input', function () {
      clearFieldError(el.repeatPasswordInput, el.repeatPasswordError);
    });

    /* Показать/скрыть пароль: своя кнопка «глазок» у каждого поля.
       Нативный индикатор браузера спрятан в CSS, поэтому состояние
       переключаем здесь и держим подпись для скринридеров. */
    $all('[data-pw-toggle]').forEach(function (button) {
      button.addEventListener('click', function () {
        var input = document.getElementById(button.dataset.pwToggle);
        if (!input) return;
        var visible = input.type === 'text';
        input.type = visible ? 'password' : 'text';
        button.setAttribute('aria-pressed', String(!visible));
        button.setAttribute('aria-label', visible ? 'Показать пароль' : 'Скрыть пароль');
      });
    });

    el.codeInput.addEventListener('input', function () {
      var digits = el.codeInput.value.replace(/\D/g, '').slice(0, 6);
      if (el.codeInput.value !== digits) el.codeInput.value = digits;
      clearFieldError(el.codeInput, el.codeError);
    });

    el.skipProfileBtn.addEventListener('click', function () {
      closeProfileModal(true);
    });

    el.teamGrid.addEventListener('click', function (event) {
      var option = event.target.closest('[data-team-option]');
      if (!option) return;
      state.selectedTeam = option.dataset.teamOption;
      renderTeamGrid();
      applyTeam(state.selectedTeam);
      var selected = el.teamGrid.querySelector('[data-team-option="' + state.selectedTeam + '"]');
      if (selected) selected.focus();
    });

    el.profileForm = $('#profileForm');
    el.profileForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var name = el.profileNameInput.value.replace(/\s+/g, ' ').trim().slice(0, 24);
      var signedIn = isSignedIn();
      var creating = Boolean(state.needsProfile);

      clearFieldError(el.profileNameInput, el.profileNameError);
      clearFieldError(el.profileHandleInput, el.profileHandleError);

      if (name.length < 2) {
        setFieldError(el.profileNameInput, el.profileNameError, 'Никнейм должен содержать минимум 2 символа.');
        return;
      }

      if (creating) {
        var handle = normalizeTelegram(el.profileHandleInput.value);
        if (!handle) {
          setFieldError(el.profileHandleInput, el.profileHandleError, 'Укажите Telegram-ник: латиница, цифры или подчёркивание.');
          return;
        }
        if (!TELEGRAM_HANDLE_RE.test(handle)) {
          setFieldError(el.profileHandleInput, el.profileHandleError, 'Ник в Telegram: от 5 до 32 символов, начинается с буквы, дальше латиница, цифры или _.');
          return;
        }
        if (!cloudEnabled()) {
          setFieldError(el.profileHandleInput, el.profileHandleError, 'Создание облачного профиля недоступно: Supabase не настроен.');
          return;
        }

        setBusy(el.saveProfileBtn, true);
        var check = await CLOUD.checkHandle(handle);
        if (!check.ok) {
          setBusy(el.saveProfileBtn, false);
          setFieldError(
            el.profileHandleInput,
            el.profileHandleError,
            check.code === 'handle_taken'
              ? 'Этот ник уже занят в облаке. Попробуйте другой.'
              : (check.message || 'Не удалось проверить ник в облаке. Попробуйте ещё раз.')
          );
          return;
        }

        var result = await CLOUD.bootstrapProfile({
          handle: handle,
          name: name,
          team: state.selectedTeam
        });
        setBusy(el.saveProfileBtn, false);

        if (!result.ok) {
          if (result.code === 'handle_taken') {
            setFieldError(el.profileHandleInput, el.profileHandleError, 'Этот ник уже занят в облаке. Попробуйте другой.');
          } else {
            setFieldError(el.profileNameInput, el.profileNameError, result.message || 'Не удалось создать профиль. Попробуйте ещё раз.');
          }
          return;
        }

        state.needsProfile = false;
        refreshFromStore();
        renderFromStore();
        padRefreshIdentity();
        closeProfileModal(false);
        toast('Профиль создан. В паддоке: ' + state.profile.name + ' · ' + state.profile.telegram + '.', 'success', { icon: 'user' });
        return;
      }

      state.profile = STORE.saveProfile({
        name: name,
        team: state.selectedTeam,
        onboarded: true
      });
      renderProfile();
      renderCloudStatus();
      padRefreshIdentity();
      closeProfileModal(false);
      toast(signedIn
        ? 'Профиль сохранён. В паддоке: ' + state.profile.name + ' · ' + state.profile.telegram + '.'
        : 'Профиль сохранён. В паддоке: ' + state.profile.name + '.', 'success', { icon: 'user' });
    });

    el.profileNameInput.addEventListener('input', function () {
      clearFieldError(el.profileNameInput, el.profileNameError);
    });

    if (el.profileHandleInput) {
      el.profileHandleInput.addEventListener('input', function () {
        clearFieldError(el.profileHandleInput, el.profileHandleError);
      });
    }

    el.statusControl.addEventListener('click', function (event) {
      var button = event.target.closest('[data-mode]');
      if (button) setStatus(button.dataset.mode);
    });

    // Race picker dropdown events
    el.raceSelectBtn.addEventListener('click', function () {
      toggleRaceDropdown();
    });

    el.raceSelectBtn.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openRaceDropdown();
      }
    });

    el.raceSearch.addEventListener('input', function () {
      buildRaceOptions(el.raceSearch.value);
      positionRacePanel();
    });

    el.raceSearch.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        var first = raceOptionButtons()[0];
        if (first) {
          event.preventDefault();
          first.focus();
        }
      } else if (event.key === 'Enter') {
        var match = raceOptionButtons()[0];
        if (match) {
          event.preventDefault();
          selectRace(match.dataset.raceId);
          closeRaceDropdown(true);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeRaceDropdown(true);
      }
    });

    el.racesList.addEventListener('click', function (event) {
      var option = event.target.closest('[data-race-id]');
      if (!option) return;
      selectRace(option.dataset.raceId);
      closeRaceDropdown(true);
    });

    el.racesList.addEventListener('keydown', function (event) {
      var options = raceOptionButtons();
      var focusedIndex = options.indexOf(document.activeElement);

      if (focusedIndex < 0) {
        if (event.key === 'ArrowDown' && options.length > 0) {
          event.preventDefault();
          options[0].focus();
        }
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        options[(focusedIndex + 1) % options.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (focusedIndex === 0) el.raceSearch.focus();
        else options[focusedIndex - 1].focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectRace(options[focusedIndex].dataset.raceId);
        closeRaceDropdown(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeRaceDropdown(true);
      } else if (event.key === 'Home') {
        event.preventDefault();
        options[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        options[options.length - 1].focus();
      }
    });

    document.addEventListener('click', function (event) {
      if (!state.raceDropdownOpen) return;
      if (el.racePanel.contains(event.target) || el.raceSelectBtn.contains(event.target)) return;
      closeRaceDropdown(false);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && state.raceDropdownOpen) {
        closeRaceDropdown(true);
      }
    });

    window.addEventListener('resize', positionRacePanel);
    window.addEventListener('scroll', positionRacePanel, true);

    el.prevRaceBtn.addEventListener('click', function () {
      var index = DATA.races.indexOf(currentRace());
      if (index > 0) selectRace(DATA.races[index - 1].id);
    });

    el.nextRaceBtn.addEventListener('click', function () {
      var index = DATA.races.indexOf(currentRace());
      if (index >= 0 && index < DATA.races.length - 1) selectRace(DATA.races[index + 1].id);
    });

    el.timeModeControl.addEventListener('click', function (event) {
      var button = event.target.closest('[data-time-mode]');
      if (button) setTimeMode(button.dataset.timeMode);
    });

    el.exportIcsBtn.addEventListener('click', downloadRaceIcs);

    el.statusControl.addEventListener('keydown', function (event) {
      var keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
      if (keys.indexOf(event.key) < 0) return;
      var buttons = $all('.segmented__btn', el.statusControl);
      var current = buttons.indexOf(document.activeElement);
      if (current < 0) return;

      event.preventDefault();
      var next = current;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current + buttons.length - 1) % buttons.length;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % buttons.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = buttons.length - 1;

      setStatus(buttons[next].dataset.mode);
      buttons[next].focus();
    });

    el.sessionList.addEventListener('change', function (event) {
      var checkbox = event.target.closest('[data-session-toggle]');
      if (!checkbox) return;

      var race = currentRace();
      var sessionId = checkbox.dataset.sessionToggle;
      var session = race.sessions.filter(function (item) { return item.id === sessionId; })[0];
      if (!session) return;

      var watchedMap = ensureRaceSessions(race.id);
      watchedMap[sessionId] = checkbox.checked;
      state.sessions = STORE.saveSessions(state.sessions);

      var row = checkbox.closest('.session');
      if (row) row.classList.toggle('is-watched', checkbox.checked);
      renderProgress();
      renderResults();
      renderStatus();
      renderFriends();
      renderPrediction();

      if (checkbox.checked) {
        toast('«' + session.name + '» отмечена как просмотренная.', 'success', { icon: 'check', duration: 2600 });
      } else {
        toast('Отметка «' + session.name + '» снята.', 'info', { icon: 'refresh', duration: 2600 });
      }

      if (checkbox.checked && watchedCount() === race.sessions.length &&
          state.status.mode === 'recording' && !state.unlockPrompted) {
        state.unlockPrompted = true;
        toast('Все сессии отмечены. Открыть итоги этапа?', 'info', {
          icon: 'shield',
          duration: 8000,
          action: {
            label: 'Открыть',
            onClick: function () { setStatus('watched'); }
          }
        });
      }
    });

    el.markAllSessionsBtn.addEventListener('click', function () {
      var race = currentRace();
      var total = race.sessions.length;
      if (total === 0) return;
      setAllSessionsWatched(watchedCount() !== total);
    });

    el.revealResultsBtn.addEventListener('click', function () {
      var action = el.revealResultsBtn.dataset.resultsAction;
      if (action === 'mark-watched') {
        var race = currentRace();
        var watchedMap = ensureRaceSessions(race.id);
        watchedMap.race = true;
        state.sessions = STORE.saveSessions(state.sessions);
        if (state.status.mode === 'recording') {
          state.status = STORE.saveStatus('watched');
        }
        state.unlockPrompted = false;
        renderSessions();
        renderProgress();
        renderResults();
        renderStatus();
        renderFriends();
        renderPrediction();
        toast('Гонка отмечена просмотренной. Итоги открыты.', 'success', { icon: 'check' });
        return;
      }
      if (action === 'open') {
        setStatus('watched');
      }
    });

    el.refreshDataBtn.addEventListener('click', function () {
      el.refreshDataBtn.disabled = true;
      el.refreshDataBtn.classList.add('is-loading');
      Promise.all([syncApi(true), padPull()]).then(function () {
        renderFriends();
      }).finally(function () {
        el.refreshDataBtn.disabled = false;
        el.refreshDataBtn.classList.remove('is-loading');
      });
    });

    // Timezone dropdown events
    el.tzChip.addEventListener('click', function () {
      toggleTimezoneDropdown();
    });

    if (el.tzSelect) {
      el.tzSelect.addEventListener('change', function () {
        selectTimezone(el.tzSelect.value);
      });
    }

    el.tzSearch.addEventListener('input', function () {
      filterTimezoneOptions(el.tzSearch.value);
    });

    el.tzListbox.addEventListener('click', function (event) {
      var option = event.target.closest('[data-tz-value]');
      if (option) selectTimezone(option.dataset.tzValue);
    });

    el.tzListbox.addEventListener('keydown', function (event) {
      var options = $all('[data-tz-value]', el.tzListbox);
      var focusedIndex = options.indexOf(document.activeElement);
      if (focusedIndex < 0) {
        if (event.key === 'ArrowDown' && options.length > 0) {
          event.preventDefault();
          options[0].focus();
        }
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        var next = (focusedIndex + 1) % options.length;
        options[next].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        var prev = (focusedIndex - 1 + options.length) % options.length;
        options[prev].focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (document.activeElement.dataset.tzValue) {
          selectTimezone(document.activeElement.dataset.tzValue);
        }
      } else if (event.key === 'Escape') {
        closeTimezoneDropdown();
        el.tzChip.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        options[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        options[options.length - 1].focus();
      }
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', function (event) {
      if (state.tzDropdownOpen &&
          !el.tzDropdown.contains(event.target)) {
        closeTimezoneDropdown();
      }
    });

    // Close dropdown on escape key
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && state.tzDropdownOpen) {
        closeTimezoneDropdown();
        el.tzChip.focus();
      }
    });

    el.predictionForm.addEventListener('submit', savePrediction);
    driverPickers().forEach(function (picker) {
      picker.trigger.addEventListener('click', function () {
        toggleDriverPicker(picker);
      });

      picker.trigger.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          openDriverPicker(picker, true);
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleDriverPicker(picker);
        } else if (event.key === 'Escape' && pickerOpen(picker)) {
          event.preventDefault();
          closeDriverPicker(picker, true);
        } else if (event.key === 'Tab' && pickerOpen(picker)) {
          closeDriverPicker(picker, false);
        }
      });

      picker.panel.addEventListener('click', function (event) {
        var option = event.target.closest('[data-driver-id]');
        if (!option) return;
        selectDriverOption(picker, option.dataset.driverId);
      });

      picker.panel.addEventListener('keydown', function (event) {
        var options = $all('[data-driver-id]', picker.panel);
        var index = options.indexOf(document.activeElement);

        if (event.key === 'ArrowDown') {
          event.preventDefault();
          if (options.length) options[(index + 1) % options.length].focus();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          if (options.length) options[index <= 0 ? options.length - 1 : index - 1].focus();
        } else if (event.key === 'Home') {
          event.preventDefault();
          if (options.length) options[0].focus();
        } else if (event.key === 'End') {
          event.preventDefault();
          if (options.length) options[options.length - 1].focus();
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (index >= 0) selectDriverOption(picker, options[index].dataset.driverId);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          closeDriverPicker(picker, true);
        } else if (event.key === 'Tab') {
          closeDriverPicker(picker, false);
        }
      });
    });

    document.addEventListener('click', function (event) {
      driverPickers().forEach(function (picker) {
        if (pickerOpen(picker) && !picker.root.contains(event.target)) {
          closeDriverPicker(picker, false);
        }
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      driverPickers().forEach(function (picker) {
        if (pickerOpen(picker)) closeDriverPicker(picker, true);
      });
    });

    el.savedPrediction.addEventListener('click', function (event) {
      var button = event.target.closest('[data-prediction-action]');
      if (!button) return;
      if (button.dataset.predictionAction === 'edit') editPrediction();
      if (button.dataset.predictionAction === 'clear') clearPrediction();
    });

    el.friendForm.addEventListener('submit', addFriend);

    /* Живой поиск: фильтр по уже добавленным друзьям сразу, а по базе
       профилей — с небольшой задержкой, чтобы не слать запрос на каждую букву. */
    el.friendName.addEventListener('input', function () {
      el.friendError.hidden = true;
      PAD.query = el.friendName.value;
      renderFriendResults();

      window.clearTimeout(PAD.searchTimer);
      var query = PAD.query.trim();
      if (!query) {
        PAD.remote = [];
        return;
      }
      PAD.searchTimer = window.setTimeout(function () {
        padSearchProfiles(query).then(function (rows) {
          PAD.remote = rows;
          renderFriendResults();
        });
      }, 260);
    });

    el.friendStatus.addEventListener('change', function () {
      el.friendError.hidden = true;
    });

    el.friendResults.addEventListener('click', function (event) {
      var addButton = event.target.closest('[data-friend-add]');
      if (addButton) {
        var handle = addButton.dataset.friendAdd;
        var row = PAD.profiles[handle] || null;
        padAddFriend(handle, row ? row.display_name : '');
        el.friendName.value = '';
        el.friendTg.value = '';
        PAD.query = '';
        PAD.remote = [];
        renderFriendResults();
        return;
      }
      var focusButton = event.target.closest('[data-friend-focus]');
      if (focusButton) {
        var card = el.friendsGrid.querySelector('[data-friend-id="' + focusButton.dataset.friendFocus + '"]');
        if (card) card.scrollIntoView({ behavior: motionBehavior(), block: 'center' });
        el.friendResults.hidden = true;
      }
    });

    /* Плашка идентификации: клик раскрывает короткую форму правки. */
    el.paddockIdChip.addEventListener('click', function () {
      if (el.paddockIdForm.hidden) openPaddockIdentityForm();
      else closePaddockIdentityForm();
    });

    el.paddockIdCancel.addEventListener('click', function () {
      closePaddockIdentityForm();
      renderPaddockIdentity();
    });

    el.paddockIdForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var handle = padHandle(el.paddockIdHandleInput.value);
      if (!handle) {
        toast('Укажите @username: латиница, цифры или подчёркивание, не короче 5 символов.', 'error', { icon: 'warning' });
        el.paddockIdHandleInput.focus();
        return;
      }
      var name = el.paddockIdNameInput.value.replace(/\s+/g, ' ').trim().slice(0, 24);
      PAD.username = handle;
      PAD.displayName = name;
      padSaveIdentity({ username: handle, displayName: name });
      renderPaddockIdentity();
      closePaddockIdentityForm();
      renderFriends();
      padPublishProfile();
      toast('Профиль паддока обновлён.', 'success', { icon: 'user' });
    });

    if (el.copyInviteBtn) el.copyInviteBtn.addEventListener('click', copyInviteLink);

    el.friendsGrid.addEventListener('click', function (event) {
      var removeButton = event.target.closest('[data-remove-friend]');
      if (removeButton) removeFriend(removeButton.dataset.removeFriend);
    });

    el.toastRegion.addEventListener('click', function (event) {
      var closeButton = event.target.closest('[data-toast-close]');
      if (closeButton) {
        var toastElement = closeButton.closest('.toast');
        if (toastElement) dismissToast(toastElement);
        return;
      }
      var actionButton = event.target.closest('[data-toast-action]');
      if (actionButton) {
        var id = actionButton.dataset.toastAction;
        var entry = toastActions[id];
        if (entry) entry();
        var toastElement2 = actionButton.closest('.toast');
        if (toastElement2) dismissToast(toastElement2);
        delete toastActions[id];
      }
    });

    document.addEventListener('keydown', function (event) {
      if (el.profileModal.hidden) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeProfileModal(true);
        return;
      }

      if (event.key === 'Tab') {
        var dialog = $('.modal__dialog', el.profileModal);
        if (!dialog) return;
        var focusable = $all('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])', dialog)
          .filter(function (node) { return node.offsetParent !== null; });
        if (!focusable.length) return;
        var first = focusable[0];
        var last = focusable[focusable.length - 1];

        if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    window.addEventListener('online', function () {
      syncApi(false);
    });

    window.addEventListener('offline', function () {
      state.api = { status: 'offline', manual: false, season: null, round: null, error: 'offline' };
      updateSourceUI();
    });

    // Leaving the tab cancels a hanging API probe; coming back re-checks the
    // overlay state so `inert` can never outlive a modal.
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        abortApiRequest();
      } else {
        reconcileOverlays();
      }
    });

    window.addEventListener('pageshow', function () {
      reconcileOverlays();
    });

    window.addEventListener('storage', function (event) {
      if (event.key === STORE.AUTH_KEY || event.key === STORE.KEYS.outbox) return;
      if (event.key && Object.keys(STORE.KEYS).every(function (key) { return STORE.KEYS[key] !== event.key; })) {
        return;
      }
      refreshFromStore();
      renderFromStore();
      toast('Состояние обновлено в другой вкладке.', 'info', { icon: 'refresh', duration: 3000 });
    });
  }

  /* ----------------------------------------------------------------- toast */

  var toastActions = {};
  var toastCounter = 0;

  function toast(message, variant, options) {
    options = options || {};
    var id = 'toast-' + (++toastCounter);
    var wrapper = document.createElement('div');
    wrapper.className = 'toast toast--' + (variant || 'info');
    wrapper.setAttribute('role', 'status');
    wrapper.dataset.toastId = id;

    var iconName = options.icon || (variant === 'error' ? 'warning' : variant === 'warn' ? 'info' : 'check');

    wrapper.innerHTML = '' +
      '<span class="toast__icon" aria-hidden="true">' + icon(iconName) + '</span>' +
      '<p class="toast__message"></p>' +
      '<button class="toast__close" type="button" data-toast-close aria-label="Закрыть уведомление">' + icon('x') + '</button>';

    wrapper.querySelector('.toast__message').textContent = message;

    if (options.action && typeof options.action.onClick === 'function') {
      var actionButton = document.createElement('button');
      actionButton.type = 'button';
      actionButton.className = 'toast__action';
      actionButton.setAttribute('data-toast-action', id);
      actionButton.textContent = options.action.label;
      wrapper.appendChild(actionButton);
      toastActions[id] = options.action.onClick;
    }

    while (el.toastRegion.children.length >= 3) {
      var oldest = el.toastRegion.firstElementChild;
      if (!oldest) break;
      delete toastActions[oldest.dataset.toastId];
      el.toastRegion.removeChild(oldest);
    }
    el.toastRegion.appendChild(wrapper);
    window.requestAnimationFrame(function () {
      wrapper.classList.add('is-visible');
    });

    var timer = window.setTimeout(function () {
      dismissToast(wrapper);
    }, options.duration || 4500);

    wrapper.addEventListener('mouseenter', function () {
      window.clearTimeout(timer);
    });
    wrapper.addEventListener('mouseleave', function () {
      timer = window.setTimeout(function () { dismissToast(wrapper); }, 1800);
    });
  }

  function dismissToast(toastElement) {
    if (!toastElement || toastElement.classList.contains('is-leaving')) return;
    toastElement.classList.add('is-leaving');
    var id = toastElement.dataset.toastId;
    window.setTimeout(function () {
      if (toastElement.parentNode) toastElement.parentNode.removeChild(toastElement);
      if (id) delete toastActions[id];
    }, 220);
  }

  /* ------------------------------------------------------------------ init */

  function init() {
    cacheElements();
    applyInitialState();
    buildDriverOptions();
    buildRaceOptions();

    var snapshot = STORE.init();
    state.profile = snapshot.profile;
    state.status = snapshot.status;
    state.sessions = snapshot.sessions;
    state.friends = snapshot.friends;
    state.predictions = snapshot.predictions;
    state.timeMode = snapshot.prefs.timeMode;
    state.userTimezone = snapshot.prefs.userTimezone;
    state.theme = snapshot.prefs.theme;
    state.raceId = snapshot.selectedRace || computeDefaultRaceId();
    STORE.saveSelectedRace(state.raceId);
    ensureRaceSessions(state.raceId);

    renderTheme();
    renderStatic();
    renderTimezone();
    applyTeam(state.profile.team);
    renderProfile();
    renderSessions();
    renderProgress();
    renderResults();
    renderStatus();
    fillPredictionSelects(null);
    renderPrediction();
    renderFriends();
    renderCloudStatus();
    bindEvents();
    initPaddock();
    initSystemThemeListener();
    updateSourceUI();

    syncApi(false);

    if (CLOUD && typeof CLOUD.onChange === 'function') {
      CLOUD.onChange(handleCloudChange);
    }

    function maybeOpenOnboarding() {
      if (state.profile.onboarded || state.needsProfile) return;
      window.setTimeout(function () {
        if (el.profileModal.hidden && !state.modalClosing && state.modalMode === null) {
          openProfileModal('onboarding');
        }
      }, 550);
    }

    if (CLOUD && typeof CLOUD.init === 'function') {
      CLOUD.init().then(function () {
        renderCloudStatus();
        maybeOpenOnboarding();
      }, function () {
        renderCloudStatus();
        maybeOpenOnboarding();
      });
    } else {
      maybeOpenOnboarding();
    }

    window.setInterval(function () {
      refreshSessionStates();
      renderResults();
      renderStatus();
      // Блокировка предиктора наступает после отметки гонки: обновляем карточку,
      // не сбрасывая открытую форму редактирования.
      if (!state.predictionEditing) renderPrediction();
    }, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
