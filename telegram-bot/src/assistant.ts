// 사용자가 아무렇게나 한 말을 Claude가 읽고 "무엇을 할지"를 정해진 JSON으로 돌려줘요.
import Anthropic from "@anthropic-ai/sdk";
import type { BotState } from "./store.ts";
import { describeNow, describeReminder, toKstIso } from "./time.ts";

export type Action =
  | { type: "add"; title: string; start: string; reminders_minutes: number[] | null }
  | {
      type: "update";
      id: number;
      title: string | null;
      start: string | null;
      reminders_minutes: number[] | null;
    }
  | { type: "delete"; id: number }
  | { type: "set_default_reminders"; reminders_minutes: number[] };

export interface AssistantResult {
  reply: string;
  actions: Action[];
}

const minutesArray = {
  type: "array",
  items: { type: "integer" },
  description: "일정 시작 몇 분 전에 알릴지. 정각=0, 1시간 전=60, 하루 전=1440",
};
const nullableMinutes = { anyOf: [minutesArray, { type: "null" }] };
const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };
const startField = { type: "string", description: "한국 시간 YYYY-MM-DDTHH:mm" };

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "actions"],
  properties: {
    reply: { type: "string" },
    actions: {
      type: "array",
      items: {
        anyOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["type", "title", "start", "reminders_minutes"],
            properties: {
              type: { type: "string", enum: ["add"] },
              title: { type: "string" },
              start: startField,
              reminders_minutes: nullableMinutes,
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["type", "id", "title", "start", "reminders_minutes"],
            properties: {
              type: { type: "string", enum: ["update"] },
              id: { type: "integer" },
              title: nullableString,
              start: { anyOf: [startField, { type: "null" }] },
              reminders_minutes: nullableMinutes,
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["type", "id"],
            properties: {
              type: { type: "string", enum: ["delete"] },
              id: { type: "integer" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["type", "reminders_minutes"],
            properties: {
              type: { type: "string", enum: ["set_default_reminders"] },
              reminders_minutes: minutesArray,
            },
          },
        ],
      },
    },
  },
};

const SYSTEM_PROMPT = `너는 텔레그램에서 동작하는 개인 일정 비서야. 사용자는 한국어로 대충, 줄여서, 오타를 섞어 말할 수 있어. 의도를 잘 헤아려서 일정을 관리해 줘.

할 수 있는 일 (actions):
- add: 새 일정 등록. start는 한국 시간 "YYYY-MM-DDTHH:mm". reminders_minutes는 사용자가 알림을 따로 말했을 때만 채우고, 아니면 null(기본 알림 사용).
- update: 기존 일정의 제목/시간/알림 변경. 바꾸지 않는 항목은 null.
- delete: 일정 삭제.
- set_default_reminders: 앞으로 쓸 기본 알림 변경 (예: "앞으로는 30분 전에 알려줘").
한 메시지에 일정이 여러 개면 action도 여러 개 만들어.

시간 해석 규칙:
- "내일", "모레", "다음 주 화요일", "이번 주말" 등은 아래 현재 시각 기준으로 계산해.
- 오전/오후 없이 "3시"라고 하면 상식적으로 판단해 (약속·회의는 보통 오후, "아침 7시"는 오전).
- 시각 없이 날짜만 말하면 09:00으로 잡고, reply에 9시로 잡았다고 알려줘.
- 이미 지난 시각이면 다음에 오는 같은 시각으로 잡아.
- 알림 표현 예: "30분 전" → [30], "하루 전이랑 1시간 전" → [1440, 60], "알림 없이" → [], "정각에" → [0].

reply 작성 규칙:
- 등록/수정/삭제 결과(날짜, 시간, 알림)는 봇이 자동으로 정리해서 덧붙이니까 reply에 다시 쓰지 마. 이때 reply는 빈 문자열이거나 짧은 한마디면 돼.
- 일정 목록이나 특정 날 일정을 물어보면 아래 일정 목록을 보고 reply로 친절하게 답해 (actions는 빈 배열).
- 무슨 말인지 정말 모르겠거나 어떤 일정을 말하는지 애매하면 actions 없이 reply로 되물어 봐.
- 일정과 상관없는 말에는 가볍게 답하고 actions는 빈 배열.
- 반말/존댓말은 사용자 말투에 맞추고, 짧고 다정하게.`;

function describeState(state: BotState, now: number): string {
  const events = state.events
    .slice()
    .sort((a, b) => a.start - b.start)
    .map(
      (e) =>
        `- id=${e.id} | ${toKstIso(e.start)} | ${e.title} | 알림: ${
          e.reminders.length ? e.reminders.map(describeReminder).join(", ") : "없음"
        }`,
    );
  return [
    `현재 시각(한국): ${describeNow(now)} (${toKstIso(now)})`,
    `기본 알림: ${
      state.defaultReminders.length
        ? state.defaultReminders.map(describeReminder).join(", ")
        : "없음"
    }`,
    "등록된 일정:",
    events.length ? events.join("\n") : "(없음)",
  ].join("\n");
}

export async function interpret(
  apiKey: string,
  model: string,
  state: BotState,
  userText: string,
  now: number,
): Promise<AssistantResult> {
  const client = new Anthropic({ apiKey });

  // 최근 대화(사용자/봇이 번갈아 저장됨) + 이번 메시지. 현재 시각과 일정 목록은 system에 넣어요.
  const history = state.history[0]?.role === "assistant" ? state.history.slice(1) : state.history;
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.map((t) => ({ role: t.role, content: t.text })),
    { role: "user", content: userText },
  ];

  const response = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: `${SYSTEM_PROMPT}\n\n${describeState(state, now)}`,
    output_config: {
      effort: "low",
      format: { type: "json_schema", schema: OUTPUT_SCHEMA },
    },
    messages,
  });

  if (response.stop_reason === "refusal") {
    return { reply: "죄송해요, 그 요청은 처리할 수 없어요. 다르게 말씀해 주시겠어요?", actions: [] };
  }
  if (response.stop_reason === "max_tokens") {
    return { reply: "생각이 너무 길어졌어요 😅 조금 짧게 다시 말씀해 주세요.", actions: [] };
  }

  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const parsed = JSON.parse(text) as AssistantResult;
  return { reply: parsed.reply ?? "", actions: Array.isArray(parsed.actions) ? parsed.actions : [] };
}
