// 일정 추가/수정/삭제와 알림 계산. 외부 서비스에 의존하지 않아서 테스트하기 쉬워요.
import type { Action } from "./assistant.ts";
import type { BotState, ScheduleEvent } from "./store.ts";
import { describeReminder, formatKst, parseKstIso } from "./time.ts";

const MINUTE = 60 * 1000;
/** 봇이 꺼져 있다가 늦게 확인했을 때, 이 시간보다 더 늦은 알림은 보내지 않아요 */
const STALE_REMINDER_MS = 6 * 60 * MINUTE;
/** 끝난 일정은 하루 지나면 정리해요 */
const KEEP_PAST_MS = 24 * 60 * MINUTE;

function cleanMinutes(list: number[]): number[] {
  return [...new Set(list.filter((m) => Number.isInteger(m) && m >= 0))].sort((a, b) => b - a);
}

export function describeReminders(list: number[]): string {
  return list.length ? list.map(describeReminder).join(", ") : "알림 없음";
}

/** 이미 시간이 지난 알림은 "보낸 것"으로 표시해서, 등록하자마자 옛날 알림이 오지 않게 해요 */
function markPastReminders(e: ScheduleEvent, now: number) {
  e.sent = e.reminders.filter((m) => e.start - m * MINUTE <= now);
}

function eventLine(e: ScheduleEvent): string {
  return `${formatKst(e.start)} — ${e.title} (🔔 ${describeReminders(e.reminders)})`;
}

/** Claude가 정한 action들을 실제로 적용하고, 사용자에게 보여줄 결과 줄들을 돌려줘요 */
export function applyActions(state: BotState, actions: Action[], now: number): string[] {
  const lines: string[] = [];
  for (const a of actions) {
    if (a.type === "add") {
      const start = parseKstIso(a.start);
      if (start === null || !a.title.trim()) {
        lines.push(`⚠️ "${a.title}" 일정의 시간을 이해하지 못했어요. 다시 말씀해 주세요.`);
        continue;
      }
      const e: ScheduleEvent = {
        id: state.nextId++,
        title: a.title.trim(),
        start,
        reminders: cleanMinutes(a.reminders_minutes ?? state.defaultReminders),
        sent: [],
      };
      markPastReminders(e, now);
      state.events.push(e);
      lines.push(`✅ 등록: ${eventLine(e)}`);
    } else if (a.type === "update") {
      const e = state.events.find((x) => x.id === a.id);
      if (!e) {
        lines.push("⚠️ 바꿀 일정을 찾지 못했어요.");
        continue;
      }
      if (a.title?.trim()) e.title = a.title.trim();
      if (a.start !== null) {
        const start = parseKstIso(a.start);
        if (start === null) {
          lines.push(`⚠️ "${e.title}"의 새 시간을 이해하지 못했어요.`);
          continue;
        }
        e.start = start;
      }
      if (a.reminders_minutes !== null) e.reminders = cleanMinutes(a.reminders_minutes);
      markPastReminders(e, now);
      lines.push(`✏️ 수정: ${eventLine(e)}`);
    } else if (a.type === "delete") {
      const i = state.events.findIndex((x) => x.id === a.id);
      if (i < 0) {
        lines.push("⚠️ 지울 일정을 찾지 못했어요.");
        continue;
      }
      const [e] = state.events.splice(i, 1);
      lines.push(`🗑️ 삭제: ${formatKst(e.start)} — ${e.title}`);
    } else if (a.type === "set_default_reminders") {
      state.defaultReminders = cleanMinutes(a.reminders_minutes);
      lines.push(
        `⚙️ 앞으로 새 일정의 기본 알림: ${describeReminders(state.defaultReminders)}\n(이미 등록된 일정은 그대로예요. 바꾸고 싶으면 말씀해 주세요.)`,
      );
    }
  }
  return lines;
}

export function listEvents(state: BotState, now: number): string {
  const upcoming = state.events.filter((e) => e.start >= now).sort((a, b) => a.start - b.start);
  if (!upcoming.length) return "📭 앞으로 잡힌 일정이 없어요.";
  return ["📅 다가오는 일정", ...upcoming.map((e) => `• ${eventLine(e)}`)].join("\n");
}

/**
 * 지금 보내야 할 알림 메시지들을 만들고, 보낸 것으로 표시해요. 지난 일정도 정리해요.
 * changed가 false면 저장할 필요가 없어요 (KV 무료 쓰기 한도를 아끼려고 매분 저장하지 않아요).
 */
export function collectDueReminders(
  state: BotState,
  now: number,
): { messages: string[]; changed: boolean } {
  const messages: string[] = [];
  let changed = false;
  for (const e of state.events) {
    for (const m of e.reminders) {
      if (e.sent.includes(m)) continue;
      const fireAt = e.start - m * MINUTE;
      if (fireAt > now) continue;
      e.sent.push(m);
      changed = true;
      if (now - fireAt > STALE_REMINDER_MS) continue;
      messages.push(
        m === 0
          ? `⏰ 지금 일정이에요: ${e.title} (${formatKst(e.start)})`
          : `⏰ ${describeReminder(m).replace(/ 전$/, "")} 뒤 일정: ${e.title} (${formatKst(e.start)})`,
      );
    }
  }
  const before = state.events.length;
  state.events = state.events.filter((e) => e.start > now - KEEP_PAST_MS);
  if (state.events.length !== before) changed = true;
  return { messages, changed };
}
