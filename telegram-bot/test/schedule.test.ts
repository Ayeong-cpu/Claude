import { test } from "node:test";
import assert from "node:assert/strict";
import { applyActions, collectDueReminders, listEvents } from "../src/schedule.ts";
import { emptyState } from "../src/store.ts";
import { formatKst, parseKstIso, toKstIso } from "../src/time.ts";

const at = (s: string) => parseKstIso(s)!;

test("KST 변환", () => {
  assert.equal(toKstIso(at("2026-11-28T15:00")), "2026-11-28T15:00");
  assert.equal(new Date(at("2026-11-28T15:00")).toISOString(), "2026-11-28T06:00:00.000Z");
  assert.equal(formatKst(at("2026-11-28T15:00")), "11월 28일(토) 15:00");
  assert.equal(parseKstIso("2026-02-30T10:00"), null);
  assert.equal(parseKstIso("내일 3시"), null);
});

test("기본 알림(1시간 전)으로 등록하고 제때 알림", () => {
  const s = emptyState();
  s.ownerChatId = 1;
  const now = at("2026-11-27T10:00");
  const lines = applyActions(s, [{ type: "add", title: "치과", start: "2026-11-28T15:00", reminders_minutes: null }], now);
  assert.match(lines[0], /치과.*1시간 전/);
  assert.deepEqual(collectDueReminders(s, at("2026-11-28T13:59")), { messages: [], changed: false });
  const due = collectDueReminders(s, at("2026-11-28T14:00"));
  assert.deepEqual(due.messages, ["⏰ 1시간 뒤 일정: 치과 (11월 28일(토) 15:00)"]);
  assert.equal(collectDueReminders(s, at("2026-11-28T14:01")).messages.length, 0, "두 번 보내지 않음");
});

test("일정마다 다른 알림 + 기본 알림 변경", () => {
  const s = emptyState();
  const now = at("2026-11-27T10:00");
  applyActions(s, [
    { type: "set_default_reminders", reminders_minutes: [30] },
    { type: "add", title: "저녁", start: "2026-11-29T19:00", reminders_minutes: [1440, 30] },
    { type: "add", title: "회의", start: "2026-11-29T10:00", reminders_minutes: null },
  ], now);
  assert.deepEqual(s.events.map((e) => e.reminders), [[1440, 30], [30]]);
  assert.deepEqual(collectDueReminders(s, at("2026-11-28T19:00")).messages, ["⏰ 1일 뒤 일정: 저녁 (11월 29일(일) 19:00)"]);
  assert.match(listEvents(s, now), /회의[\s\S]*저녁/);
});

test("수정/삭제, 이미 지난 알림은 보내지 않음", () => {
  const s = emptyState();
  const now = at("2026-11-27T10:00");
  applyActions(s, [{ type: "add", title: "치과", start: "2026-11-27T10:30", reminders_minutes: null }], now);
  assert.equal(collectDueReminders(s, now).messages.length, 0, "30분 남았는데 1시간 전 알림이 뒤늦게 오면 안 됨");
  applyActions(s, [{ type: "update", id: 1, title: null, start: "2026-11-27T16:00", reminders_minutes: null }], now);
  assert.equal(collectDueReminders(s, at("2026-11-27T15:00")).messages.length, 1, "시간을 미루면 알림 다시 살아남");
  const lines = applyActions(s, [{ type: "delete", id: 1 }, { type: "delete", id: 99 }], now);
  assert.match(lines[0], /삭제/);
  assert.match(lines[1], /찾지 못했/);
  assert.equal(s.events.length, 0);
});

test("지난 일정은 하루 뒤 정리", () => {
  const s = emptyState();
  applyActions(s, [{ type: "add", title: "a", start: "2026-11-27T12:00", reminders_minutes: [] }], at("2026-11-27T10:00"));
  assert.equal(collectDueReminders(s, at("2026-11-28T11:00")).changed, false);
  assert.equal(collectDueReminders(s, at("2026-11-28T12:01")).changed, true);
  assert.equal(s.events.length, 0);
});
