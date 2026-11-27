// 한국 시간(KST, UTC+9) 기준으로 날짜를 다뤄요. 한국은 서머타임이 없어서 +9시간 고정이에요.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function kstParts(epochMs: number) {
  const d = new Date(epochMs + KST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: WEEKDAYS[d.getUTCDay()],
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-11-28T15:00" 처럼 Claude에게 보여줄 형식 */
export function toKstIso(epochMs: number): string {
  const p = kstParts(epochMs);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** "2026-11-28T15:00" (한국 시간) → epoch ms. 형식이 틀리면 null */
export function parseKstIso(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const utc = Date.UTC(y, mo - 1, d, h, mi) - KST_OFFSET_MS;
  // 2월 30일 같은 없는 날짜 걸러내기
  if (toKstIso(utc) !== s.trim()) return null;
  return utc;
}

/** "11월 28일(토) 15:00" 처럼 사람에게 보여줄 형식 */
export function formatKst(epochMs: number): string {
  const p = kstParts(epochMs);
  return `${p.month}월 ${p.day}일(${p.weekday}) ${pad(p.hour)}:${pad(p.minute)}`;
}

/** "2026년 11월 28일 토요일 15:00" — Claude에게 현재 시각을 알려줄 때 써요 */
export function describeNow(epochMs: number): string {
  const p = kstParts(epochMs);
  return `${p.year}년 ${p.month}월 ${p.day}일 ${p.weekday}요일 ${pad(p.hour)}:${pad(p.minute)}`;
}

/** 60 → "1시간 전", 90 → "1시간 30분 전", 1440 → "1일 전", 0 → "정각" */
export function describeReminder(minutes: number): string {
  if (minutes === 0) return "정각";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}일`);
  if (hours) parts.push(`${hours}시간`);
  if (mins) parts.push(`${mins}분`);
  return `${parts.join(" ")} 전`;
}
