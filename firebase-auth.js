/* ============================================================
   유리티지 스튜디오 · Firebase Authentication 레이어
   ------------------------------------------------------------
   이메일/비밀번호 로그인만 사용합니다. (익명 로그인 없음)
   firebase-config.js 의 window.FIREBASE_CONFIG 가 채워져 있을 때만 동작합니다.

   - SDK : firebase-auth-compat.js (firebase-sync.js 와 같은 10.12.2 버전, 한 번만 로드)
   - 로그인 상태는 firebase.auth().onAuthStateChanged 로만 판단합니다.
   - 로그인 전에는 Firestore 를 전혀 건드리지 않습니다. (app.js 가 게이트를 맡음)
   - 비밀번호는 코드 · 저장소 · 채팅 어디에도 남기지 않습니다.
   ============================================================ */
(function () {
  'use strict';

  var auth = null;
  var booting = null;

  /* 오류 코드 → 한국어 안내 */
  var MESSAGES = {
    'invalid-email': '이메일 형식이 올바르지 않아요. 다시 확인해 주세요.',
    'missing-email': '이메일을 입력해 주세요.',
    'missing-password': '비밀번호를 입력해 주세요.',
    'user-not-found': '등록된 계정이 없어요. 이메일을 다시 확인해 주세요.',
    'wrong-password': '비밀번호가 맞지 않아요. 다시 확인해 주세요.',
    'invalid-credential': '이메일 또는 비밀번호가 맞지 않아요. 다시 확인해 주세요.',
    'invalid-login-credentials': '이메일 또는 비밀번호가 맞지 않아요. 다시 확인해 주세요.',
    'user-disabled': '이 계정은 사용이 중지되었어요. Firebase 콘솔에서 확인해 주세요.',
    'too-many-requests': '시도가 너무 많아 잠시 막혔어요. 잠시 뒤에 다시 시도해 주세요.',
    'network-request-failed': '인터넷 연결을 확인하고 다시 시도해 주세요.',
    'operation-not-allowed': 'Firebase 콘솔에서 이메일/비밀번호 로그인을 켜 주세요. (Authentication → Sign-in method)',
    'unauthorized-domain': '이 주소는 Firebase 승인 도메인에 없어요. 콘솔의 Authentication → Settings → 승인된 도메인에 이 사이트 주소를 추가해 주세요.',
    'internal-error': 'Firebase 쪽에서 잠시 응답하지 않았어요. 조금 뒤에 다시 시도해 주세요.',
    'api-key-not-valid': 'Firebase 설정값(apiKey)을 확인해 주세요.'
  };

  function errorMessage(err) {
    var code = String((err && err.code) || '');
    var key = code.replace(/^auth\//, '');
    if (MESSAGES[key]) return MESSAGES[key];
    if (/api-key/i.test(code)) return MESSAGES['api-key-not-valid'];
    var tail = code ? ' (' + code + ')' : '';
    return '로그인하지 못했어요. 잠시 뒤에 다시 시도해 주세요.' + tail;
  }

  function boot() {
    if (auth) return Promise.resolve(auth);
    if (booting) return booting;

    booting = Promise.resolve()
      .then(function () {
        if (!window.StudioSync || !window.StudioSync.loadSdk) {
          throw new Error('Firebase 동기화 모듈을 찾지 못했습니다.');
        }
        return window.StudioSync.loadSdk(true);
      })
      .then(function (app) {
        if (!window.firebase || !window.firebase.auth) {
          throw new Error('Firebase Auth SDK 를 불러오지 못했습니다.');
        }
        auth = app.auth();
        // 새로고침 후에도 로그인 유지 (브라우저 기본값과 동일)
        booting = null;
        return auth;
      })
      .catch(function (err) {
        booting = null;
        throw err;
      });

    return booting;
  }

  window.StudioAuth = {
    isConfigured: function () {
      return !!(window.StudioSync && window.StudioSync.isConfigured && window.StudioSync.isConfigured());
    },

    boot: boot,

    /* 로그인 상태 변화 구독. cb(user, err, bootFailed) */
    onChange: function (cb) {
      boot().then(function (a) {
        a.onAuthStateChanged(
          function (user) { cb(user || null, null, false); },
          function (err) { cb(null, err, true); }
        );
      }).catch(function (err) {
        cb(null, err, true);
      });
    },

    signIn: function (email, password) {
      return boot().then(function (a) {
        return a.signInWithEmailAndPassword(email, password);
      });
    },

    signOut: function () {
      if (!auth) return Promise.resolve();
      return auth.signOut();
    },

    currentUser: function () {
      return auth ? auth.currentUser : null;
    },

    errorMessage: errorMessage
  };
})();
