/**
 * F1 Paddock — облачный слой Supabase.
 *
 * Авторизация: e-mail + пароль (signInWithPassword / signUp) и запасной
 * вход без пароля (OTP / magic link). После входа приложение читает профиль
 * из public.profiles. Если записи ещё нет, пользователь заполняет @ник, имя
 * и команду, после чего вызывается bootstrap_profile. localStorage остаётся
 * быстрым кэшем и офлайн-хранилищем, а Supabase — источником истины для
 * авторизованного пользователя.
 *
 * Пока js/config.js пуст или SDK недоступен, слой полностью выключен:
 * приложение работает локально, как раньше.
 */
(function () {
  'use strict';

  var STORE = window.F1Store;
  var CONFIG = window.F1_SUPABASE || {};
  var KEYS = STORE.KEYS;
  var AUTH_KEY = STORE.AUTH_KEY;
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  // Порядок важен: прогнозы уходят раньше отметок сессий, иначе серверный
  // триггер race_watched уже запретит вставку прогноза.
  var PUSH_ORDER = [
    KEYS.profile,
    KEYS.status,
    KEYS.predictions,
    KEYS.sessions,
    KEYS.friends,
    KEYS.prefs
  ];

  var client = null;
  var listeners = [];
  var sessionUser = null;
  var userId = null;
  var email = '';
  var ready = false;
  var syncing = false;
  var online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
  var lastError = null;
  var initPromise = null;
  var afterSignInPromise = null;
  var pullPromise = null;
  var flushPromise = null;
  var flushTimer = null;
  var authSubscribed = false;
  var networkBound = false;
  var backgroundTimer = null;
  var signOutInProgress = false;

  function isEnabled() {
    if (!CONFIG || CONFIG.enabled === false) return false;
    if (typeof CONFIG.url !== 'string' || !/^https?:\/\//i.test(CONFIG.url)) return false;
    if (typeof CONFIG.anonKey !== 'string' || CONFIG.anonKey.length < 20) return false;
    return Boolean(window.supabase && typeof window.supabase.createClient === 'function');
  }

  function isNetworkError(error) {
    if (!error) return false;
    var name = error.name || '';
    var message = String(error.message || error);
    if (name === 'AuthRetryableFetchError' || name === 'TypeError') return true;
    return /failed to fetch|networkerror|network error|load failed|fetch failed|timed out|timeout/i.test(message);
  }

  function setError(error) {
    lastError = error || null;
    if (isNetworkError(error)) online = false;
  }

  function clearError() {
    lastError = null;
    online = true;
  }

  function errorMessage(error) {
    return error && (error.message || String(error)) ? String(error.message || error) : 'Неизвестная ошибка';
  }

  function getStatus() {
    return {
      enabled: isEnabled(),
      ready: ready,
      online: online,
      signedIn: Boolean(userId),
      hasSession: Boolean(sessionUser),
      needsProfile: Boolean(sessionUser && !userId),
      email: email,
      syncing: syncing,
      error: lastError ? errorMessage(lastError) : null
    };
  }

  function emit(reason) {
    var status = getStatus();
    listeners.slice().forEach(function (listener) {
      try {
        listener(status, reason || 'update');
      } catch (error) {
        // Подписчик не должен ломать синхронизацию.
      }
    });
  }

  function onChange(listener) {
    if (typeof listener !== 'function') return function () {};
    listeners.push(listener);
    return function () {
      var index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    };
  }

  function redirectUrl() {
    return window.location.origin + window.location.pathname;
  }

  function newUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    var bytes = new Uint8Array(16);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = Array.prototype.map.call(bytes, function (byte) {
      return byte.toString(16).padStart(2, '0');
    }).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' +
      hex.slice(16, 20) + '-' + hex.slice(20);
  }

  function ensureClient() {
    if (client) return client;
    if (!isEnabled()) return null;
    client = window.supabase.createClient(CONFIG.url, CONFIG.anonKey, {
      auth: {
        storageKey: AUTH_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce'
      }
    });
    subscribeAuth();
    bindNetwork();
    return client;
  }

  /* Единственный экземпляр клиента Supabase на страницу. Публикуется наружу,
     чтобы слой паддока (js/app.js) работал через тот же клиент и ту же
     сессию. Второй GoTrueClient с тем же ключом хранилища (`f1_auth`)
     печатает в консоли «Multiple GoTrueClient instances detected ...» и
     может разойтись с основной сессией по состоянию. */
  function getClient() {
    return ensureClient();
  }

  function subscribeAuth() {
    if (!client || authSubscribed) return;
    authSubscribed = true;
    client.auth.onAuthStateChange(function (event, session) {
      handleAuthEvent(event, session);
    });
  }

  function handleAuthEvent(event, session) {
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session && session.user) {
      afterSignIn(session.user).catch(function (error) {
        setError(error);
        emit('error');
      });
      return;
    }

    /* Возврат по ссылке восстановления пароля: сессия уже есть, осталось
       задать новый пароль. */
    if (event === 'PASSWORD_RECOVERY' && session && session.user) {
      afterSignIn(session.user).then(function () {
        emit('password-recovery');
      }).catch(function (error) {
        setError(error);
        emit('error');
      });
      return;
    }

    if ((event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session && session.user) {
      sessionUser = session.user;
      email = session.user.email || '';
      emit('session');
      return;
    }

    if (event === 'SIGNED_OUT') {
      if (signOutInProgress) return;
      resetAuthState();
      emit('signed-out');
    }
  }

  function resetAuthState() {
    sessionUser = null;
    userId = null;
    email = '';
    ready = true;
    STORE.setWriteHook(null);
    STORE.clearOutbox();
  }

  async function fetchProfile(uid) {
    var result = await client
      .from('profiles')
      .select('id,telegram_handle,display_name,team_id,onboarded,signed_in_at,updated_at')
      .eq('id', uid)
      .maybeSingle();
    if (result.error) throw result.error;
    return result.data || null;
  }

  /**
   * Единая точка после появления сессии: magic link, OTP и восстановление
   * сессии при загрузке проходят здесь. Дубли вызовов схлопываются.
   */
  async function afterSignIn(user) {
    if (afterSignInPromise) return afterSignInPromise;

    afterSignInPromise = (async function () {
      sessionUser = user;
      email = user.email || '';
      var profile = await fetchProfile(user.id);

      if (!profile) {
        userId = null;
        ready = true;
        STORE.setWriteHook(null);
        clearError();
        emit('needs-profile');
        return { ok: true, needsProfile: true, email: email };
      }

      await adoptSession(user, profile, { pull: true });
      emit('auth');
      return { ok: true, needsProfile: false, email: email };
    })();

    try {
      return await afterSignInPromise;
    } finally {
      afterSignInPromise = null;
    }
  }

  async function adoptSession(user, profileRow, options) {
    sessionUser = user;
    userId = user.id;
    email = user.email || '';
    clearError();
    STORE.setWriteHook(onStoreWrite);

    if (options && options.pull) {
      var outbox = STORE.loadOutbox();
      if (Object.keys(outbox).length) {
        var pushed = await flushOutbox();
        // Не затираем офлайн-правки серверным снимком, пока очередь не ушла.
        if (!pushed.ok) return;
      }
      await pullAll(profileRow);
    }
  }

  async function init() {
    if (initPromise) return initPromise;

    initPromise = (async function () {
      if (!isEnabled()) {
        ready = true;
        emit('init');
        return { ok: true, enabled: false, localOnly: true };
      }

      try {
        var cloud = ensureClient();
        if (!cloud) throw new Error('cloud_unavailable');

        var current = await cloud.auth.getSession();
        if (current.error) throw current.error;

        ready = true;
        var session = current.data && current.data.session;
        if (session && session.user) {
          var result = await afterSignIn(session.user);
          startBackgroundSync();
          return {
            ok: true,
            enabled: true,
            signedIn: Boolean(userId),
            needsProfile: Boolean(result && result.needsProfile),
            email: email
          };
        }

        emit('init');
        startBackgroundSync();
        return { ok: true, enabled: true, signedIn: false, needsProfile: false };
      } catch (error) {
        setError(error);
        ready = true;
        emit('error');
        return { ok: false, enabled: true, error: error };
      }
    })();

    return initPromise;
  }

  function startBackgroundSync() {
    bindNetwork();
    if (backgroundTimer) return;
    backgroundTimer = window.setInterval(function () {
      if (userId && navigator.onLine) flushOutbox();
    }, 30000);
    if (userId && Object.keys(STORE.loadOutbox()).length) scheduleFlush(800);
  }

  function bindNetwork() {
    if (networkBound) return;
    networkBound = true;

    window.addEventListener('online', function () {
      online = true;
      emit('online');
      scheduleFlush(250);
    });

    window.addEventListener('offline', function () {
      online = false;
      emit('offline');
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') scheduleFlush(350);
    });
  }

  function onStoreWrite(key) {
    if (!userId) return;
    // selected_race_id живёт в user_prefs, поэтому отдельный ключ
    // не нужен: помечаем prefs, чтобы отправить оба поля одним запросом.
    STORE.markDirty(key === KEYS.selectedRace ? KEYS.prefs : key);
    scheduleFlush(650);
  }

  function scheduleFlush(delay) {
    if (!isEnabled() || !userId) return;
    if (flushTimer) window.clearTimeout(flushTimer);
    flushTimer = window.setTimeout(function () {
      flushTimer = null;
      flushOutbox();
    }, delay || 600);
  }

  async function flushOutbox() {
    if (!isEnabled() || !userId || !client) return { ok: true, skipped: true };
    if (!navigator.onLine) {
      online = false;
      emit('offline');
      return { ok: false, offline: true };
    }
    if (flushPromise) return flushPromise;

    var outbox = STORE.loadOutbox();
    var dirtyKeys = Object.keys(outbox);
    if (!dirtyKeys.length) return { ok: true, empty: true };

    flushPromise = (async function () {
      syncing = true;
      emit('sync');
      var failed = false;

      for (var index = 0; index < PUSH_ORDER.length; index += 1) {
        var key = PUSH_ORDER[index];
        if (dirtyKeys.indexOf(key) < 0) continue;
        var stamp = outbox[key];
        try {
          await pushKey(key);
          var current = STORE.loadOutbox();
          if (!current[key] || current[key] <= stamp) STORE.clearDirty(key);
        } catch (error) {
          failed = true;
          setError(error);
        }
      }

      syncing = false;
      if (!failed) clearError();
      emit(failed ? 'error' : 'synced');
      if (failed) scheduleFlush(15000);
      return { ok: !failed };
    })();

    try {
      return await flushPromise;
    } finally {
      flushPromise = null;
    }
  }

  async function pushAll() {
    if (!isEnabled() || !userId || !client) return { ok: true, skipped: true };
    syncing = true;
    emit('sync');
    var failed = false;

    for (var index = 0; index < PUSH_ORDER.length; index += 1) {
      var key = PUSH_ORDER[index];
      try {
        await pushKey(key);
        STORE.clearDirty(key);
      } catch (error) {
        failed = true;
        setError(error);
      }
    }

    syncing = false;
    if (!failed) clearError();
    emit(failed ? 'error' : 'synced');
    return { ok: !failed };
  }

  async function pushKey(key) {
    if (key === KEYS.profile) return pushProfile();
    if (key === KEYS.status) return pushStatus();
    if (key === KEYS.sessions) return pushSessions();
    if (key === KEYS.friends) return pushFriends();
    if (key === KEYS.predictions) return pushPredictions();
    if (key === KEYS.prefs || key === KEYS.selectedRace) return pushPrefs();
    return null;
  }

  async function pushProfile() {
    var profile = STORE.loadProfile();
    var result = await client.from('profiles').update({
      display_name: profile.name,
      team_id: profile.team,
      onboarded: profile.onboarded === true
    }).eq('id', userId).select('id');

    if (result.error) throw result.error;
    if (!result.data || !result.data.length) throw new Error('profile_missing');
  }

  async function pushStatus() {
    var status = STORE.loadStatus();
    var updated = await client.from('user_status')
      .update({ mode: status.mode })
      .eq('user_id', userId)
      .select('user_id');

    if (updated.error) throw updated.error;
    if (updated.data && updated.data.length) return;

    var inserted = await client.from('user_status').insert({
      user_id: userId,
      mode: status.mode
    });
    if (inserted.error) throw inserted.error;
  }

  async function pushPrefs() {
    var prefs = STORE.loadPrefs();
    var selectedRace = STORE.loadSelectedRace() || null;
    var payload = {
      time_mode: prefs.timeMode,
      user_timezone: prefs.userTimezone,
      theme: prefs.theme,
      selected_race_id: selectedRace
    };

    var updated = await client.from('user_prefs')
      .update(payload)
      .eq('user_id', userId)
      .select('user_id');

    if (updated.error) throw updated.error;
    if (updated.data && updated.data.length) return;

    var inserted = await client.from('user_prefs').insert({
      user_id: userId,
      time_mode: payload.time_mode,
      user_timezone: payload.user_timezone,
      theme: payload.theme,
      selected_race_id: payload.selected_race_id
    });
    if (inserted.error) throw inserted.error;
  }

  async function pushPredictions() {
    var predictions = STORE.loadPredictions();
    var desired = Object.keys(predictions).map(function (raceId) {
      var entry = predictions[raceId];
      return {
        user_id: userId,
        race_id: entry.raceId,
        p1: entry.p1,
        p2: entry.p2,
        p3: entry.p3
      };
    });

    var existingResult = await client.from('predictions')
      .select('race_id')
      .eq('user_id', userId);
    if (existingResult.error) throw existingResult.error;

    var existing = {};
    (existingResult.data || []).forEach(function (row) { existing[row.race_id] = true; });

    var desiredMap = {};
    desired.forEach(function (row) { desiredMap[row.race_id] = true; });

    var toInsert = desired.filter(function (row) { return !existing[row.race_id]; });
    var toUpdate = desired.filter(function (row) { return existing[row.race_id]; });
    var toDelete = Object.keys(existing).filter(function (raceId) { return !desiredMap[raceId]; });

    if (toInsert.length) {
      var inserted = await client.from('predictions').insert(toInsert);
      if (inserted.error) throw inserted.error;
    }

    for (var index = 0; index < toUpdate.length; index += 1) {
      var row = toUpdate[index];
      var updated = await client.from('predictions')
        .update({ p1: row.p1, p2: row.p2, p3: row.p3 })
        .eq('user_id', userId)
        .eq('race_id', row.race_id);
      if (updated.error) throw updated.error;
    }

    for (var removeIndex = 0; removeIndex < toDelete.length; removeIndex += 1) {
      var removed = await client.from('predictions')
        .delete()
        .eq('user_id', userId)
        .eq('race_id', toDelete[removeIndex]);
      if (removed.error) throw removed.error;
    }
  }

  async function pushSessions() {
    var sessions = STORE.loadSessions();
    var desired = [];

    Object.keys(sessions).forEach(function (raceId) {
      var marks = sessions[raceId] || {};
      Object.keys(marks).forEach(function (sessionId) {
        if (marks[sessionId] === true) {
          desired.push({
            user_id: userId,
            race_id: raceId,
            session_id: sessionId,
            watched: true
          });
        }
      });
    });

    var existingResult = await client.from('race_session_marks')
      .select('race_id,session_id,watched')
      .eq('user_id', userId);
    if (existingResult.error) throw existingResult.error;

    var existing = {};
    (existingResult.data || []).forEach(function (row) {
      existing[row.race_id + '\u0000' + row.session_id] = row.watched === true;
    });

    var desiredMap = {};
    desired.forEach(function (row) {
      desiredMap[row.race_id + '\u0000' + row.session_id] = true;
    });

    var toInsert = desired.filter(function (row) {
      return !Object.prototype.hasOwnProperty.call(existing, row.race_id + '\u0000' + row.session_id);
    });
    var toUpdate = desired.filter(function (row) {
      var key = row.race_id + '\u0000' + row.session_id;
      return Object.prototype.hasOwnProperty.call(existing, key) && existing[key] !== true;
    });
    var toDelete = (existingResult.data || []).filter(function (row) {
      return !desiredMap[row.race_id + '\u0000' + row.session_id];
    });

    if (toInsert.length) {
      var inserted = await client.from('race_session_marks').insert(toInsert);
      if (inserted.error) throw inserted.error;
    }

    for (var index = 0; index < toUpdate.length; index += 1) {
      var row = toUpdate[index];
      var updated = await client.from('race_session_marks')
        .update({ watched: true })
        .eq('user_id', userId)
        .eq('race_id', row.race_id)
        .eq('session_id', row.session_id);
      if (updated.error) throw updated.error;
    }

    for (var removeIndex = 0; removeIndex < toDelete.length; removeIndex += 1) {
      var stale = toDelete[removeIndex];
      var removed = await client.from('race_session_marks')
        .delete()
        .eq('user_id', userId)
        .eq('race_id', stale.race_id)
        .eq('session_id', stale.session_id);
      if (removed.error) throw removed.error;
    }
  }

  async function pushFriends() {
    var friends = STORE.loadFriends();
    var idsChanged = false;

    friends.forEach(function (friend) {
      if (!UUID_RE.test(friend.id)) {
        friend.id = newUuid();
        idsChanged = true;
      }
    });

    if (idsChanged) {
      // Локальная замена id не должна считаться пользовательской правкой.
      var wasSuspended = STORE.isSyncSuspended();
      STORE.setSyncSuspended(true);
      try {
        STORE.saveFriends(friends);
      } finally {
        STORE.setSyncSuspended(wasSuspended);
      }
    }

    var existingResult = await client.from('friends')
      .select('id')
      .eq('owner_id', userId);
    if (existingResult.error) throw existingResult.error;

    var existing = {};
    (existingResult.data || []).forEach(function (row) { existing[row.id] = true; });

    var desiredMap = {};
    friends.forEach(function (friend) { desiredMap[friend.id] = true; });

    var toInsert = friends.filter(function (friend) { return !existing[friend.id]; });
    var toUpdate = friends.filter(function (friend) { return existing[friend.id]; });
    var toDelete = Object.keys(existing).filter(function (id) { return !desiredMap[id]; });

    if (toInsert.length) {
      var inserted = await client.from('friends').insert(toInsert.map(function (friend) {
        return {
          id: friend.id,
          owner_id: userId,
          name: friend.name,
          telegram_handle: friend.tg,
          status: friend.status,
          note: friend.note,
          is_mock: friend.mock === true
        };
      }));
      if (inserted.error) throw inserted.error;
    }

    for (var index = 0; index < toUpdate.length; index += 1) {
      var friend = toUpdate[index];
      var updated = await client.from('friends')
        .update({
          name: friend.name,
          telegram_handle: friend.tg,
          status: friend.status,
          note: friend.note
        })
        .eq('id', friend.id)
        .eq('owner_id', userId);
      if (updated.error) throw updated.error;
    }

    for (var removeIndex = 0; removeIndex < toDelete.length; removeIndex += 1) {
      var removed = await client.from('friends')
        .delete()
        .eq('id', toDelete[removeIndex])
        .eq('owner_id', userId);
      if (removed.error) throw removed.error;
    }
  }

  async function pullAll(knownProfileRow) {
    if (!isEnabled() || !userId || !client) return { ok: true, skipped: true };
    if (pullPromise) return pullPromise;

    syncing = true;
    emit('pull');

    pullPromise = (async function () {
      try {
        var results = await Promise.all([
          knownProfileRow
            ? Promise.resolve({ data: knownProfileRow, error: null })
            : client.from('profiles')
                .select('id,telegram_handle,display_name,team_id,onboarded,signed_in_at,updated_at')
                .eq('id', userId)
                .maybeSingle(),
          client.from('user_status')
            .select('mode,updated_at')
            .eq('user_id', userId)
            .maybeSingle(),
          client.from('race_session_marks')
            .select('race_id,session_id,watched')
            .eq('user_id', userId),
          client.from('predictions')
            .select('race_id,p1,p2,p3,saved_at')
            .eq('user_id', userId),
          client.from('friends')
            .select('id,name,telegram_handle,status,note,is_mock,created_at')
            .eq('owner_id', userId)
            .order('created_at', { ascending: true }),
          client.from('user_prefs')
            .select('time_mode,user_timezone,theme,selected_race_id')
            .eq('user_id', userId)
            .maybeSingle()
        ]);

        for (var index = 0; index < results.length; index += 1) {
          if (results[index].error) throw results[index].error;
        }

        var profileRow = results[0].data;
        if (!profileRow) {
          clearError();
          return { ok: true, empty: true };
        }

        var snapshot = buildSnapshot(
          profileRow,
          results[1].data,
          results[2].data || [],
          results[3].data || [],
          results[4].data || [],
          results[5].data
        );

        STORE.applyCloudSnapshot(snapshot);
        clearError();

        if (!results[1].data) STORE.markDirty(KEYS.status);
        if (!results[5].data) STORE.markDirty(KEYS.prefs);
        if (!results[1].data || !results[5].data) scheduleFlush(1200);

        return { ok: true };
      } catch (error) {
        setError(error);
        return { ok: false, error: error };
      } finally {
        syncing = false;
        emit('pulled');
      }
    })();

    try {
      return await pullPromise;
    } finally {
      pullPromise = null;
    }
  }

  function buildSnapshot(profile, status, marks, predictions, friends, prefs) {
    var snapshot = {};

    snapshot[KEYS.profile] = {
      name: profile.display_name,
      team: profile.team_id,
      onboarded: profile.onboarded === true,
      updatedAt: profile.updated_at || null,
      telegram: profile.telegram_handle,
      authMethod: 'email',
      signedInAt: profile.signed_in_at || null
    };

    snapshot[KEYS.status] = status
      ? { mode: status.mode, updatedAt: status.updated_at || null }
      : STORE.loadStatus();

    var sessions = {};
    marks.forEach(function (row) {
      if (row.watched !== true) return;
      if (!sessions[row.race_id]) sessions[row.race_id] = {};
      sessions[row.race_id][row.session_id] = true;
    });
    snapshot[KEYS.sessions] = sessions;

    var predictionMap = {};
    predictions.forEach(function (row) {
      predictionMap[row.race_id] = {
        raceId: row.race_id,
        p1: row.p1,
        p2: row.p2,
        p3: row.p3,
        savedAt: row.saved_at
      };
    });
    snapshot[KEYS.predictions] = predictionMap;

    snapshot[KEYS.friends] = friends.map(function (row) {
      return {
        id: row.id,
        name: row.name,
        tg: row.telegram_handle,
        status: row.status,
        note: row.note,
        createdAt: row.created_at,
        mock: row.is_mock === true
      };
    });

    snapshot[KEYS.prefs] = prefs
      ? { timeMode: prefs.time_mode, userTimezone: prefs.user_timezone, theme: prefs.theme }
      : STORE.loadPrefs();

    snapshot[KEYS.selectedRace] = prefs && prefs.selected_race_id
      ? prefs.selected_race_id
      : null;

    return snapshot;
  }

  async function sendEmailCode(address) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.signInWithOtp({
        email: address,
        options: { emailRedirectTo: redirectUrl() }
      });
      if (result.error) throw result.error;
      clearError();
      return { ok: true, email: address };
    } catch (error) {
      setError(error);
      if (isNetworkError(error)) {
        return { ok: false, code: 'network', message: 'Нет связи с облаком. Проверьте интернет и попробуйте снова.' };
      }
      return { ok: false, code: 'email_error', message: errorMessage(error) };
    }
  }

  /**
   * Человекочитаемые ошибки Supabase Auth. Коды ошибок SDK меняются между
   * версиями, поэтому основной признак — текст сообщения.
   */
  function authFailure(error) {
    setError(error);
    if (isNetworkError(error)) {
      return { ok: false, code: 'network', message: 'Нет связи с облаком. Проверьте интернет и попробуйте снова.' };
    }

    var message = errorMessage(error);
    if (/invalid login credentials|invalid_credentials/i.test(message)) {
      return { ok: false, code: 'invalid_credentials', message: 'Неверный e-mail или пароль. Проверьте данные или войдите по ссылке.' };
    }
    if (/email not confirmed|email_not_confirmed/i.test(message)) {
      return { ok: false, code: 'email_not_confirmed', message: 'Почта ещё не подтверждена. Откройте ссылку из письма или запросите подтверждение снова.' };
    }
    if (/user already registered|user_already_exists/i.test(message)) {
      return { ok: false, code: 'user_exists', message: 'Аккаунт с таким e-mail уже существует. Войдите с паролем или по ссылке.' };
    }
    if (/password should be at least|weak_password|password.*(characters|symbols)/i.test(message)) {
      return { ok: false, code: 'weak_password', message: 'Пароль слишком короткий или простой. Используйте не меньше 8 символов.' };
    }
    return { ok: false, code: 'auth_error', message: message };
  }

  async function signInWithPassword(address, password) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.signInWithPassword({
        email: address,
        password: password
      });
      if (result.error) throw result.error;

      var user = result.data && (result.data.user || (result.data.session && result.data.session.user));
      if (!user) throw new Error('session_missing');

      clearError();
      return await afterSignIn(user);
    } catch (error) {
      return authFailure(error);
    }
  }

  async function signUpWithPassword(address, password) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.signUp({
        email: address,
        password: password,
        options: { emailRedirectTo: redirectUrl() }
      });
      if (result.error) throw result.error;

      var session = result.data && result.data.session;
      var user = result.data && result.data.user;
      if (session && (session.user || user)) {
        clearError();
        return await afterSignIn(session.user || user);
      }

      // Подтверждение почты включено: сессии ещё нет, ждём перехода по ссылке.
      clearError();
      return { ok: true, needsConfirmation: true, email: address };
    } catch (error) {
      return authFailure(error);
    }
  }

  async function resendConfirmation(address) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.resend({
        type: 'signup',
        email: address,
        options: { emailRedirectTo: redirectUrl() }
      });
      if (result.error) throw result.error;
      clearError();
      return { ok: true, email: address };
    } catch (error) {
      return authFailure(error);
    }
  }

  /* Сброс пароля: письмо со ссылкой возвращает пользователя ровно туда же,
     откуда он ушёл, — на текущий origin + pathname, без лишних параметров и
     без чужого домена. */
  async function sendPasswordReset(address) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.resetPasswordForEmail(address, {
        redirectTo: redirectUrl()
      });
      if (result.error) throw result.error;
      clearError();
      return { ok: true, email: address };
    } catch (error) {
      return authFailure(error);
    }
  }

  async function updatePassword(password) {
    if (!isEnabled()) return { ok: true, localOnly: true };
    if (!sessionUser) {
      return { ok: false, code: 'no_session', message: 'Сессия не найдена. Войдите заново и повторите.' };
    }

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.updateUser({ password: password });
      if (result.error) throw result.error;
      clearError();
      emit('session');
      return { ok: true };
    } catch (error) {
      return authFailure(error);
    }
  }

  async function verifyEmailCode(address, token) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.verifyOtp({
        email: address,
        token: token,
        type: 'email'
      });
      if (result.error) throw result.error;

      var user = result.data && (result.data.user || (result.data.session && result.data.session.user));
      if (!user) throw new Error('session_missing');

      clearError();
      return await afterSignIn(user);
    } catch (error) {
      setError(error);
      if (isNetworkError(error)) {
        return { ok: false, code: 'network', message: 'Нет связи с облаком. Проверьте интернет и попробуйте снова.' };
      }
      return { ok: false, code: 'invalid_code', message: errorMessage(error) };
    }
  }

  async function checkHandle(handle) {
    if (!isEnabled() || !client) return { ok: true, localOnly: true };
    if (!sessionUser) return { ok: false, code: 'no_session' };

    try {
      var result = await client.rpc('is_handle_available', { candidate: handle });
      if (result.error) throw result.error;
      clearError();
      return { ok: result.data !== false, code: result.data === false ? 'handle_taken' : null };
    } catch (error) {
      setError(error);
      if (isNetworkError(error)) {
        return { ok: false, code: 'network', message: 'Нет связи с облаком. Проверьте интернет и попробуйте снова.' };
      }
      return { ok: false, code: 'cloud_error', message: errorMessage(error) };
    }
  }

  async function bootstrapProfile(input) {
    if (!isEnabled() || !client) return { ok: true, localOnly: true };
    if (!sessionUser) return { ok: false, code: 'no_session' };

    var handle = input && input.handle;
    var name = input && input.name;
    var team = input && input.team;

    try {
      // Имя и команда сохраняются локально заранее: pushAll отправит их
      // вместе с остальным гостевым снимком сразу после создания профиля.
      STORE.saveProfile({ name: name, team: team, onboarded: true });

      var result = await client.rpc('bootstrap_profile', {
        p_handle: handle,
        p_name: name,
        p_team: team
      });

      if (result.error) {
        if (result.error.code === '23505') return { ok: false, code: 'handle_taken' };
        throw result.error;
      }

      userId = sessionUser.id;
      email = sessionUser.email || '';
      STORE.setWriteHook(onStoreWrite);
      STORE.saveProfile({
        telegram: handle,
        authMethod: 'email',
        signedInAt: new Date().toISOString(),
        onboarded: true
      });

      await pushAll();
      await pullAll();
      clearError();
      emit('auth');
      return { ok: true, needsProfile: false, email: email };
    } catch (error) {
      setError(error);
      if (isNetworkError(error)) {
        return { ok: false, code: 'network', message: 'Нет связи с облаком. Профиль не создан, попробуйте снова.' };
      }
      return { ok: false, code: 'cloud_error', message: errorMessage(error) };
    }
  }

  async function signOut() {
    if (!isEnabled() || !client) {
      resetAuthState();
      emit('signed-out');
      return { ok: true, localOnly: true };
    }

    var failure = null;
    signOutInProgress = true;
    try {
      var result = await client.auth.signOut();
      if (result.error) failure = result.error;
    } catch (error) {
      failure = error;
    }

    if (failure) {
      // Даже без сети локальная сессия должна быть удалена.
      try {
        await client.auth.signOut({ scope: 'local' });
      } catch (error) {
        // Локальная очистка ниже всё равно выполнится.
      }
    }

    signOutInProgress = false;
    resetAuthState();
    clearError();
    emit('signed-out');
    return { ok: true, warning: failure ? errorMessage(failure) : null };
  }

  window.F1Cloud = {
    isEnabled: isEnabled,
    init: init,
    getClient: getClient,
    getStatus: getStatus,
    onChange: onChange,
    sendEmailCode: sendEmailCode,
    verifyEmailCode: verifyEmailCode,
    signInWithPassword: signInWithPassword,
    signUpWithPassword: signUpWithPassword,
    resendConfirmation: resendConfirmation,
    sendPasswordReset: sendPasswordReset,
    updatePassword: updatePassword,
    checkHandle: checkHandle,
    bootstrapProfile: bootstrapProfile,
    signOut: signOut,
    getEmail: function () { return email; },
    pullAll: pullAll,
    pushAll: pushAll,
    flushOutbox: flushOutbox
  };
})();
