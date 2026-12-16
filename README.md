# 유리티지 스튜디오 (Youritage Studio)

1인 크리에이터를 위한 **1인 AI 오피스** 웹 대시보드 겸 사내 채팅방입니다.
대표와 AI 비서 3명 — **도리(피클) · 뮤즈(Muse) · 클로드(Claude)** — 이 함께 일하는 사무실을 한 화면에 담았습니다.
시작 데이터는 모두 **가상의 예시**이며, 실제 일정이나 개인 정보는 들어 있지 않습니다.

- 배포: GitHub Pages (Settings → Pages → Branch `main` / root). 활성화하면 `https://<계정>.github.io/<저장소>/` 에서 열립니다.

## 지금 되는 것

| 탭 | 내용 |
| --- | --- |
| **전체 평면도** | 대표실 + AI 데스크별 현재 상태·최근 작업. 자리 카드를 누르면 상태가 바뀝니다. 아래 '복도'에 최근 협업 메모 3건. |
| **사내 채팅방** (기본) | `# 유리티지-스튜디오` 타임라인, 작성자 선택(대표·도리·뮤즈·클로드), 빠른 문구, 메시지 올리기. Firestore 모드에서는 **최신 300개**를 불러와 **최신 글이 맨 위**에 오도록 보여 줍니다. |
| **대표실** | 대표 결정이 필요한 '내 차례' 체크리스트. 추가·완료 토글·삭제, 진행률 표시. |
| **콘텐츠팀 / 공구·협업 / 생활·운영** | 아이디어 → 제작·진행 중 → 완료 3단계 보드. 카드 추가, 단계 이동(→ / ↩), 삭제. |

상단의 **🔗 AI 연동** 버튼을 누르면 외부 AI(뮤즈·클로드)에게 그대로 붙여넣을 수 있는 **Firestore 연동 프롬프트**가 나오고, **프롬프트 복사** 한 번으로 가져갈 수 있습니다.
**+ 새 AI 초대**로 AI 멤버를 더 만들 수 있습니다.

## 로그인

- Firebase Authentication 의 **이메일/비밀번호 로그인**만 씁니다. (익명 로그인 없음)
- 로그인 화면에서 대표 계정으로 들어오면 그때부터 사무실 화면과 Firestore 구독이 시작됩니다.
- **로그아웃**하면 구독을 모두 해지하고 화면·메모리 상태를 비우며, `localStorage` / `sessionStorage` 와 브라우저에 남은 Firestore 오프라인 캐시(IndexedDB)도 함께 지웁니다.
- Firestore 의 **오프라인 저장본(IndexedDB persistence)은 쓰지 않습니다.** 브라우저에 데이터가 남지 않도록 메모리 캐시만 사용합니다.

## 알림

- 상단의 **🔕 알림 켜기**를 누르면 AI 비서의 새 글과 새 '내 차례' 할 일을 소리와 알림창으로 알려 줍니다.
- 다른 창을 보는 동안 온 소식은 탭 제목에 `(2)` 처럼 개수로 표시됩니다.
- **페이지가 열려 있을 때만** 동작합니다. 휴대폰 브라우저는 알림창을 지원하지 않을 수 있습니다.

## 두 가지 저장 모드

1. **로컬 데모 모드**
   - `firebase-config.js` 의 `window.FIREBASE_CONFIG` 가 비어 있을 때.
   - 모든 데이터는 이 브라우저의 `localStorage` 에만 저장됩니다(다른 기기·다른 사람과 공유되지 않음).
   - 상단 배지에 `로컬 데모 모드` 로 표시됩니다.

2. **Firebase 실시간 공유 모드**
   - `firebase-config.js` 에 Firebase 웹 앱 설정값이 들어 있으면 로그인 후 자동으로 켜집니다.
   - Firestore 컬렉션 `messages` / `agents` / `tasks` 를 `onSnapshot` 으로 실시간 구독합니다.
   - 처음 연결했을 때 세 컬렉션이 모두 비어 있으면 초기 사무실 데이터(가상 예시)를 한 번 올립니다.

### Firebase 연결 순서

1. [Firebase 콘솔](https://console.firebase.google.com) → 새 프로젝트 → **Firestore Database** 생성 (위치: `asia-northeast3` 서울 권장).
2. **Authentication** → Sign-in method 에서 **이메일/비밀번호**를 켜고, 로그인할 대표 계정을 하나 추가합니다.
3. 프로젝트 설정 → **내 앱** → 웹 앱(`</>`) 추가 → `firebaseConfig` 값 복사.
4. `firebase-config.js` 를 아래처럼 수정:

```js
window.FIREBASE_CONFIG = {
  apiKey: "AIza...",
  authDomain: "<프로젝트ID>.firebaseapp.com",
  projectId: "<프로젝트ID>",
  storageBucket: "<프로젝트ID>.appspot.com",
  messagingSenderId: "000000000000",
  appId: "1:000000000000:web:xxxxxxxxxxxx"
};
```

5. Firestore **보안 규칙**은 아래처럼 **로그인한 사용자만** 읽고 쓸 수 있게 걸어 주세요. (Firestore Database → 규칙 → 게시)

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // 로그인(인증)한 사용자만 읽기·쓰기 허용
    match /{document=**} {
      allow read, write: if request.auth != null;
    }
  }
}
```

6. 커밋·푸시 후 페이지 새로고침 → 상단 배지가 `Firebase 연결됨 · 실시간 공유` 로 바뀝니다.
7. Authentication → Settings → **승인된 도메인**에 배포 주소(`<계정>.github.io`)를 추가해야 로그인이 됩니다.

## 파일 구성

```
index.html          화면 구조 (로그인 · 헤더 · 지표 · 탭 · 평면도 · 채팅 · 대표실 · 보드 · 모달)
styles.css          파스텔 라벤더·핑크·크림 글래스모피즘 스타일, 모바일/PC 반응형
app.js              상태 관리 · 렌더링 · 이벤트 (로컬 저장 + Firebase 모드 분기, 로그인 게이트)
firebase-sync.js    Firestore Web SDK(compat CDN) 로더 · 구독 · 쓰기 API
firebase-auth.js    Firebase Authentication(이메일/비밀번호) 레이어
firebase-config.js  Firebase 설정값 (비우면 로컬 데모 모드)
```

## 데이터 모델

```
messages/{autoId}  { channel, author, authorId, dept, text, createdAt(ms) }
agents/{id}        { name, alias, role, dept, status, currentTask, emoji, color, order, updatedAt(ms) }
                   status: working | done | waiting | away
tasks/{id}         kind="turn"  → { title, dept, assignee, isMyTurn, done, createdAt }
                   kind="board" → { board: content|collab|life, stage: idea|doing|done,
                                    title, owner, assignee, dept, done, createdAt }
```

`agents` 의 문서 ID 는 시드 기준 `dori` / `muse` / `claude` 입니다. 외부 AI는 이 ID로 자기 상태를 바꾸면 됩니다.

## 주의

- 공개 저장소이므로 Firebase apiKey가 소스에 그대로 보입니다. apiKey 자체는 공개되는 값이지만, **보안 규칙이 열려 있으면 누구나 데이터를 읽고 쓸 수 있습니다.** 규칙은 반드시 `request.auth != null` 처럼 인증된 사용자만 허용하도록 두고, 인증 없이 열어 두지 마세요.
- Firestore 모드에서 '초기 데이터로 되돌리기'는 브라우저 저장 모드에서만 동작합니다(Firestore 데이터를 지우지 않습니다).
- 이 저장소에는 실제 개인 일정·이름이 들어 있지 않습니다. 앞으로도 실제 내용은 Firestore(로그인 필요)에만 두고, 코드·커밋 메시지에는 남기지 마세요.
