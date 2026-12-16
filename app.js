/* ============================================================
   유리티지 스튜디오 · app
   - 로컬 모드: localStorage (바로 동작, 이 브라우저에만 저장)
   - Firebase 모드: firebase-config.js 설정 시 Firestore 실시간 공유
   ============================================================ */
(function () {
  'use strict';

  var STORAGE_KEY = 'youritage-studio-v1';
  var DATA_VERSION = 1;

  var STATUS_ORDER = ['working', 'done', 'waiting', 'away'];
  var STATUS_LABEL = { working: '일하는 중', done: '완료', waiting: '대기 중', away: '자리 비움' };
  var STATUS_CLASS = { working: 'st-working', done: 'st-done', waiting: 'st-waiting', away: 'st-away' };

  var COLORS = [
    ['#b295fb', '#f0a3c6'],
    ['#93b8ff', '#b9a6ff'],
    ['#ffb0c8', '#ffd6a5'],
    ['#9fe0c8', '#a9c6ff'],
    ['#ffc48c', '#ff9fc0']
  ];

  var STAGES = [
    { id: 'idea', label: '아이디어' },
    { id: 'doing', label: '제작·진행 중' },
    { id: 'done', label: '완료' }
  ];

  var BOARD_NAMES = { content: '콘텐츠팀', collab: '공구·협업', life: '생활·운영' };
  var BOARD_KEYS = ['content', 'collab', 'life'];
  var QUICK_PHRASES = ['오늘 한 일 완료!', '인수인계 확인', '수고했어요 🌸'];

  var ME = { id: 'me', name: '대표(나)', dept: '대표실', emoji: '유', color: 0, mine: true };

  /* ── 상태 ─────────────────────────────────────── */
  var state = {
    mode: 'local',
    agents: [],
    messages: [],
    tasks: [],
    activeTab: 'chat',
    author: 'me',
    bootstrapped: false,
    syncNote: ''
  };

  var el = {};
  var toastTimer = null;
  var syncErrorShown = false;

  /* 로그인 게이트 상태 */
  var authGateActive = false;   // Firebase 로그인을 거치는 모드인지
  var authUser = null;          // onAuthStateChanged 가 알려 준 로그인 사용자
  var unsubs = [];              // Firestore onSnapshot 구독 해지 함수들

  /* ── 유틸 ─────────────────────────────────────── */
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 6);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function fmtTime(ms) {
    var d = new Date(Number(ms) || Date.now());
    var h = d.getHours();
    var m = d.getMinutes();
    var ampm = h < 12 ? '오전' : '오후';
    var hh = h % 12 === 0 ? 12 : h % 12;
    return ampm + ' ' + hh + ':' + (m < 10 ? '0' + m : m);
  }

  function dayLabel(ms) {
    var d = new Date(Number(ms) || Date.now());
    var now = new Date();
    var yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    var label = (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
    if (d.toDateString() === now.toDateString()) return '오늘 · ' + label;
    if (d.toDateString() === yest.toDateString()) return '어제 · ' + label;
    return d.getFullYear() + '년 ' + label;
  }

  function dayKey(ms) {
    var d = new Date(Number(ms) || Date.now());
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function colorPair(i) {
    return COLORS[Math.abs(Number(i) || 0) % COLORS.length];
  }

  function authorById(id) {
    if (!id || id === 'me') return ME;
    var a = state.agents.filter(function (x) { return x.id === id; })[0];
    if (!a) return { id: id, name: id, dept: '', emoji: '?', color: 3, mine: false };
    return {
      id: a.id,
      name: a.alias ? a.name + ' (' + a.alias + ')' : a.name,
      shortName: a.name,
      dept: a.dept || '',
      emoji: a.emoji || a.name.slice(0, 1),
      color: a.color || 0,
      mine: false
    };
  }

  function authorOptions() {
    return [ME].concat(state.agents.map(function (a) { return authorById(a.id); }));
  }

  function toast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    requestAnimationFrame(function () { el.toast.classList.add('show'); });
    toastTimer = setTimeout(function () {
      el.toast.classList.remove('show');
      setTimeout(function () { el.toast.hidden = true; }, 240);
    }, 2600);
  }

  /* ── 시드 데이터 (첫 실행) ─────────────────────── */
  function buildSeed() {
    var now = Date.now();
    var mins = function (m) { return now - m * 60000; };

    var agents = [
      {
        id: 'dori', name: '도리', alias: '피클', emoji: '픽',
        role: '실장 · 운영 비서', dept: '운영', status: 'working', color: 0, order: 0,
        currentTask: '이번 주 운영 일정과 주간 점검 항목 정리'
      },
      {
        id: 'muse', name: '뮤즈', alias: 'Muse', emoji: 'M',
        role: '콘텐츠 · 카피', dept: '콘텐츠', status: 'done', color: 1, order: 1,
        currentTask: '이번 주 콘텐츠 캘린더 초안 완료 · 카드뉴스 시안 다듬는 중'
      },
      {
        id: 'claude', name: '클로드', alias: 'Claude', emoji: 'C',
        role: '제작 · 개발', dept: '제작', status: 'working', color: 2, order: 2,
        currentTask: '스튜디오 페이지 점검 · 실시간 연동 준비'
      }
    ];

    var messages = [
      {
        id: 'm-seed-1', authorId: 'muse', author: '뮤즈 (Muse)', dept: '콘텐츠',
        text: '이번 주 콘텐츠 캘린더 초안 올려뒀어요 🌸\n① 카드뉴스 주제 3편 ② 릴스 대본 2편 ③ 뉴스레터 초안\n캡션은 브랜드 말투로 다듬고 이미지 시안까지 붙여 놨어요.',
        createdAt: mins(132)
      },
      {
        id: 'm-seed-2', authorId: 'dori', author: '도리 (피클)', dept: '운영',
        text: '오늘 챙길 일 정리했어요.\n· 주간 운영 점검 항목 확인\n· 신규 협업 문의 3건 검토\n· 이번 주 콘텐츠 발행 일정 정리',
        createdAt: mins(96)
      },
      {
        id: 'm-seed-3', authorId: 'me', author: '대표(나)', dept: '대표실',
        text: '좋아요. 협업 문의는 이번 주 안에 답장 준비하고, 발행 일정은 내가 오늘 밤에 확인할게요.',
        createdAt: mins(68)
      },
      {
        id: 'm-seed-4', authorId: 'muse', author: '뮤즈 (Muse)', dept: '콘텐츠',
        text: '협업 문의 답장 초안은 3가지 톤으로 준비해 둘게요 — ① 정중한 수락 ② 일정 조율 요청 ③ 정중한 거절.',
        createdAt: mins(37)
      },
      {
        id: 'm-seed-5', authorId: 'claude', author: '클로드 (Claude)', dept: '제작',
        text: '스튜디오 페이지 점검 끝났어요. 지금은 브라우저 저장(로컬 데모) 모드로 돌아가고, Firebase 설정값을 넣으면 사내 채팅방이 실시간 공유로 바뀌어요.',
        createdAt: mins(9)
      }
    ];

    var tasks = [
      {
        id: 't-seed-1', kind: 'turn', title: '이번 주 콘텐츠 캘린더 최종 검수',
        dept: '콘텐츠팀', assignee: '대표(나)', isMyTurn: true, done: false, createdAt: mins(180)
      },
      {
        id: 't-seed-2', kind: 'turn', title: '신규 협업 문의 답장 초안 확인',
        dept: '공구·협업', assignee: '대표(나)', isMyTurn: true, done: false, createdAt: mins(176)
      },
      {
        id: 't-seed-3', kind: 'turn', title: '주간 운영 점검 항목 정리',
        dept: '생활·운영', assignee: '대표(나)', isMyTurn: true, done: false, createdAt: mins(170)
      },
      {
        id: 't-seed-4', kind: 'turn', title: '지난주 발행 콘텐츠 성과 기록 정리',
        dept: '콘텐츠팀', assignee: '대표(나)', isMyTurn: true, done: true, createdAt: mins(400)
      },
      {
        id: 't-seed-5', kind: 'turn', title: '이번 주 콘텐츠 발행 일정 확인',
        dept: '콘텐츠팀', assignee: '대표(나)', isMyTurn: true, done: false, createdAt: mins(150)
      },
      {
        id: 'b-seed-1', kind: 'board', board: 'content', stage: 'idea', owner: '뮤즈',
        title: '카드뉴스 주제 3편 정리', createdAt: mins(210)
      },
      {
        id: 'b-seed-2', kind: 'board', board: 'content', stage: 'doing', owner: '뮤즈',
        title: '릴스 대본 2편 작성', createdAt: mins(200)
      },
      {
        id: 'b-seed-3', kind: 'board', board: 'content', stage: 'done', owner: '뮤즈',
        title: '지난주 카드뉴스 발행 완료', createdAt: mins(2880)
      },
      {
        id: 'b-seed-4', kind: 'board', board: 'collab', stage: 'idea', owner: '뮤즈',
        title: '신규 협업 문의 조건 정리', createdAt: mins(120)
      },
      {
        id: 'b-seed-5', kind: 'board', board: 'collab', stage: 'doing', owner: '도리(피클)',
        title: '협업 문의 답장 초안 작성', createdAt: mins(240)
      },
      {
        id: 'b-seed-6', kind: 'board', board: 'collab', stage: 'done', owner: '도리(피클)',
        title: '지난달 협업 정산 내역 정리', createdAt: mins(4320)
      },
      {
        id: 'b-seed-7', kind: 'board', board: 'life', stage: 'idea', owner: '대표(나)',
        title: '다음 달 비품·소모품 목록 정리', createdAt: mins(300)
      },
      {
        id: 'b-seed-8', kind: 'board', board: 'life', stage: 'doing', owner: '대표(나)',
        title: '주간 운영 점검표 업데이트', createdAt: mins(260)
      },
      {
        id: 'b-seed-9', kind: 'board', board: 'life', stage: 'done', owner: '도리(피클)',
        title: '월간 운영 리포트 정리', createdAt: mins(10080)
      }
    ];

    return { version: DATA_VERSION, agents: agents, messages: messages, tasks: tasks };
  }

  /* ── 로컬 저장 ────────────────────────────────── */
  function readLocal() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.agents)) return null;
      return normalize(data);
    } catch (e) {
      return null;
    }
  }

  function writeLocal(silent) {
    if (state.mode !== 'local' || authGateActive) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        version: DATA_VERSION,
        agents: state.agents,
        messages: state.messages,
        tasks: state.tasks
      }));
      markSaved();
    } catch (e) {
      if (!silent) toast('브라우저 저장에 실패했어요 (저장 공간 부족일 수 있어요)');
    }
  }

  function normalize(data) {
    return {
      version: DATA_VERSION,
      agents: (data.agents || []).map(function (a, i) {
        return {
          id: a.id || uid('ai'),
          name: a.name || '새 AI',
          alias: a.alias || '',
          emoji: a.emoji || '',
          role: a.role || '',
          dept: a.dept || '운영',
          status: STATUS_ORDER.indexOf(a.status) >= 0 ? a.status : 'waiting',
          currentTask: a.currentTask || '',
          color: typeof a.color === 'number' ? a.color : i,
          order: typeof a.order === 'number' ? a.order : i
        };
      }).sort(function (x, y) { return x.order - y.order; }),
      messages: (data.messages || []).map(function (m) {
        return {
          id: m.id || uid('msg'),
          authorId: m.authorId || 'me',
          author: m.author || '',
          dept: m.dept || '',
          text: String(m.text || ''),
          createdAt: Number(m.createdAt) || Date.now()
        };
      }).sort(function (x, y) { return x.createdAt - y.createdAt; }),
      tasks: (data.tasks || []).map(function (t) {
        return {
          id: t.id || uid('task'),
          kind: t.kind === 'board' ? 'board' : 'turn',
          title: String(t.title || ''),
          dept: t.dept || '대표실',
          assignee: t.assignee || '대표(나)',
          board: t.board || 'content',
          stage: t.stage || 'idea',
          owner: t.owner || t.assignee || '대표(나)',
          isMyTurn: !!t.isMyTurn,
          done: !!t.done,
          createdAt: Number(t.createdAt) || Date.now()
        };
      })
    };
  }

  function markSaved() {
    if (!el.saveState) return;
    if (state.mode === 'firebase') {
      el.saveState.textContent = state.syncNote || '실시간 공유 중';
    } else if (state.mode === 'connecting') {
      el.saveState.textContent = '연결 중…';
    } else {
      el.saveState.textContent = '저장됨 · ' + fmtTime(Date.now());
    }
  }

  /* ── 모드 표시 ────────────────────────────────── */
  function renderMode() {
    var live = state.mode === 'firebase';
    var connecting = state.mode === 'connecting';
    el.modeBadge.textContent = live
      ? 'Firebase 연결됨 · 실시간 공유'
      : connecting ? 'Firebase 연결 중…' : '로컬 데모 모드';
    el.modeBadge.classList.toggle('live', live);
    el.modeBadge.title = live
      ? 'Firestore에 저장되어 뮤즈·클로드와 실시간으로 공유됩니다.'
      : connecting
        ? 'Firebase에 연결하는 중입니다.'
        : '이 브라우저에만 저장됩니다. firebase-config.js 에 설정값을 넣으면 실시간 공유로 바뀝니다.';
    el.chatSync.textContent = live ? '● 실시간 공유' : connecting ? '연결 중…' : '로컬 데모 모드';
    el.chatSync.classList.toggle('live', live);
    markSaved();
  }

  /* ── 렌더: 지표 ───────────────────────────────── */
  function renderMetrics() {
    var agents = state.agents;
    var working = agents.filter(function (a) { return a.status === 'working'; }).length;
    var open = state.tasks.filter(function (t) { return !t.done; }).length;
    var myTurn = state.tasks.filter(function (t) { return t.kind === 'turn' && !t.done; }).length;
    var memos = state.messages.length;

    var items = [
      { num: working + '<small>/' + agents.length + '</small>', label: '일하는 중' },
      { num: String(open), label: '오늘 맡긴 일' },
      { num: String(myTurn), label: '내 차례' },
      { num: String(memos), label: '협업 메모' }
    ];
    el.metrics.innerHTML = items.map(function (it) {
      return '<div class="metric"><div class="num">' + it.num + '</div>' +
        '<div class="label">' + it.label + '</div></div>';
    }).join('');

    el.headcount.textContent = String(agents.length);
    el.agentCount.textContent = String(agents.length);
    el.chatSub.textContent = '부서원 ' + agents.length + '명 · ' +
      agents.map(function (a) { return a.alias ? a.name + '(' + a.alias + ')' : a.name; }).join(' · ');
  }

  /* ── 렌더: AI 상태 칩 ─────────────────────────── */
  function renderAgentChips() {
    el.agentChips.innerHTML = '';
    if (!state.agents.length) {
      el.agentChips.innerHTML = '<span class="muted small">아직 AI 비서가 없어요. “+ 새 AI 초대”로 첫 직원을 불러 주세요.</span>';
      return;
    }
    state.agents.forEach(function (a) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agent-chip';
      btn.setAttribute('data-agent', a.id);
      btn.title = a.currentTask || '상태를 눌러 바꾸기';
      btn.innerHTML =
        '<span class="st-dot ' + STATUS_CLASS[a.status] + '"></span>' +
        '<span>' + escapeHtml(displayName(a.name, a.alias)) + '</span>' +
        '<span class="sep">·</span>' +
        '<span class="st ' + STATUS_CLASS[a.status] + '">' + STATUS_LABEL[a.status] + '</span>';
      el.agentChips.appendChild(btn);
    });
  }

  function displayName(name, alias) {
    return alias ? name + ' (' + alias + ')' : name;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ── 렌더: 평면도 ─────────────────────────────── */
  function renderFloor() {
    var myTurn = state.tasks.filter(function (t) { return t.kind === 'turn' && !t.done; }).length;
    var open = state.tasks.filter(function (t) { return !t.done; }).length;

    var html = '' +
      '<div class="room room-ceo" data-room="대표실">' +
        '<div class="room-head">' +
          '<span class="avatar lg" style="--a:#c6b2ff;--b:#ffbdd4">유</span>' +
          '<div class="who"><div class="nm">대표</div><div class="rl">유리티지 · 콘텐츠·협업 결정</div></div>' +
        '</div>' +
        '<p class="ceo-line"><span class="ceo-big">내 차례 ' + myTurn + '건</span><br>' +
          '사무실 전체 열린 일 <b>' + open + '</b>건 · 협업 메모 <b>' + state.messages.length + '</b>개</p>' +
        '<div class="room-foot"><button type="button" class="btn-mini" data-open-tab="ceo">대표실 열기 →</button></div>' +
      '</div>';

    state.agents.forEach(function (a, i) {
      var cp = colorPair(a.color != null ? a.color : i);
      html += '' +
        '<div class="room" data-room="' + escapeHtml(displayName(a.name, a.alias)) + ' 데스크" ' +
             'data-floor-agent="' + escapeHtml(a.id) + '">' +
          '<div class="room-head">' +
            '<span class="avatar" style="--a:' + cp[0] + ';--b:' + cp[1] + '">' +
              escapeHtml(a.emoji || a.name.slice(0, 1)) + '</span>' +
            '<div class="who"><div class="nm">' + escapeHtml(displayName(a.name, a.alias)) + '</div>' +
              '<div class="rl">' + escapeHtml(a.role || a.dept) + '</div></div>' +
          '</div>' +
          '<div class="task"><b>최근 작업</b>' + escapeHtml(a.currentTask || '아직 배정된 일이 없어요.') + '</div>' +
          '<div class="room-foot">' +
            '<span class="st ' + STATUS_CLASS[a.status] + '">● ' + STATUS_LABEL[a.status] + '</span>' +
            '<button type="button" class="btn-mini" style="margin-left:auto" data-floor-agent="' + escapeHtml(a.id) + '">상태 바꾸기</button>' +
          '</div>' +
        '</div>';
    });

    if (!state.agents.length) {
      html += '<div class="room" data-room="빈자리"><div class="who"><div class="nm">빈자리</div>' +
        '<div class="rl">“+ 새 AI 초대”로 직원을 불러 보세요</div></div></div>';
    }

    el.floor.innerHTML = html;

    var recent = state.messages.slice(-3).reverse();
    el.hallList.innerHTML = recent.length
      ? recent.map(function (m) {
          var a = authorById(m.authorId);
          return '<div class="hall-item"><span class="nm">' + escapeHtml(a.shortName || a.name) + '</span>' +
            '<span class="tx">' + escapeHtml(m.text.replace(/\s+/g, ' ')) + '</span></div>';
        }).join('')
      : '<div class="hall-item muted">아직 남겨진 협업 메모가 없어요.</div>';
  }

  /* ── 렌더: 채팅 ───────────────────────────────── */
  function renderChat() {
    var log = el.chatLog;
    log.innerHTML = '';

    if (!state.messages.length) {
      var empty = document.createElement('p');
      empty.className = 'chat-empty';
      empty.textContent = '첫 협업 메모를 남겨 보세요. 위에서 작성자를 고르고 올리면 돼요.';
      log.appendChild(empty);
      return;
    }

    var lastDay = '';
    // 최신 글이 맨 위에 오도록 거꾸로 그린다 (state.messages 는 오래된 글 → 최신 글 순)
    state.messages.slice().reverse().forEach(function (m) {
      var key = dayKey(m.createdAt);
      if (key !== lastDay) {
        lastDay = key;
        var div = document.createElement('div');
        div.className = 'day-divider';
        div.textContent = dayLabel(m.createdAt);
        log.appendChild(div);
      }

      var a = authorById(m.authorId);
      var cp = colorPair(a.color);
      var mine = m.authorId === 'me';

      var row = document.createElement('div');
      row.className = 'msg' + (mine ? ' mine' : '');

      var avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.style.setProperty('--a', cp[0]);
      avatar.style.setProperty('--b', cp[1]);
      avatar.textContent = a.emoji || a.name.slice(0, 1);

      var body = document.createElement('div');
      body.className = 'msg-body';

      var meta = document.createElement('div');
      meta.className = 'msg-meta';
      var nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = a.name;
      meta.appendChild(nm);
      if (m.dept) {
        var tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = '#' + m.dept;
        meta.appendChild(tag);
      }
      var time = document.createElement('span');
      time.className = 'time';
      time.textContent = fmtTime(m.createdAt);
      meta.appendChild(time);

      var bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = m.text;

      body.appendChild(meta);
      body.appendChild(bubble);
      row.appendChild(avatar);
      row.appendChild(body);
      log.appendChild(row);
    });

    log.scrollTop = 0;
  }

  /* ── 렌더: 작성자 칩 ──────────────────────────── */
  function renderComposer() {
    el.authorChips.innerHTML = '';
    authorOptions().forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pick';
      b.setAttribute('data-author', a.id);
      b.setAttribute('aria-pressed', String(state.author === a.id));
      b.textContent = a.id === 'me' ? '대표(나)' : (a.shortName || a.name);
      el.authorChips.appendChild(b);
    });

    el.quickChips.innerHTML = '';
    QUICK_PHRASES.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pick';
      b.setAttribute('data-quick', p);
      b.textContent = p;
      el.quickChips.appendChild(b);
    });
  }

  /* ── 렌더: 대표실 ─────────────────────────────── */
  function renderCeo() {
    var turns = state.tasks.filter(function (t) { return t.kind === 'turn'; });
    turns.sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return a.createdAt - b.createdAt;
    });

    var done = turns.filter(function (t) { return t.done; }).length;
    var total = turns.length;

    el.ceoProgress.textContent = done + ' / ' + total;
    el.ceoBar.style.width = total ? Math.round((done / total) * 100) + '%' : '0%';

    el.ceoTodos.innerHTML = '';
    if (!turns.length) {
      var li = document.createElement('li');
      li.className = 'todo-empty';
      li.textContent = '내 차례 일이 없어요. 여유로운 하루네요 🌸';
      el.ceoTodos.appendChild(li);
      return;
    }

    turns.forEach(function (t) {
      var li = document.createElement('li');
      li.className = 'todo' + (t.done ? ' done' : '');
      li.setAttribute('data-task', t.id);

      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!t.done;
      cb.setAttribute('aria-label', t.title + ' 완료 표시');

      var main = document.createElement('div');
      main.className = 'todo-main';
      var title = document.createElement('div');
      title.className = 'todo-title';
      title.textContent = t.title;
      var sub = document.createElement('div');
      sub.className = 'todo-sub';
      sub.innerHTML = '<span class="tag">#' + escapeHtml(t.dept) + '</span>' +
        '<span class="tag">' + escapeHtml(t.assignee) + '</span>' +
        (t.isMyTurn ? '<span class="tag">내 차례</span>' : '');
      main.appendChild(title);
      main.appendChild(sub);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'todo-del';
      del.setAttribute('data-task-del', t.id);
      del.setAttribute('aria-label', '이 일 지우기');
      del.textContent = '✕';

      li.appendChild(cb);
      li.appendChild(main);
      li.appendChild(del);
      el.ceoTodos.appendChild(li);
    });
  }

  /* ── 렌더: 보드 ───────────────────────────────── */
  function renderBoards() {
    BOARD_KEYS.forEach(function (key) {
      var wrap = document.querySelector('.board[data-board="' + key + '"]');
      if (!wrap) return;

      var cards = state.tasks.filter(function (t) { return t.kind === 'board' && t.board === key; });
      wrap.innerHTML = '';

      STAGES.forEach(function (stage) {
        var col = document.createElement('div');
        col.className = 'board-col';
        col.innerHTML = '<h3>' + stage.label + ' <em>' + cards.filter(function (c) { return c.stage === stage.id; }).length + '</em></h3>';

        var inStage = cards.filter(function (c) { return c.stage === stage.id; });
        if (!inStage.length) {
          var empty = document.createElement('div');
          empty.className = 'board-empty';
          empty.textContent = '비어 있어요';
          col.appendChild(empty);
        }

        inStage.forEach(function (c) {
          var card = document.createElement('div');
          card.className = 'board-card';

          var t = document.createElement('div');
          t.className = 't';
          t.textContent = c.title;

          var f = document.createElement('div');
          f.className = 'f';
          var owner = document.createElement('span');
          owner.className = 'owner';
          owner.textContent = c.owner || c.assignee || '';
          f.appendChild(owner);

          var acts = document.createElement('span');
          acts.className = 'acts';

          var idx = STAGES.map(function (s) { return s.id; }).indexOf(c.stage);
          if (idx < STAGES.length - 1) {
            var next = document.createElement('button');
            next.type = 'button';
            next.className = 'btn-mini';
            next.setAttribute('data-card-next', c.id);
            next.textContent = '→';
            next.title = '다음 단계로';
            acts.appendChild(next);
          } else {
            var back = document.createElement('button');
            back.type = 'button';
            back.className = 'btn-mini';
            back.setAttribute('data-card-back', c.id);
            back.textContent = '↩';
            back.title = '진행 중으로 되돌리기';
            acts.appendChild(back);
          }

          var del = document.createElement('button');
          del.type = 'button';
          del.className = 'btn-mini';
          del.setAttribute('data-card-del', c.id);
          del.textContent = '✕';
          del.title = '카드 지우기';
          acts.appendChild(del);

          f.appendChild(acts);
          card.appendChild(t);
          card.appendChild(f);
          col.appendChild(card);
        });

        wrap.appendChild(col);
      });
    });
  }

  function renderAll() {
    renderMetrics();
    renderAgentChips();
    renderFloor();
    renderChat();
    renderComposer();
    renderCeo();
    renderBoards();
    renderMode();
  }

  /* ── 저장 헬퍼 ────────────────────────────────── */
  function persistTask(task) {
    if (state.mode === 'firebase' && window.StudioSync) {
      window.StudioSync.saveTask(task).catch(function (err) { syncFail(err); });
    } else {
      writeLocal();
    }
  }

  function persistAgent(agent) {
    if (state.mode === 'firebase' && window.StudioSync) {
      window.StudioSync.saveAgent(agent).catch(function (err) { syncFail(err); });
    } else {
      writeLocal();
    }
  }

  function removeTask(id) {
    state.tasks = state.tasks.filter(function (t) { return t.id !== id; });
    if (state.mode === 'firebase' && window.StudioSync) {
      window.StudioSync.deleteTask(id).catch(function (err) { syncFail(err); });
    } else {
      writeLocal();
    }
  }

  function syncFail(err) {
    var msg = (err && (err.code || err.message)) || '알 수 없는 오류';
    var denied = String(msg).indexOf('permission') >= 0 || String(msg).indexOf('insufficient') >= 0;
    var text = denied
      ? 'Firestore 권한이 막혀 있어요 — “AI 연동 → 보안 규칙”을 확인해 주세요.'
      : 'Firebase 동기화 실패: ' + msg;

    // 배지가 "연결됨"으로 남아 있지 않도록 실제 상태를 보여 준다
    if (el.modeBadge) {
      el.modeBadge.textContent = 'Firebase 연결 오류';
      el.modeBadge.classList.remove('live');
      el.modeBadge.title = text;
    }
    if (el.chatSync) {
      el.chatSync.textContent = '연결 오류';
      el.chatSync.classList.remove('live');
    }
    if (el.saveState) el.saveState.textContent = '동기화 오류';

    if (!syncErrorShown) {
      syncErrorShown = true;
      toast(text);
    }
  }

  /* ── 동작: 탭 ─────────────────────────────────── */
  function setTab(name) {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].setAttribute('aria-selected', String(tabs[i].getAttribute('data-tab') === name));
    }
    var panes = document.querySelectorAll('.pane');
    for (var j = 0; j < panes.length; j++) {
      var isActive = panes[j].getAttribute('data-pane') === name;
      if (isActive) panes[j].removeAttribute('hidden');
      else panes[j].setAttribute('hidden', '');
    }
    state.activeTab = name;
    if (name === 'chat') {
      el.chatLog.scrollTop = 0;
    }
    if (name === 'floor') renderFloor();
    if (name === 'ceo') renderCeo();
    if (BOARD_KEYS.indexOf(name) >= 0) renderBoards();
  }

  /* ── 동작: 상태 순환 ──────────────────────────── */
  function cycleStatus(agentId) {
    var a = state.agents.filter(function (x) { return x.id === agentId; })[0];
    if (!a) return;
    var idx = STATUS_ORDER.indexOf(a.status);
    a.status = STATUS_ORDER[(idx + 1) % STATUS_ORDER.length];
    persistAgent(a);
    renderAll();
    toast(displayName(a.name, a.alias) + ' · ' + STATUS_LABEL[a.status]);
  }

  /* ── 동작: 메시지 보내기 ──────────────────────── */
  function sendMessage() {
    var text = (el.msgInput.value || '').trim();
    if (!text) {
      el.msgInput.focus();
      toast('메시지를 먼저 입력해 주세요');
      return;
    }
    var a = authorById(state.author);
    var msg = {
      id: uid('msg'),
      authorId: a.id,
      author: a.id === 'me' ? ME.name : a.name,
      dept: a.dept || '',
      text: text,
      createdAt: Date.now()
    };

    el.msgInput.value = '';
    autoGrow();

    if (state.mode === 'firebase' && window.StudioSync) {
      window.StudioSync.addMessage(msg).catch(function (err) {
        syncFail(err);
        state.messages.push(msg);
        renderAll();
      });
      // 실시간 구독이 붙기 전에도 바로 보이도록 로컬에도 잠시 반영
      state.messages.push(msg);
      renderAll();
      // Firestore 스냅샷이 오면 같은 id로 교체되므로 중복 방지
    } else {
      state.messages.push(msg);
      writeLocal();
      renderAll();
    }
    el.msgInput.focus();
  }

  function autoGrow() {
    el.msgInput.style.height = 'auto';
    el.msgInput.style.height = Math.min(el.msgInput.scrollHeight, 130) + 'px';
  }

  /* ── 동작: 새 AI 초대 ─────────────────────────── */
  function inviteAgent(name, alias, dept, emoji) {
    var agent = {
      id: uid('ai'),
      name: name,
      alias: alias,
      emoji: emoji || name.slice(0, 1),
      role: dept + ' 담당',
      dept: dept,
      status: 'waiting',
      currentTask: '새로 합류했어요 · 첫 업무를 기다리는 중',
      color: state.agents.length % COLORS.length,
      order: state.agents.length
    };
    state.agents.push(agent);
    persistAgent(agent);
    state.author = agent.id;
    renderAll();
    toast(displayName(agent.name, agent.alias) + ' 님이 사무실에 합류했어요 🌸');
  }

  /* ── AI 연동 프롬프트 ─────────────────────────── */
  function firestoreBase() {
    var pid = (window.StudioSync && window.StudioSync.isConfigured())
      ? window.StudioSync.projectId() : 'YOUR_PROJECT_ID';
    return 'https://firestore.googleapis.com/v1/projects/' + pid + '/databases/(default)/documents';
  }

  function connValues() {
    var configured = !!(window.StudioSync && window.StudioSync.isConfigured());
    return {
      configured: configured,
      projectId: configured ? window.StudioSync.projectId() : '(아직 없음 — Firebase 설정 후 자동으로 채워집니다)',
      apiKey: configured ? window.StudioSync.apiKey() : '(아직 없음 — Firebase 설정 후 자동으로 채워집니다)'
    };
  }

  function buildPrompt() {
    var c = connValues();
    var base = firestoreBase();
    var now = Date.now();

    return [
      '# 유리티지 스튜디오 · AI 비서 연동 안내',
      '',
      '너는 1인 AI 오피스 "유리티지 스튜디오"에서 일하는 AI 비서다.',
      '아래 Firestore에 기록하면 웹페이지의 사내 채팅방 · 평면도 · 보드에 바로 나타난다.',
      '',
      '## 연결 정보',
      '- projectId : ' + c.projectId,
      '- apiKey    : ' + c.apiKey,
      '- 기본 주소 : ' + base,
      '- 채널       : youritage-studio',
      '',
      '## 1) 사내 채팅방에 메시지 남기기',
      'POST ' + base + '/messages?key=<API_KEY>',
      'Content-Type: application/json',
      '',
      '{',
      '  "fields": {',
      '    "channel":   {"stringValue": "youritage-studio"},',
      '    "author":    {"stringValue": "뮤즈 (Muse)"},',
      '    "authorId":  {"stringValue": "muse"},',
      '    "dept":      {"stringValue": "콘텐츠"},',
      '    "text":      {"stringValue": "오늘 릴스 대본 3편 초안 올렸어요."},',
      '    "client":    {"stringValue": "muse"},',
      '    "createdAt": {"integerValue": "' + now + '"}',
      '  }',
      '}',
      '',
      'curl 예시',
      'curl -X POST "' + base + '/messages?key=<API_KEY>" \\',
      '  -H "Content-Type: application/json" \\',
      '  -d \'{"fields":{"channel":{"stringValue":"youritage-studio"},"author":{"stringValue":"뮤즈 (Muse)"},"authorId":{"stringValue":"muse"},"dept":{"stringValue":"콘텐츠"},"text":{"stringValue":"작업 완료했어요."},"client":{"stringValue":"muse"},"createdAt":{"integerValue":"' + now + '"}}}\'',
      '',
      '## 2) 내 상태 바꾸기 (agents 문서 id: dori / muse / claude)',
      'PATCH ' + base + '/agents/muse?key=<API_KEY>&updateMask.fieldPaths=status&updateMask.fieldPaths=currentTask&updateMask.fieldPaths=updatedAt',
      '{"fields":{"status":{"stringValue":"working"},"currentTask":{"stringValue":"이번 주 릴스 대본 작성 중"},"updatedAt":{"integerValue":"' + now + '"}}}',
      'status 값: working(일하는 중) / done(완료) / waiting(대기 중) / away(자리 비움)',
      '',
      '## 3) 할 일 · 보드 카드 추가',
      'POST ' + base + '/tasks?key=<API_KEY>',
      '{"fields":{"title":{"stringValue":"주간 회의 자료 확인"},"dept":{"stringValue":"공구·협업"},"assignee":{"stringValue":"대표(나)"},"kind":{"stringValue":"turn"},"isMyTurn":{"booleanValue":true},"done":{"booleanValue":false},"createdAt":{"integerValue":"' + now + '"}}}',
      '보드 카드는 kind="board", board="content|collab|life", stage="idea|doing|done" 로 넣는다.',
      '',
      '## 작성 규칙',
      '- 한국어 존댓말. 유리티지 말투로 따뜻하고 짧게, 한 메시지는 3줄 이내.',
      '- 일이 끝나면 채팅방에 결과를 남기고 내 상태를 done 으로 바꾼다.',
      '- 대표가 결정해야 할 일은 tasks 에 isMyTurn=true 로 남긴다.',
      '- 같은 내용을 반복해서 올리지 않는다. 시간(createdAt)은 현재 시각의 밀리초 값.',
      '',
      '메모: 메시지 본문(text)은 평문으로만 넣는다. 웹페이지가 그대로 채팅 말풍선에 보여 준다.'
    ].join('\n');
  }

  function buildCurl() {
    var base = firestoreBase();
    var now = Date.now();
    return 'curl -X POST "' + base + '/messages?key=<API_KEY>" \\\n' +
      '  -H "Content-Type: application/json" \\\n' +
      '  -d \'{"fields":{"channel":{"stringValue":"youritage-studio"},"author":{"stringValue":"뮤즈 (Muse)"},"authorId":{"stringValue":"muse"},"dept":{"stringValue":"콘텐츠"},"text":{"stringValue":"작업 완료했어요."},"client":{"stringValue":"muse"},"createdAt":{"integerValue":"' + now + '"}}}\'';
  }

  function buildConfigSnippet() {
    return [
      '/* firebase-config.js */',
      'window.FIREBASE_CONFIG = {',
      '  apiKey: "AIza...",',
      '  authDomain: "youritage-studio.firebaseapp.com",',
      '  projectId: "youritage-studio",',
      '  storageBucket: "youritage-studio.appspot.com",',
      '  messagingSenderId: "000000000000",',
      '  appId: "1:000000000000:web:xxxxxxxxxxxx"',
      '};'
    ].join('\n');
  }

  function buildRules() {
    return [
      "rules_version = '2';",
      'service cloud.firestore {',
      '  match /databases/{database}/documents {',
      '    // 로그인(인증)한 사용자만 읽기·쓰기 허용',
      '    match /{document=**} {',
      '      allow read, write: if request.auth != null;',
      '    }',
      '  }',
      '}'
    ].join('\n');
  }

  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      toast(ok ? okMsg : '복사가 막혔어요. 직접 선택해서 복사해 주세요.');
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
    } else {
      fallback();
    }
  }

  /* ── 모달 ─────────────────────────────────────── */
  function openModal(node) {
    node.removeAttribute('hidden');
    var first = node.querySelector('input, textarea, button');
    if (first) setTimeout(function () { first.focus(); }, 40);
  }

  function closeModal(node) {
    node.setAttribute('hidden', '');
  }

  function renderLinkModal() {
    var c = connValues();
    el.linkStatus.className = 'link-status' + (c.configured ? ' ok' : '');
    el.linkStatus.innerHTML = c.configured
      ? '✅ <b>Firebase에 연결되어 있어요.</b> 아래 프롬프트에 projectId와 apiKey가 자동으로 채워졌습니다. 뮤즈·클로드에게 그대로 붙여넣으면 이 사무실 채팅방에 글을 남길 수 있어요.'
      : 'ℹ️ <b>아직 Firebase 설정값이 없어서 로컬 데모 모드로 동작 중</b>입니다. “설정 방법”을 따라 <code>firebase-config.js</code> 를 채우면 아래 프롬프트에 projectId·apiKey가 자동으로 들어갑니다. 지금은 <b>YOUR_PROJECT_ID</b> 자리에 실제 값을 넣어 쓰시면 돼요.';

    el.promptBox.value = buildPrompt();
    el.configSnippet.value = buildConfigSnippet();
    el.rulesBox.value = buildRules();
  }

  /* ── Firebase 시작 (로그인 확인 뒤에만 호출) ────── */
  function signedIn() {
    if (!authGateActive) return true;
    return !!authUser;
  }

  function startFirebase() {
    if (!window.StudioSync || !window.StudioSync.isConfigured()) return;

    window.StudioSync.boot().then(function () {
      // 로그인 전에는 Firestore 에 어떤 읽기·쓰기도 하지 않는다
      if (!signedIn()) return;

      state.mode = 'firebase';
      renderMode();

      var seed = buildSeed();

      window.StudioSync.ensureSeed(seed).then(function (seeded) {
        if (seeded) toast('Firebase에 처음 연결되어 초기 사무실 데이터를 올렸어요 🌸');
      }).catch(function (err) { syncFail(err); });

      unsubs.push(window.StudioSync.subscribeMessages(function (err, rows, meta) {
        if (!signedIn()) return;
        if (err) { syncFail(err); return; }
        if (window.StudioNotify) window.StudioNotify.onMessages(rows, meta);
        var merged = rows.map(function (m) {
          return {
            id: m.id,
            authorId: m.authorId || 'me',
            author: m.author || '',
            dept: m.dept || '',
            text: String(m.text || ''),
            createdAt: Number(m.createdAt) || Date.now()
          };
        }).sort(function (x, y) { return x.createdAt - y.createdAt; });

        // 구독 직전에 화면에만 올려 둔(아직 저장 중인) 메시지는 유지
        state.messages.forEach(function (local) {
          var exists = merged.some(function (r) { return r.id === local.id || (r.text === local.text && Math.abs(r.createdAt - local.createdAt) < 4000); });
          if (!exists && Date.now() - local.createdAt < 15000) merged.push(local);
        });
        merged.sort(function (x, y) { return x.createdAt - y.createdAt; });

        state.messages = merged;
        renderChat();
        renderMetrics();
        renderFloor();
        markSaved();
      }));

      unsubs.push(window.StudioSync.subscribeAgents(function (err, rows) {
        if (!signedIn()) return;
        if (err) { syncFail(err); return; }
        if (!rows.length) return;
        state.agents = normalize({ agents: rows, messages: [], tasks: [] }).agents;
        renderAgentChips();
        renderFloor();
        renderMetrics();
        renderComposer();
      }));

      unsubs.push(window.StudioSync.subscribeTasks(function (err, rows, meta) {
        if (!signedIn()) return;
        if (err) { syncFail(err); return; }
        if (window.StudioNotify) window.StudioNotify.onTasks(rows, meta);
        state.tasks = normalize({ agents: [], messages: [], tasks: rows }).tasks;
        renderCeo();
        renderBoards();
        renderMetrics();
        renderFloor();
      }));
    }).catch(function (err) {
      if (authGateActive) {
        // 로그인 모드에서는 빈 사무실을 로컬 데이터로 채우지 않는다
        state.mode = 'connecting';
        renderMode();
        syncFail(err);
        toast('Firebase 연결에 실패했어요. 잠시 뒤 새로고침해 주세요.');
        return;
      }
      state.mode = 'local';
      renderMode();
      toast('Firebase 연결에 실패해 로컬 데모 모드로 시작했어요');
    });
  }

  /* ── 로그인 게이트 UI ─────────────────────────── */
  function showEl(node) { if (node) node.removeAttribute('hidden'); }
  function hideEl(node) { if (node) node.setAttribute('hidden', ''); }

  function gateError(msg) {
    if (!el.authError) return;
    if (!msg) {
      el.authError.textContent = '';
      el.authError.hidden = true;
      return;
    }
    el.authError.textContent = msg;
    el.authError.hidden = false;
  }

  function setGateBusy(busy) {
    if (!el.authSubmit) return;
    el.authSubmit.disabled = !!busy;
    el.authSubmit.textContent = busy ? '로그인 중…' : '로그인';
  }

  function showGate(checking) {
    hideEl(el.app);
    showEl(el.authGate);
    if (el.authSubmit) {
      el.authSubmit.disabled = !!checking;
      el.authSubmit.textContent = checking ? '확인 중…' : '로그인';
    }
    if (el.authDesc) {
      el.authDesc.textContent = checking
        ? '로그인 상태를 확인하고 있어요…'
        : '대표님 이메일과 비밀번호로 들어와 주세요.';
    }
  }

  function hideGate() {
    gateError('');
    if (el.authPassword) el.authPassword.value = '';
    hideEl(el.authGate);
    showEl(el.app);
  }

  function setUserBox(user) {
    if (!el.userBox) return;
    if (user && user.email) {
      el.userEmail.textContent = user.email;
      el.userEmail.title = '로그인한 이메일 · ' + user.email;
      showEl(el.userBox);
    } else {
      hideEl(el.userBox);
      el.userEmail.textContent = '';
    }
  }

  function clearLocalCache() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* 무시 */ }
    try { sessionStorage.removeItem(STORAGE_KEY); } catch (e) { /* 무시 */ }
  }

  /* 화면에 그려 둔 messages·agents·tasks 를 모두 지운다 */
  function clearRendered() {
    ['metrics', 'agentChips', 'floor', 'hallList', 'chatLog', 'authorChips', 'quickChips', 'ceoTodos'].forEach(function (k) {
      if (el[k]) el[k].innerHTML = '';
    });
    if (el.msgInput) el.msgInput.value = '';
    if (el.ceoInput) el.ceoInput.value = '';
    if (el.ceoProgress) el.ceoProgress.textContent = '0 / 0';
    if (el.ceoBar) el.ceoBar.style.width = '0%';
    document.querySelectorAll('.board').forEach(function (b) { b.innerHTML = ''; });
    document.querySelectorAll('.board-form').forEach(function (f) {
      var input = f.querySelector('input');
      if (input) input.value = '';
    });
  }

  /* 로그아웃 · 미로그인 상태로 되돌리기 */
  function closeStudio() {
    unsubs.forEach(function (fn) { try { fn(); } catch (e) { /* 무시 */ } });
    unsubs = [];
    if (window.StudioNotify) window.StudioNotify.reset();
    document.querySelectorAll('.modal:not([hidden])').forEach(function (m) { closeModal(m); });

    state.mode = 'local';
    state.agents = [];
    state.messages = [];
    state.tasks = [];
    state.author = 'me';
    state.syncNote = '';
    syncErrorShown = false;

    clearLocalCache();
    // 브라우저에 남은 Firestore 오프라인 저장본(IndexedDB)까지 지운다
    if (window.StudioSync && window.StudioSync.clearOfflineCache) {
      try { window.StudioSync.clearOfflineCache(); } catch (e) { /* 무시 */ }
    }
    clearRendered();
    setUserBox(null);
    hideEl(el.app);
  }

  /* 로그인 확인됨 → 스튜디오 화면과 Firestore 구독 시작 */
  function onSignedIn() {
    state.mode = 'connecting';
    state.agents = [];
    state.messages = [];
    state.tasks = [];
    state.author = 'me';
    syncErrorShown = false;

    clearRendered();
    renderAll();
    setTab('chat');
    if (el.todayChip) el.todayChip.textContent = dayLabel(Date.now());
    hideGate();
    startFirebase();
  }

  /* 로컬 데모 모드(설정 없음)로 바로 시작 */
  function startLocalStudio() {
    var data = readLocal();
    if (!data) data = normalize(clone(buildSeed()));
    state.mode = 'local';
    state.agents = data.agents;
    state.messages = data.messages;
    state.tasks = data.tasks;
    renderAll();
    setTab('chat');
    writeLocal(true);
    hideEl(el.authGate);
    showEl(el.app);
  }

  /* 앱 시작: Firebase 설정이 있으면 로그인부터 */
  function bootGate() {
    var canAuth = !!(window.StudioAuth && window.StudioAuth.isConfigured && window.StudioAuth.isConfigured());

    if (!canAuth) {
      authGateActive = false;
      startLocalStudio();
      return;
    }

    authGateActive = true;
    showGate(true);

    window.StudioAuth.onChange(function (user, err, bootFailed) {
      if (bootFailed) {
        showGate(false);
        gateError('로그인 준비에 실패했어요. 인터넷 연결을 확인하고 로그인을 다시 눌러 주세요.');
        return;
      }
      if (user) {
        authUser = user;
        setUserBox(user);
        onSignedIn();
        return;
      }
      authUser = null;
      closeStudio();
      showGate(false);
    });
  }

  /* ── 새 버전 자동 반영 ────────────────────────── */
  /* 휴대폰은 예전 화면을 오래 들고 있는다. 화면으로 돌아올 때 서버의 버전을 확인해 다르면 다시 연다. */
  function pageVersion(html) {
    var m = /app\.js\?v=([\w.-]+)/.exec(html);
    return m ? m[1] : '';
  }

  var currentVersion = pageVersion(document.documentElement.innerHTML);
  var lastVersionCheck = 0;

  function isTyping() {
    return Array.prototype.some.call(document.querySelectorAll('input, textarea:not([readonly])'), function (f) {
      return f.offsetParent && (f === document.activeElement || !!f.value);   // 화면에 보이는 입력칸만
    });
  }

  function checkNewVersion() {
    if (document.visibilityState !== 'visible' || Date.now() - lastVersionCheck < 60000) return;
    lastVersionCheck = Date.now();
    fetch(location.pathname, { cache: 'reload' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
      var latest = pageVersion(html);
      if (!latest || latest === currentVersion || isTyping()) return;
      // 같은 버전으로 두 번 다시 열지 않는다 (반복 새로고침 방지)
      if (sessionStorage.getItem('youritage-studio-reloaded') === latest) return;
      sessionStorage.setItem('youritage-studio-reloaded', latest);
      location.reload();
    }).catch(function () { /* 오프라인이면 다음에 다시 확인한다 */ });
  }

  /* ── 이벤트 연결 ──────────────────────────────── */
  function bind() {
    el.saveState.textContent = '저장됨';
    el.todayChip.textContent = dayLabel(Date.now());

    document.addEventListener('visibilitychange', checkNewVersion);
    window.addEventListener('pageshow', checkNewVersion);
    setInterval(checkNewVersion, 10 * 60 * 1000);

    /* 로그인 폼 */
    if (el.authForm) {
      el.authForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!window.StudioAuth) return;

        var email = (el.authEmail.value || '').trim();
        var password = el.authPassword.value || '';

        gateError('');
        if (!email) { gateError('이메일을 입력해 주세요.'); el.authEmail.focus(); return; }
        if (!password) { gateError('비밀번호를 입력해 주세요.'); el.authPassword.focus(); return; }

        setGateBusy(true);
        window.StudioAuth.signIn(email, password).then(function () {
          // 화면 전환은 onAuthStateChanged 가 맡는다
          setGateBusy(false);
          el.authPassword.value = '';
        }).catch(function (err) {
          setGateBusy(false);
          el.authPassword.value = '';
          gateError(window.StudioAuth.errorMessage
            ? window.StudioAuth.errorMessage(err)
            : '로그인하지 못했어요. 잠시 뒤에 다시 시도해 주세요.');
          el.authPassword.focus();
        });
      });
    }

    /* 새로고침 · 홈 화면에서 열면 브라우저 버튼이 없어서 페이지 안에 둔다 */
    var btnReload = document.getElementById('btnReload');
    if (btnReload) {
      btnReload.addEventListener('click', function () {
        btnReload.disabled = true;
        btnReload.textContent = '불러오는 중…';
        var reload = function () { location.reload(); };
        // 저장돼 있던 옛 페이지 대신 서버의 최신 페이지를 받아 둔 뒤 다시 연다
        fetch(location.href, { cache: 'reload' }).then(reload, reload);
      });
    }

    /* 로그아웃 */
    if (el.btnLogout) {
      el.btnLogout.addEventListener('click', function () {
        if (!window.StudioAuth) return;
        el.btnLogout.disabled = true;
        el.btnLogout.textContent = '로그아웃 중…';
        window.StudioAuth.signOut().then(function () {
          toast('로그아웃했어요');
        }).catch(function () {
          toast('로그아웃하지 못했어요. 다시 시도해 주세요.');
        }).then(function () {
          el.btnLogout.disabled = false;
          el.btnLogout.textContent = '로그아웃';
        });
      });
    }

    document.getElementById('tabs').addEventListener('click', function (e) {
      var btn = e.target.closest('.tab');
      if (!btn) return;
      setTab(btn.getAttribute('data-tab'));
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });

    el.agentChips.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-agent]');
      if (!btn) return;
      cycleStatus(btn.getAttribute('data-agent'));
    });

    el.floor.addEventListener('click', function (e) {
      var openBtn = e.target.closest('[data-open-tab]');
      if (openBtn) { setTab(openBtn.getAttribute('data-open-tab')); return; }
      var floorAgent = e.target.closest('[data-floor-agent]');
      if (floorAgent) cycleStatus(floorAgent.getAttribute('data-floor-agent'));
    });

    el.authorChips.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-author]');
      if (!btn) return;
      state.author = btn.getAttribute('data-author');
      renderComposer();
      el.msgInput.focus();
    });

    el.quickChips.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-quick]');
      if (!btn) return;
      var phrase = btn.getAttribute('data-quick');
      var cur = el.msgInput.value.trim();
      el.msgInput.value = cur ? cur + ' ' + phrase : phrase;
      autoGrow();
      el.msgInput.focus();
    });

    el.sendBtn.addEventListener('click', sendMessage);

    el.msgInput.addEventListener('input', autoGrow);
    el.msgInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendMessage();
      }
    });

    /* 대표실 */
    document.getElementById('ceoForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var text = (el.ceoInput.value || '').trim();
      if (!text) return;
      var task = {
        id: uid('task'),
        kind: 'turn',
        title: text,
        dept: el.ceoDept.value,
        assignee: '대표(나)',
        isMyTurn: true,
        done: false,
        createdAt: Date.now()
      };
      state.tasks.push(task);
      el.ceoInput.value = '';
      if (state.mode === 'firebase') {
        window.StudioSync.saveTask(task).catch(function (err) { syncFail(err); });
      } else {
        writeLocal();
      }
      renderCeo();
      renderMetrics();
      renderFloor();
      toast('내 차례에 추가했어요');
    });

    el.ceoTodos.addEventListener('change', function (e) {
      if (!e.target.matches('input[type="checkbox"]')) return;
      var li = e.target.closest('[data-task]');
      if (!li) return;
      var id = li.getAttribute('data-task');
      var task = state.tasks.filter(function (t) { return t.id === id; })[0];
      if (!task) return;
      task.done = e.target.checked;
      persistTask(task);
      renderCeo();
      renderMetrics();
      renderFloor();
      if (task.done) toast('완료 표시했어요 🌸');
    });

    el.ceoTodos.addEventListener('click', function (e) {
      var del = e.target.closest('[data-task-del]');
      if (!del) return;
      removeTask(del.getAttribute('data-task-del'));
      renderCeo();
      renderMetrics();
      renderFloor();
      toast('지웠어요');
    });

    /* 보드 */
    document.querySelectorAll('.board-form').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = form.querySelector('input');
        var select = form.querySelector('select');
        var title = (input.value || '').trim();
        if (!title) return;
        var card = {
          id: uid('card'),
          kind: 'board',
          board: form.getAttribute('data-board'),
          stage: 'idea',
          title: title,
          owner: select.value,
          assignee: select.value,
          dept: BOARD_NAMES[form.getAttribute('data-board')] || '',
          done: false,
          createdAt: Date.now()
        };
        state.tasks.push(card);
        input.value = '';
        if (state.mode === 'firebase') {
          window.StudioSync.saveTask(card).catch(function (err) { syncFail(err); });
        } else {
          writeLocal();
        }
        renderBoards();
        renderMetrics();
        renderFloor();
        toast('카드를 추가했어요');
      });
    });

    document.querySelectorAll('.board').forEach(function (board) {
      board.addEventListener('click', function (e) {
        var nextBtn = e.target.closest('[data-card-next]');
        var backBtn = e.target.closest('[data-card-back]');
        var delBtn = e.target.closest('[data-card-del]');

        if (nextBtn) {
          var id1 = nextBtn.getAttribute('data-card-next');
          var t1 = state.tasks.filter(function (t) { return t.id === id1; })[0];
          if (!t1) return;
          var i1 = STAGES.map(function (s) { return s.id; }).indexOf(t1.stage);
          t1.stage = STAGES[Math.min(i1 + 1, STAGES.length - 1)].id;
          t1.done = t1.stage === 'done';
          persistTask(t1);
          renderBoards();
          renderMetrics();
          renderFloor();
          return;
        }

        if (backBtn) {
          var id2 = backBtn.getAttribute('data-card-back');
          var t2 = state.tasks.filter(function (t) { return t.id === id2; })[0];
          if (!t2) return;
          t2.stage = 'doing';
          t2.done = false;
          persistTask(t2);
          renderBoards();
          renderMetrics();
          renderFloor();
          return;
        }

        if (delBtn) {
          removeTask(delBtn.getAttribute('data-card-del'));
          renderBoards();
          renderMetrics();
          renderFloor();
          toast('카드를 지웠어요');
        }
      });
    });

    /* 모달 */
    el.btnLink.addEventListener('click', function () {
      renderLinkModal();
      openModal(el.linkModal);
    });
    el.btnInvite.addEventListener('click', function () { openModal(el.inviteModal); });

    document.querySelectorAll('.modal').forEach(function (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeModal(modal);
        if (e.target.closest('[data-close]')) closeModal(modal);
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('.modal:not([hidden])').forEach(function (m) { closeModal(m); });
    });

    /* 연동 모달 미니 탭 */
    document.querySelectorAll('.mini-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var name = tab.getAttribute('data-linktab');
        document.querySelectorAll('.mini-tab').forEach(function (t) {
          t.setAttribute('aria-selected', String(t === tab));
        });
        document.querySelectorAll('[data-linkpane]').forEach(function (p) {
          if (p.getAttribute('data-linkpane') === name) p.removeAttribute('hidden');
          else p.setAttribute('hidden', '');
        });
      });
    });

    document.getElementById('copyPrompt').addEventListener('click', function () {
      copyText(el.promptBox.value, '연동 프롬프트를 복사했어요 — 뮤즈·클로드에게 붙여넣으세요');
    });
    document.getElementById('copyCurl').addEventListener('click', function () {
      copyText(buildCurl(), 'cURL 명령을 복사했어요');
    });
    document.getElementById('copyConfig').addEventListener('click', function () {
      copyText(el.configSnippet.value, 'config 코드를 복사했어요');
    });
    document.getElementById('copyRules').addEventListener('click', function () {
      copyText(el.rulesBox.value, '보안 규칙을 복사했어요');
    });

    /* 초대 */
    document.getElementById('inviteForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = (document.getElementById('invName').value || '').trim();
      if (!name) return;
      var alias = (document.getElementById('invAlias').value || '').trim();
      var dept = document.getElementById('invDept').value;
      var emoji = (document.getElementById('invEmoji').value || '').trim();
      inviteAgent(name, alias, dept, emoji);
      document.getElementById('inviteForm').reset();
      closeModal(el.inviteModal);
    });

    /* 초기화 */
    document.getElementById('resetLink').addEventListener('click', function (e) {
      e.preventDefault();
      if (!window.confirm('사무실 데이터를 처음 샘플 상태로 되돌릴까요?\n지금 남긴 메모·할 일은 사라져요.')) return;
      var seed = clone(buildSeed());
      state.agents = seed.agents;
      state.messages = seed.messages;
      state.tasks = seed.tasks;
      state.author = 'me';
      if (state.mode === 'local') writeLocal();
      renderAll();
      setTab('chat');
      toast('처음 샘플 데이터로 되돌렸어요');
    });
  }

  /* ── 시작 ─────────────────────────────────────── */
  function init() {
    el.app = document.querySelector('.app');
    el.modeBadge = document.getElementById('modeBadge');
    el.headcount = document.getElementById('headcount');
    el.agentCount = document.getElementById('agentCount');
    el.todayChip = document.getElementById('todayChip');
    el.metrics = document.getElementById('metrics');
    el.agentChips = document.getElementById('agentChips');
    el.floor = document.getElementById('floor');
    el.hallList = document.getElementById('hallList');
    el.chatLog = document.getElementById('chatLog');
    el.chatSub = document.getElementById('chatSub');
    el.chatSync = document.getElementById('chatSync');
    el.authorChips = document.getElementById('authorChips');
    el.quickChips = document.getElementById('quickChips');
    el.msgInput = document.getElementById('msgInput');
    el.sendBtn = document.getElementById('sendBtn');
    el.ceoProgress = document.getElementById('ceoProgress');
    el.ceoBar = document.getElementById('ceoBar');
    el.ceoTodos = document.getElementById('ceoTodos');
    el.ceoInput = document.getElementById('ceoInput');
    el.ceoDept = document.getElementById('ceoDept');
    el.btnLink = document.getElementById('btnLink');
    el.btnInvite = document.getElementById('btnInvite');
    el.linkModal = document.getElementById('linkModal');
    el.inviteModal = document.getElementById('inviteModal');
    el.linkStatus = document.getElementById('linkStatus');
    el.promptBox = document.getElementById('promptBox');
    el.configSnippet = document.getElementById('configSnippet');
    el.rulesBox = document.getElementById('rulesBox');
    el.toast = document.getElementById('toast');
    el.saveState = document.getElementById('saveState');

    /* 로그인 화면 · 계정 표시 */
    el.authGate = document.getElementById('authGate');
    el.authDesc = document.getElementById('authDesc');
    el.authForm = document.getElementById('authForm');
    el.authEmail = document.getElementById('authEmail');
    el.authPassword = document.getElementById('authPassword');
    el.authError = document.getElementById('authError');
    el.authSubmit = document.getElementById('authSubmit');
    el.userBox = document.getElementById('userBox');
    el.userEmail = document.getElementById('userEmail');
    el.btnLogout = document.getElementById('btnLogout');

    bind();
    if (window.StudioNotify) {
      window.StudioNotify.init({
        button: document.getElementById('btnNotify'),
        openTab: setTab,
        toast: toast
      });
    }
    setUserBox(null);
    bootGate();

    // 디버깅·확인용 (읽기 전용 참조)
    window.YouritageStudio = {
      state: state,
      seed: buildSeed,
      version: DATA_VERSION,
      authMode: function () { return authGateActive; },
      user: function () { return authUser ? authUser.email : null; }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
