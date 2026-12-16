/* ============================================================
   유리티지 스튜디오 · Firebase 동기화 레이어
   ------------------------------------------------------------
   firebase-config.js 의 window.FIREBASE_CONFIG 가 채워져 있을 때만
   Firestore Web SDK(compat CDN)를 불러와 실시간 구독을 시작합니다.
   설정이 없으면 아무 것도 하지 않고, app.js 는 로컬 저장 모드로 동작합니다.

   컬렉션
   - messages : 사내 채팅방 메시지 (최신 300개, 화면에는 최신 글이 맨 위)
       { channel, author, authorId, dept, text, createdAt(ms) }
   - agents   : AI 비서 상태
       { name, alias, role, dept, status, currentTask, emoji, color, updatedAt(ms) }
   - tasks    : 내 차례 체크리스트 + 부서 보드 카드
       { title, dept, assignee, done, isMyTurn, kind, board, stage, owner, createdAt(ms) }
   ============================================================ */
(function () {
  'use strict';

  var SDK_VERSION = '10.12.2';
  var BASE = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';
  var CHANNEL = 'youritage-studio';
  var MESSAGE_LIMIT = 300;

  var db = null;
  var booting = null;
  var scriptCache = {};

  function getConfig() {
    var c = window.FIREBASE_CONFIG;
    if (c && typeof c === 'object' && c.projectId && c.apiKey) return c;
    return null;
  }

  /* 같은 SDK 파일을 두 번 불러오지 않도록 약속(promise)을 캐시한다 */
  function loadScript(src) {
    if (scriptCache[src]) return scriptCache[src];
    scriptCache[src] = new Promise(function (resolve, reject) {
      var el = document.createElement('script');
      el.src = src;
      el.async = true;
      el.crossOrigin = 'anonymous';
      el.onload = function () { resolve(); };
      el.onerror = function () {
        delete scriptCache[src];
        reject(new Error('SDK 로드 실패: ' + src));
      };
      document.head.appendChild(el);
    });
    return scriptCache[src];
  }

  /* firebase-app-compat (+ auth 또는 firestore compat) 를 한 번만 불러온다
     needAuth=true → auth 까지 (로그인 전) / false → firestore 까지 (로그인 후) */
  function loadSdk(needAuth) {
    var cfg = getConfig();
    if (!cfg) return Promise.reject(new Error('FIREBASE_CONFIG 가 비어 있습니다.'));

    var chain = Promise.resolve();
    if (!window.firebase) {
      chain = chain.then(function () { return loadScript(BASE + 'firebase-app-compat.js'); });
    }
    chain = chain.then(function () {
      if (needAuth) {
        if (!window.firebase.auth) return loadScript(BASE + 'firebase-auth-compat.js');
        return null;
      }
      if (!window.firebase.firestore) return loadScript(BASE + 'firebase-firestore-compat.js');
      return null;
    });

    return chain.then(function () {
      var fb = window.firebase;
      return (fb.apps && fb.apps.length) ? fb.app() : fb.initializeApp(cfg);
    });
  }

  function boot() {
    if (db) return Promise.resolve(db);
    if (booting) return booting;

    booting = loadSdk(false)
      .then(function (app) {
        // 오프라인 저장본(IndexedDB persistence)은 쓰지 않는다.
        // 로그아웃 뒤 브라우저에 데이터가 남지 않도록 메모리 캐시만 사용한다.
        db = app.firestore();
        booting = null;
        return db;
      })
      .catch(function (err) {
        booting = null;
        throw err;
      });

    return booting;
  }

  function plain(id, data) {
    var out = { id: id };
    if (!data) return out;
    Object.keys(data).forEach(function (k) { out[k] = data[k]; });
    return out;
  }

  function subscribe(collectionName, cb, options) {
    var opts = options || {};
    var unsub = null;
    var cancelled = false;

    boot().then(function (store) {
      if (cancelled) return;
      var ref = store.collection(collectionName);
      if (opts.orderBy) ref = ref.orderBy(opts.orderBy, opts.desc ? 'desc' : 'asc');
      if (opts.limit) ref = ref.limit(opts.limit);

      unsub = ref.onSnapshot(
        function (snap) {
          var rows = [];
          // 알림용 정보: 서버 응답 전 캐시인지, 이 창에서 방금 쓴 문서인지
          var meta = { fromCache: snap.metadata.fromCache, localIds: {} };
          snap.forEach(function (doc) {
            var data = doc.data() || {};
            if (doc.metadata.hasPendingWrites) meta.localIds[doc.id] = true;
            if (opts.filter && !opts.filter(data)) return;
            rows.push(plain(doc.id, data));
          });
          cb(null, rows, meta);
        },
        function (err) { cb(err); }
      );
    }).catch(function (err) { cb(err); });

    return function unsubscribe() {
      cancelled = true;
      if (unsub) unsub();
    };
  }

  function sortedByCreated(rows) {
    return rows.sort(function (a, b) {
      return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
    });
  }

  /* 브라우저에 남아 있는 Firestore 오프라인 저장본(IndexedDB)을 지운다.
     이 앱은 persistence 를 켜지 않지만, 예전에 켰던 브라우저에 남은 캐시까지 정리한다. */
  function clearOfflineCache() {
    if (typeof indexedDB === 'undefined' || !indexedDB || !indexedDB.databases) {
      return Promise.resolve(false);
    }
    return indexedDB.databases().then(function (list) {
      var jobs = [];
      (list || []).forEach(function (info) {
        var name = info && info.name;
        if (!name || name.indexOf('firestore/') !== 0) return;  // Firestore 캐시만 지운다
        jobs.push(new Promise(function (resolve) {
          var req = indexedDB.deleteDatabase(name);
          req.onsuccess = req.onerror = req.onblocked = function () { resolve(true); };
        }));
      });
      return Promise.all(jobs).then(function () { return true; });
    }).catch(function () { return false; });
  }

  window.StudioSync = {
    isConfigured: function () { return !!getConfig(); },

    config: function () { return getConfig(); },

    projectId: function () {
      var cfg = getConfig();
      return cfg ? cfg.projectId : '';
    },

    apiKey: function () {
      var cfg = getConfig();
      return cfg ? cfg.apiKey : '';
    },

    boot: boot,

    loadSdk: loadSdk,

    clearOfflineCache: clearOfflineCache,

    /* ── 첫 연결 시 초기 사무실 데이터 올리기 ────────── */
    ensureSeed: function (seed) {
      return boot().then(function (store) {
        return Promise.all([
          store.collection('agents').limit(1).get(),
          store.collection('messages').limit(1).get(),
          store.collection('tasks').limit(1).get()
        ]).then(function (snaps) {
          var empty = snaps.every(function (s) { return s.empty; });
          if (!empty) return false;

          var batch = store.batch();
          var write = function (name, rows) {
            (rows || []).forEach(function (row) {
              var data = {};
              Object.keys(row).forEach(function (k) { if (k !== 'id') data[k] = row[k]; });
              batch.set(store.collection(name).doc(row.id), data);
            });
          };
          write('agents', seed.agents);
          write('tasks', seed.tasks);
          write('messages', seed.messages);
          return batch.commit().then(function () { return true; });
        });
      });
    },

    /* ── messages ─────────────────────────────────── */
    /* 최신 MESSAGE_LIMIT(300)개만 받아 오고, 오래된 글 → 최신 글 순으로 전달한다 (화면 순서는 app.js 가 뒤집는다) */
    subscribeMessages: function (cb) {
      return subscribe('messages', function (err, rows, meta) {
        if (err) return cb(err);
        var filtered = rows.filter(function (m) {
          return (m.channel || CHANNEL) === CHANNEL;
        });
        cb(null, sortedByCreated(filtered), meta);
      }, { orderBy: 'createdAt', desc: true, limit: MESSAGE_LIMIT });
    },

    addMessage: function (msg) {
      return boot().then(function (store) {
        return store.collection('messages').add({
          channel: CHANNEL,
          author: msg.author,
          authorId: msg.authorId,
          dept: msg.dept || '',
          text: msg.text,
          client: msg.client || 'web',
          createdAt: Date.now()
        });
      });
    },

    /* ── agents ───────────────────────────────────── */
    subscribeAgents: function (cb) {
      return subscribe('agents', function (err, rows) {
        if (err) return cb(err);
        cb(null, rows);
      });
    },

    saveAgent: function (agent) {
      return boot().then(function (store) {
        var data = {};
        Object.keys(agent).forEach(function (k) {
          if (k !== 'id') data[k] = agent[k];
        });
        data.updatedAt = Date.now();
        return store.collection('agents').doc(agent.id).set(data, { merge: true });
      });
    },

    deleteAgent: function (id) {
      return boot().then(function (store) {
        return store.collection('agents').doc(id).delete();
      });
    },

    /* ── tasks (내 차례 + 보드 카드) ───────────────── */
    subscribeTasks: function (cb) {
      return subscribe('tasks', function (err, rows, meta) {
        if (err) return cb(err);
        cb(null, rows, meta);
      });
    },

    saveTask: function (task) {
      return boot().then(function (store) {
        var data = {};
        Object.keys(task).forEach(function (k) {
          if (k !== 'id') data[k] = task[k];
        });
        data.updatedAt = Date.now();
        return store.collection('tasks').doc(task.id).set(data, { merge: true });
      });
    },

    deleteTask: function (id) {
      return boot().then(function (store) {
        return store.collection('tasks').doc(id).delete();
      });
    },

    CHANNEL: CHANNEL
  };
})();
