/**
 * F1 Paddock — необязательный облачный слой Supabase.
 *
 * Работает поверх js/storage.js и не заменяет его: localStorage остаётся
 * быстрым кэшем и офлайн-хранилищем, а Supabase — источником истины после
 * входа. Пока js/config.js пуст или SDK недоступен, слой полностью выключен
 * и приложение ведёт себя как раньше.
 */
(function () {
  'use strict';

  var STORE = window.F1Store;
  var CONFIG = window.F1_SUPABASE || {};
  var KEYS = STORE.KEYS;
  var AUTH_KEY = STORE.AUTH_KEY;
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  var pendingEmail = '';
  var ready = false;
  var syncing = false;
  var online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
  var lastError = null;
  var initPromise = null;
  var sessionPromise = null;
  var pullPromise = null;
  var flushPromise = null;
  var flushTimer = null;
  var authSubscribed = false;
  var networkBound = false;
  var backgroundTimer = null;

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

  function getStatus() {
    return {
      enabled: isEnabled(),
      ready: ready,
      online: online,
      signedIn: Boolean(userId),
      hasSession: Boolean(sessionUser),
      email: email,
      pendingEmail: pendingEmail,
      syncing: syncing,
      error: lastError ? String(lastError.message || lastError) : null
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

  function subscribeAuth() {
    if (!client || authSubscribed) return;
    authSubscribed = true;
    client.auth.onAuthStateChange(function (event, session) {
      handleAuthEvent(event, session);
    });
  }

  function handleAuthEvent(event, session) {
    if (session && session.user) {
      sessionUser = session.user;
      email = session.user.email || '';
      pendingEmail = session.user.new_email || '';
      if (event === 'SIGNED_IN') {
        // Анонимная сессия создаётся ещё до bootstrap_profile, поэтому
        // «вход» в UI включаем только когда на сервере уже есть профиль.
        adoptIfProfileExists(session.user);
      } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        emit(event === 'USER_UPDATED' ? 'email' : 'session');
      }
      return;
    }

    if (event === 'SIGNED_OUT') {
      sessionUser = null;
      userId = null;
      email = '';
      pendingEmail = '';
      emit('signed-out');
    }
  }

  async function adoptIfProfileExists(user) {
    try {
      var exists = await hasProfile(user.id);
      if (!exists) {
        emit('session');
        return;
      }
      await adoptSession(user, { pull: true });
    } catch (error) {
      setError(error);
      emit('error');
    }
  }

  async function adoptSession(user, options) {
    sessionUser = user;
    userId = user.id;
    email = user.email || '';
    pendingEmail = user.new_email || '';
    clearError();

    if (options && options.pull) {
      var outbox = STORE.loadOutbox();
      if (Object.keys(outbox).length) {
        var pushed = await flushOutbox();
        // Не затираем офлайн-правки серверным снимком, пока очередь не ушла.
        if (!pushed.ok) {
          emit('auth');
          return;
        }
      }
      await pullAll();
    }
    emit('auth');
  }

  async function ensureSession() {
    if (sessionUser) return sessionUser;
    if (sessionPromise) return sessionPromise;

    sessionPromise = (async function () {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_disabled');

      var current = await cloud.auth.getSession();
      if (current.error) throw current.error;
      if (current.data && current.data.session && current.data.session.user) {
        sessionUser = current.data.session.user;
        return sessionUser;
      }

      var anonymous = await cloud.auth.signInAnonymously();
      if (anonymous.error) throw anonymous.error;
      if (!anonymous.data || !anonymous.data.user) throw new Error('anonymous_session_failed');
      sessionUser = anonymous.data.user;
      return sessionUser;
    })();

    try {
      return await sessionPromise;
    } finally {
      sessionPromise = null;
    }
  }

  async function hasProfile(uid) {
    var result = await client.from('profiles').select('id').eq('id', uid).maybeSingle();
    if (result.error) throw result.error;
    return Boolean(result.data);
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
        STORE.setWriteHook(onStoreWrite);

        var current = await cloud.auth.getSession();
        if (current.error) throw current.error;

        var session = current.data && current.data.session;
        if (session && session.user) {
          sessionUser = session.user;
          email = session.user.email || '';
          pendingEmail = session.user.new_email || '';

          // После «выхода в гостевой режим» сессия сохранена, но локальный
          // профиль без telegram. Не включаем вход автоматически.
          var profile = STORE.loadProfile();
          if (profile && profile.telegram) {
            await adoptSession(session.user, { pull: true });
          } else {
            emit('session-restored');
          }
        } else {
          emit('init');
        }

        ready = true;
        startBackgroundSync();
        return {
          ok: true,
          enabled: true,
          signedIn: Boolean(userId),
          pulled: Boolean(userId)
        };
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

    var insertPayload = {
      user_id: userId,
      time_mode: payload.time_mode,
      user_timezone: payload.user_timezone,
      theme: payload.theme,
      selected_race_id: payload.selected_race_id
    };
    var inserted = await client.from('user_prefs').insert(insertPayload);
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

  async function pullAll() {
    if (!isEnabled() || !userId || !client) return { ok: true, skipped: true };
    if (pullPromise) return pullPromise;

    syncing = true;
    emit('pull');

    pullPromise = (async function () {
      try {
        var results = await Promise.all([
          client.from('profiles')
            .select('telegram_handle,display_name,team_id,onboarded,signed_in_at,updated_at')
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
      authMethod: 'telegram-mock',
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

  async function checkHandle(handle) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var user = await ensureSession();
      var result = await client.rpc('is_handle_available', { candidate: handle });
      if (result.error) throw result.error;
      clearError();
      if (result.data === false) return { ok: false, code: 'handle_taken' };
      return { ok: true, userId: user.id };
    } catch (error) {
      setError(error);
      if (isNetworkError(error)) return { ok: true, localOnly: true, warning: 'network' };
      return { ok: false, code: 'cloud_error', message: error.message || String(error) };
    }
  }

  async function signInDemo(handle) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var user = await ensureSession();
      var existed = await hasProfile(user.id);
      var profile = STORE.loadProfile();
      var name = profile.name;
      var team = profile.team;

      // bootstrap_profile обновляет имя и команду при повторном входе.
      // Для существующего аккаунта передаём серверные значения, чтобы
      // гостевые локальные данные не перетёрли профиль.
      if (existed) {
        var current = await client.from('profiles')
          .select('display_name,team_id')
          .eq('id', user.id)
          .maybeSingle();
        if (!current.error && current.data) {
          name = current.data.display_name;
          team = current.data.team_id;
        }
      }

      var bootstrapped = await client.rpc('bootstrap_profile', {
        p_handle: handle,
        p_name: name,
        p_team: team
      });

      if (bootstrapped.error) {
        if (bootstrapped.error.code === '23505') {
          return { ok: false, code: 'handle_taken' };
        }
        throw bootstrapped.error;
      }

      sessionUser = user;
      userId = user.id;
      email = user.email || '';
      pendingEmail = user.new_email || '';
      clearError();

      if (existed) {
        await pullAll();
      } else {
        // Новый облачный аккаунт: сначала выгружаем гостевой снимок,
        // затем читаем канонический ответ сервера.
        await pushAll();
        await pullAll();
      }

      emit('auth');
      return { ok: true, userId: user.id, fresh: !existed };
    } catch (error) {
      setError(error);
      if (isNetworkError(error)) return { ok: true, localOnly: true, warning: 'network' };
      return { ok: false, code: 'cloud_error', message: error.message || String(error) };
    }
  }

  async function signInWithEmail(address) {
    if (!isEnabled()) return { ok: true, localOnly: true };

    try {
      var cloud = ensureClient();
      if (!cloud) throw new Error('cloud_unavailable');
      var result = await cloud.auth.signInWithOtp({
        email: address,
        options: {
          emailRedirectTo: redirectUrl(),
          shouldCreateUser: false
        }
      });
      if (result.error) throw result.error;
      clearError();
      return { ok: true, sent: true };
    } catch (error) {
      setError(error);
      return { ok: false, code: 'email_error', message: error.message || String(error) };
    }
  }

  async function attachEmail(address) {
    if (!isEnabled()) return { ok: true, localOnly: true };
    if (!userId || !client) return { ok: false, code: 'no_session' };

    try {
      var result = await client.auth.updateUser(
        { email: address },
        { emailRedirectTo: redirectUrl() }
      );
      if (result.error) throw result.error;

      var updatedUser = result.data && result.data.user;
      if (updatedUser) {
        sessionUser = updatedUser;
        email = updatedUser.email || '';
        pendingEmail = updatedUser.new_email || '';
      } else {
        pendingEmail = address;
      }
      clearError();
      emit('email');
      return { ok: true, pendingEmail: pendingEmail };
    } catch (error) {
      setError(error);
      return { ok: false, code: 'email_error', message: error.message || String(error) };
    }
  }

  async function signOut() {
    if (!isEnabled() || !client) return { ok: true, localOnly: true };

    try {
      if (email) {
        var result = await client.auth.signOut();
        if (result.error) throw result.error;
        userId = null;
        sessionUser = null;
        email = '';
        pendingEmail = '';
        emit('signed-out');
        return { ok: true, signedOut: true };
      }

      // Анонимный аккаунт без recovery-метода нельзя терять:
      // оставляем сессию, но показываем гостевой интерфейс.
      userId = null;
      emit('guest');
      return { ok: true, keptSession: true };
    } catch (error) {
      setError(error);
      return { ok: false, code: 'signout_error', message: error.message || String(error) };
    }
  }

  function hasRecovery() {
    return Boolean(email);
  }

  function getEmail() {
    return email;
  }

  function getPendingEmail() {
    return pendingEmail;
  }

  window.F1Cloud = {
    isEnabled: isEnabled,
    init: init,
    getStatus: getStatus,
    onChange: onChange,
    checkHandle: checkHandle,
    signInDemo: signInDemo,
    signInWithEmail: signInWithEmail,
    attachEmail: attachEmail,
    signOut: signOut,
    hasRecovery: hasRecovery,
    getEmail: getEmail,
    getPendingEmail: getPendingEmail,
    pullAll: pullAll,
    pushAll: pushAll,
    flushOutbox: flushOutbox
  };
})();
