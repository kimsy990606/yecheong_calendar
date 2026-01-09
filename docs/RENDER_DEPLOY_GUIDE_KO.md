# (비개발자용) Fly.io → Render 이전 가이드 (Supabase DB 유지)

이 프로젝트는 **Node.js(Express) + EJS** 기반이며, 데이터는 **Supabase**를 사용합니다.

목표:
1) Render에서 새로 배포해서 정상 동작 확인
2) 확인 후 Fly.io 서버를 멈추거나 삭제해서 과금 차단

---

## 1) 준비물

### A. Supabase 값(꼭 필요)
Render에 아래 환경변수를 등록해야 합니다.
- `SUPABASE_URL`
- `SUPABASE_KEY`
- (선택) `ADMIN_PASSWORD` : /admin 보호용

> ⚠️ `SUPABASE_KEY`가 **service role**인 경우 외부 유출되면 위험합니다.
> Render에만 넣고, GitHub/코드에는 절대 커밋하지 마세요.

### B. GitHub 레포(권장)
Render는 GitHub 레포를 연결해 자동 배포하는 방식이 가장 쉽습니다.
- GitHub에 새 레포 생성
- 이 폴더(=reservation_v2) 전체를 업로드

> 참고: `node_modules/`는 업로드하지 않아도 됩니다. (Render가 자동 설치)

---

## 2) Render에서 배포하기 (UI로 진행)

### 2-1) Web Service 만들기
1. Render 로그인
2. **New +** → **Web Service**
3. GitHub 연결(처음이면 승인)
4. 레포 선택

### 2-2) 설정값 입력
- **Environment / Runtime**: Node
- **Build Command**: `npm ci`
- **Start Command**: `npm start`

> Render는 자동으로 `PORT` 환경변수를 줍니다.
> 이 앱은 `process.env.PORT`를 사용하므로 추가 수정 없이 동작합니다.

### 2-3) Environment Variables 등록 (중요)
Render 서비스 화면 → **Environment** 메뉴에서 추가:
- `SUPABASE_URL` = (Supabase 대시보드 값)
- `SUPABASE_KEY` = (Supabase 키)
- `ADMIN_PASSWORD` = (원하면 설정)

### 2-4) 배포 & 테스트
배포가 끝나면 Render가 `.onrender.com` URL을 줍니다.

테스트 체크리스트:
- 메인 화면 접속
- 예약/등록 기능 동작
- `/admin` 접속(ADMIN_PASSWORD 설정 시 브라우저가 인증 요청)
- 데이터가 Supabase에 정상 저장되는지

에러가 나면:
- Render 서비스 화면 → **Logs**에서 에러 메시지 확인

---

## 3) Fly.io 과금 끊기 (Render 정상 확인 후)

### 3-1) 안전하게 먼저 멈추기
터미널에서 앱 이름을 확인:
- `fly apps list`

그 다음(앱 이름을 church-app이라고 가정):
- `fly scale count 0 -a church-app`

### 3-2) 완전 삭제(원할 때)
Render가 완전히 안정화됐고 Fly가 필요 없으면:
- `fly apps destroy church-app`

> 볼륨/고정 IP 등이 있으면 별도 과금 요소가 남을 수 있어요.
> 그 경우:
> - `fly volumes list -a church-app`
> - `fly ips list -a church-app`

---

## 4) QR/링크 안내
Fly 도메인에서 Render 도메인으로 바뀌므로:
- 기존 QR을 새 Render URL로 교체하거나
- 가능하면 커스텀 도메인을 붙여서(나중에 서버를 옮겨도 QR 변경 최소화)

---

## 5) 로컬 실행(참고)
```bash
npm install
cp .env.example .env
# .env에 SUPABASE_URL / SUPABASE_KEY 채우기
npm start
```
