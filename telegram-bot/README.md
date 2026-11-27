# 📅 텔레그램 일정 비서 봇

편하게 말로 보내면 Claude가 알아듣고 일정을 적어 두고, 정해 둔 시간에 텔레그램으로 알려 주는 봇이에요.

```
나: 낼 3시 치과
봇: ✅ 등록: 11월 28일(토) 15:00 — 치과 (🔔 1시간 전)

나: 금욜 저녁 7시 민지랑 저녁, 하루 전이랑 30분 전에 알려줘
봇: ✅ 등록: 11월 29일(일) 19:00 — 민지랑 저녁 (🔔 1일 전, 30분 전)

나: 치과 4시로 미뤄줘
봇: ✏️ 수정: 11월 28일(토) 16:00 — 치과 (🔔 1시간 전)

나: 앞으로 기본 알림은 30분 전으로
봇: ⚙️ 앞으로 새 일정의 기본 알림: 30분 전

(다음 날 15:00)
봇: ⏰ 1시간 뒤 일정: 치과 (11월 28일(토) 16:00)
```

- 알림은 일정마다 따로 정할 수 있어요 ("2시간 전", "하루 전이랑 10분 전", "알림 없이", "정각에").
- 알림을 따로 말하지 않으면 **기본 알림**(처음엔 1시간 전)이 붙어요. 기본 알림도 말로 바꿀 수 있어요.
- "이번 주 일정 뭐 있어?"처럼 물어보면 답해 줘요. `/list`를 보내면 목록이 바로 나와요.
- 시간은 한국 시간 기준이에요.

---

## 📱 휴대폰으로 설정하기 (약 15분)

필요한 계정은 세 가지예요. 모두 휴대폰 브라우저로 만들 수 있어요.

### 1단계. 텔레그램 봇 만들기
1. 텔레그램에서 **@BotFather**를 검색해서 대화를 시작해요.
2. `/newbot`을 보내요.
3. 봇 이름(예: `내 비서`)과 아이디를 정해요. 아이디는 `bot`으로 끝나야 해요(예: `ayeong_schedule_bot`).
4. BotFather가 주는 **토큰**(`123456789:ABC...` 같은 문자열)을 복사해서 메모해 두세요. → 나중에 쓰는 `TELEGRAM_TOKEN`

### 2단계. Claude API 키 만들기
1. 브라우저에서 **platform.claude.com**에 가입하고 로그인해요.
2. **Billing**에서 크레딧을 충전해요. 최소 금액($5)이면 오래 써요(아래 '비용' 참고).
3. **API Keys** → **Create Key**를 누르고, 만들어진 키(`sk-ant-...`)를 복사해 둬요. → 나중에 쓰는 `ANTHROPIC_API_KEY`

### 3단계. Cloudflare에 봇 올리기 (무료)
1. **dash.cloudflare.com**에 가입하고 로그인해요.
2. 메뉴에서 **Workers & Pages** → **Create** → **Import a repository**(GitHub에서 가져오기)를 골라요.
3. GitHub 계정을 연결하고 이 저장소(`claude`)를 선택해요.
4. 설정 화면에서 아래처럼 입력해요.
   - **Project name**: `schedule-bot`
   - **Branch**: 이 코드가 올라간 브랜치 (`main`에 합쳤다면 `main`)
   - **Root directory**(Advanced settings 안): `telegram-bot`
   - **Deploy command**: `npx wrangler deploy` (보통 이미 채워져 있어요)
5. **Deploy**를 눌러요. 처음 배포할 때 일정을 저장할 공간(KV)도 자동으로 만들어져요.

### 4단계. 비밀값 넣기
1. 방금 만든 `schedule-bot` → **Settings** → **Variables and Secrets** → **Add**를 눌러요.
2. 아래 두 개를 **Secret** 종류로 추가해요.
   | 이름 | 값 |
   |---|---|
   | `TELEGRAM_TOKEN` | 1단계에서 받은 토큰 |
   | `ANTHROPIC_API_KEY` | 2단계에서 받은 키 |
3. 저장(**Deploy**)해요.

### 5단계. 텔레그램과 연결하기
1. `schedule-bot` 화면에 있는 주소(`https://schedule-bot.<내아이디>.workers.dev`)를 복사해요.
2. 브라우저에서 그 주소 뒤에 **`/setup`**을 붙여 열어요.
   예: `https://schedule-bot.ayeong.workers.dev/setup`
3. `✅ 연결 완료!`가 보이면 끝이에요.

### 6단계. 써 보기
텔레그램에서 내 봇을 찾아 `/start`를 보내요.
**처음 말을 건 사람이 봇의 주인으로 등록**되고, 다른 사람은 이 봇을 쓸 수 없어요. 그러니 연결하자마자 바로 말을 걸어 주세요.

---

## 💰 비용

- **Cloudflare**: 무료 플랜으로 충분해요.
- **텔레그램**: 무료예요.
- **Claude API**: 메시지를 보낼 때마다 조금씩 나가요. 알림은 Claude를 쓰지 않아서 돈이 들지 않아요.
  - 기본 설정(`claude-opus-5-5`)은 말을 가장 잘 알아듣고, 메시지 하나에 대략 **10~30원**이에요.
  - 더 아끼고 싶으면 `wrangler.toml`의 `MODEL`을 `claude-haiku-5-5`로 바꾸세요. 메시지 하나에 **1원도 안 들어요**. 대신 아주 애매한 말은 가끔 덜 알아들을 수 있어요.
  - GitHub에서 `wrangler.toml`을 수정하면 Cloudflare가 자동으로 다시 배포해요.

## ❓ 문제가 생기면

| 증상 | 확인할 것 |
|---|---|
| `/setup`에서 연결 실패 | `TELEGRAM_TOKEN`을 정확히 넣었는지 확인해요 (앞뒤 공백 없이). |
| 봇이 "API 키가 맞지 않아요"라고 함 | `ANTHROPIC_API_KEY`를 다시 확인해요. |
| 봇이 "권한이 없어요"라고 함 | platform.claude.com에서 크레딧이 충전됐는지 확인해요. |
| 봇이 아무 대답도 안 함 | `/setup`을 다시 열어 보고, Cloudflare의 `schedule-bot` → **Logs**에서 오류를 확인해요. |
| 다른 계정이 주인으로 등록됨 | Cloudflare → **Storage & Databases** → **KV**에서 이 봇의 저장 공간 안 `state` 항목을 지우고 다시 `/start` 해요 (일정도 함께 지워져요). |

## 🛠️ 개발자용

```bash
npm install
npm test          # 일정/알림 로직 테스트
npm run typecheck # 타입 검사
npm run deploy    # wrangler로 직접 배포 (Cloudflare 로그인 필요)
```

구조:
- `src/index.ts`: 텔레그램 웹훅(`/telegram`), 연결(`/setup`), 1분마다 알림 확인(cron)
- `src/assistant.ts`: Claude에게 메시지를 보내 할 일(추가/수정/삭제/기본 알림 변경)을 JSON으로 받아요
- `src/schedule.ts`: 일정 적용과 알림 계산
- `src/store.ts`: Cloudflare KV에 저장
- `src/time.ts`: 한국 시간 변환
