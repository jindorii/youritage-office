/* ============================================================
   유리티지 스튜디오 · Firebase 설정 파일
   ------------------------------------------------------------
   지금은 아래 FIREBASE_CONFIG 가 채워져 있어서
   '로그인 → Firestore 실시간 공유' 모드로 동작합니다.

   - 값을 그대로 두면 : 로그인한 사람만 들어오고, 데이터는 Firestore 에 저장·공유됩니다.
   - null 로 바꾸면    : 로그인 없이 이 브라우저에만 저장되는 로컬 데모 모드로 돌아갑니다.

   [설정 방법]
   1) Firebase 콘솔(https://console.firebase.google.com)에서 프로젝트를 만들고
      Firestore Database 를 생성합니다.
   2) Authentication → Sign-in method 에서 이메일/비밀번호를 켜고 계정을 추가합니다.
   3) 프로젝트 설정 → 내 앱 → 웹 앱(</>) 추가 → firebaseConfig 값을 복사해 아래에 넣습니다.
   4) Firestore 규칙은 로그인한 사용자만 허용(request.auth != null)하도록 걸어 둡니다.

   ※ apiKey 는 웹 앱에서 공개되는 값입니다. 비밀은 규칙으로 지킵니다.
   ============================================================ */

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyBnsuso07I2pBduzh-tSO762-9jMcBQNV8",
  authDomain: "youritage-studio.firebaseapp.com",
  projectId: "youritage-studio",
  storageBucket: "youritage-studio.firebasestorage.app",
  messagingSenderId: "755118330924",
  appId: "1:755118330924:web:71736a2e5a0bc12df9ed89"
};
