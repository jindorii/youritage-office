/* ============================================================
   유리티지 스튜디오 · 새 소식 알림
   ------------------------------------------------------------
   페이지가 열려 있는 동안에만 동작합니다. (창을 닫으면 오지 않아요)
   - AI 비서가 올린 새 글, 새로 생긴 '내 차례' 할 일을 알려 줍니다.
   - 탭 제목의 안 읽은 개수는 항상, 소리·알림창은 '알림 켜기'를 눌렀을 때만 나옵니다.
   - 처음 불러온 글, 이 창에서 직접 올린 글, 대표님 글은 알리지 않습니다.
   ============================================================ */
(function () {
  'use strict';

  var PREF_KEY = 'youritage-studio-notify';
  var baseTitle = document.title;

  var button = null;
  var openTab = function () {};
  var showToast = function () {};

  var enabled = readPref();
  var unread = 0;
  var seenMessages = null;   // { id: true } · 첫 수신 전에는 null
  var oldestSeen = 0;
  var openTurns = null;      // 아직 끝나지 않은 '내 차례' 할 일 { id: true }
  var audio = null;

  function readPref() {
    try { return localStorage.getItem(PREF_KEY) === 'on'; } catch (e) { return false; }
  }

  function writePref() {
    try { localStorage.setItem(PREF_KEY, enabled ? 'on' : 'off'); } catch (e) { /* 무시 */ }
  }

  function permission() {
    return ('Notification' in window) ? window.Notification.permission : 'unsupported';
  }

  function isWatching() {
    return document.visibilityState === 'visible' && document.hasFocus();
  }

  /* ── 표시 ─────────────────────────────────────── */
  function renderTitle() {
    document.title = unread ? '(' + unread + ') ' + baseTitle : baseTitle;
  }

  function renderButton() {
    if (!button) return;
    button.textContent = enabled ? '🔔 알림 켜짐' : '🔕 알림 켜기';
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? '누르면 알림을 꺼요' : '새 글과 내 차례 할 일을 소리와 알림창으로 알려 줘요';
  }

  function clearUnread() {
    if (!unread || !isWatching()) return;
    unread = 0;
    renderTitle();
  }

  /* ── 소리 ─────────────────────────────────────── */
  function unlockAudio() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!audio) audio = new Ctx();
      if (audio.state !== 'running') {
        var resumed = audio.resume();
        if (resumed && resumed.catch) resumed.catch(function () { /* 무시 */ });
      }
    } catch (e) { /* 무시 */ }
  }

  function chime() {
    // 브라우저는 화면을 한 번 누르기 전까지 소리를 막는다
    if (!audio || audio.state !== 'running') return;
    [[880, 0], [1174.7, 0.14]].forEach(function (note) {
      var at = audio.currentTime + note[1];
      var osc = audio.createOscillator();
      var gain = audio.createGain();
      osc.frequency.value = note[0];
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.42);
    });
  }

  /* ── 알림 보내기 ──────────────────────────────── */
  function popup(title, body, tag, tab) {
    if (permission() !== 'granted') return;
    try {
      var n = new window.Notification(title, { body: body, tag: tag });
      n.onclick = function () {
        window.focus();
        openTab(tab);
        n.close();
      };
    } catch (e) { /* 휴대폰 브라우저는 이 방식의 알림창을 지원하지 않는다 */ }
  }

  function announce(items, tab) {
    var last = items[items.length - 1];
    var title = items.length > 1 ? last.title + ' 외 ' + (items.length - 1) + '건' : last.title;

    if (!isWatching()) {
      unread += items.length;
      renderTitle();
    }
    if (!enabled) return;

    chime();
    if (isWatching()) showToast('🔔 ' + title);
    else popup(title, last.body, last.tag, tab);
  }

  function shorten(text) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    return s.length > 90 ? s.slice(0, 90) + '…' : s;
  }

  /* ── Firestore 수신 ───────────────────────────── */
  /* meta = { fromCache, localIds } · localIds 는 이 창에서 방금 쓴 문서 */
  function onMessages(rows, meta) {
    if (!seenMessages && meta.fromCache) return;   // 서버 응답 전의 빈 목록은 기준으로 삼지 않는다

    var first = !seenMessages;
    var fresh = rows.filter(function (m) {
      if (first || seenMessages[m.id]) return false;
      if (m.authorId === 'me' || !m.authorId) return false;
      if (meta.localIds[m.id]) return false;
      // 글이 지워지면 300개 창 안으로 옛 글이 다시 들어온다 → 새 글이 아니다
      return !(oldestSeen && Number(m.createdAt) <= oldestSeen);
    });

    seenMessages = seenMessages || {};
    rows.forEach(function (m) { seenMessages[m.id] = true; });
    oldestSeen = rows.length ? Number(rows[0].createdAt) || 0 : 0;

    if (!fresh.length) return;
    announce(fresh.map(function (m) {
      return { title: (m.author || 'AI 비서') + '의 새 글', body: shorten(m.text), tag: 'msg-' + m.id };
    }), 'chat');
  }

  function onTasks(rows, meta) {
    if (!openTurns && meta.fromCache) return;

    var before = openTurns;
    var now = {};
    var fresh = [];
    rows.forEach(function (t) {
      if (!t.isMyTurn || t.done) return;
      now[t.id] = true;
      if (before && !before[t.id] && !meta.localIds[t.id]) fresh.push(t);
    });
    openTurns = now;

    if (!fresh.length) return;
    announce(fresh.map(function (t) {
      return { title: '내 차례 할 일이 생겼어요', body: shorten(t.title), tag: 'task-' + t.id };
    }), 'ceo');
  }

  /* 로그아웃하거나 다시 로그인할 때 기준을 비운다 */
  function reset() {
    seenMessages = null;
    openTurns = null;
    oldestSeen = 0;
    unread = 0;
    renderTitle();
  }

  /* ── 켜기 / 끄기 ──────────────────────────────── */
  function turnOn() {
    enabled = true;
    writePref();
    renderButton();
    chime();
    var p = permission();
    if (p === 'granted') showToast('알림을 켰어요 🔔');
    else if (p === 'unsupported') showToast('이 브라우저는 알림창을 지원하지 않아 소리로만 알려 드려요');
    else showToast('알림창이 차단돼 있어 소리로만 알려 드려요. 브라우저 설정에서 허용해 주세요.');
  }

  function toggle() {
    if (enabled) {
      enabled = false;
      writePref();
      renderButton();
      showToast('알림을 껐어요');
      return;
    }
    unlockAudio();
    if (permission() !== 'default') { turnOn(); return; }
    window.Notification.requestPermission().then(turnOn, turnOn);
  }

  function init(opts) {
    button = opts.button;
    openTab = opts.openTab;
    showToast = opts.toast;
    if (button) button.addEventListener('click', toggle);
    window.addEventListener('focus', clearUnread);
    document.addEventListener('visibilitychange', clearUnread);
    // 새로고침 뒤에는 화면을 한 번 눌러야 소리가 다시 허용된다
    document.addEventListener('pointerdown', function () { if (enabled) unlockAudio(); });
    document.addEventListener('keydown', function () { if (enabled) unlockAudio(); });
    renderButton();
  }

  window.StudioNotify = { init: init, onMessages: onMessages, onTasks: onTasks, reset: reset };
})();
