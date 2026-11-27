// 텔레그램 일정 비서 봇 — Cloudflare Workers에서 돌아가요.
//  - POST /telegram : 텔레그램이 새 메시지를 보내주는 곳 (웹훅)
//  - GET  /setup    : 한 번만 열면 텔레그램에 이 봇 주소를 등록해 줘요
//  - 1분마다(cron)  : 보낼 알림이 있는지 확인해요
import Anthropic from "@anthropic-ai/sdk";
import { interpret } from "./assistant.ts";
import { applyActions, collectDueReminders, describeReminders, listEvents } from "./schedule.ts";
import { loadState, saveState, type BotState } from "./store.ts";

interface Env {
  STORE: KVNamespace;
  MODEL: string;
  TELEGRAM_TOKEN: string;
  ANTHROPIC_API_KEY: string;
}

interface TelegramUpdate {
  message?: { chat: { id: number }; text?: string };
}

async function telegram(env: Env, method: string, body: unknown): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

const send = (env: Env, chatId: number, text: string) =>
  telegram(env, "sendMessage", { chat_id: chatId, text });

/** 웹훅이 진짜 텔레그램에서 온 건지 확인하는 비밀값. 봇 토큰에서 만들어서 따로 설정할 필요가 없어요. */
async function webhookSecret(env: Env): Promise<string> {
  const data = new TextEncoder().encode(`webhook:${env.TELEGRAM_TOKEN}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function helpText(state: BotState): string {
  return [
    "안녕하세요! 일정 비서예요 🗓️",
    "편하게 말로 하시면 알아서 적어둘게요.",
    "",
    "예시)",
    "• 내일 3시 치과",
    "• 금욜 저녁 7시 민지랑 저녁, 하루 전이랑 30분 전에 알려줘",
    "• 치과 4시로 미뤄줘",
    "• 이번 주 일정 뭐 있어?",
    "• 앞으로 기본 알림은 30분 전으로 해줘",
    "",
    `지금 기본 알림: ${describeReminders(state.defaultReminders)}`,
    "/list — 일정 목록 보기",
  ].join("\n");
}

function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError)
    return "⚠️ Claude API 키가 맞지 않아요. Cloudflare에서 ANTHROPIC_API_KEY를 확인해 주세요.";
  if (err instanceof Anthropic.PermissionDeniedError)
    return "⚠️ Claude API를 쓸 권한이 없어요. 결제 정보(크레딧)가 등록돼 있는지 확인해 주세요.";
  if (err instanceof Anthropic.RateLimitError)
    return "⚠️ 지금 요청이 많아요. 잠시 뒤에 다시 말씀해 주세요.";
  if (err instanceof Anthropic.APIError)
    return `⚠️ Claude 쪽 오류가 났어요 (${err.status ?? "연결 실패"}). 잠시 뒤에 다시 해 주세요.`;
  return "⚠️ 처리 중에 문제가 생겼어요. 다시 한 번 말씀해 주세요.";
}

async function handleMessage(env: Env, chatId: number, text: string): Promise<void> {
  const state = await loadState(env.STORE);

  // 처음 말을 건 사람이 주인이 돼요. 다른 사람은 이 봇을 쓸 수 없어요.
  if (state.ownerChatId === null) {
    state.ownerChatId = chatId;
    await saveState(env.STORE, state);
    await send(env, chatId, helpText(state));
    return;
  }
  if (chatId !== state.ownerChatId) {
    await send(env, chatId, "이 봇은 개인용이라 주인만 쓸 수 있어요 🙏");
    return;
  }

  const now = Date.now();
  const command = text.trim().split(/\s+/)[0].split("@")[0].toLowerCase();
  if (command === "/start" || command === "/help") {
    await send(env, chatId, helpText(state));
    return;
  }
  if (command === "/list") {
    await send(env, chatId, listEvents(state, now));
    return;
  }

  await telegram(env, "sendChatAction", { chat_id: chatId, action: "typing" });
  let reply: string;
  try {
    const result = await interpret(env.ANTHROPIC_API_KEY, env.MODEL, state, text, now);
    const lines = applyActions(state, result.actions, now);
    reply = [result.reply.trim(), ...lines].filter(Boolean).join("\n\n") || "알겠어요!";
    state.history.push({ role: "user", text }, { role: "assistant", text: reply });
    await saveState(env.STORE, state);
  } catch (err) {
    console.error(err);
    reply = errorMessage(err);
  }
  await send(env, chatId, reply);
}

async function setup(env: Env, origin: string): Promise<Response> {
  const result = await telegram(env, "setWebhook", {
    url: `${origin}/telegram`,
    secret_token: await webhookSecret(env),
    allowed_updates: ["message"],
  });
  await telegram(env, "setMyCommands", {
    commands: [
      { command: "list", description: "일정 목록 보기" },
      { command: "help", description: "사용법 보기" },
    ],
  });
  const ok = result?.ok === true;
  const body = ok
    ? "✅ 연결 완료! 이제 텔레그램에서 봇에게 아무 말이나 보내 보세요. 처음 말을 건 사람이 봇의 주인이 돼요."
    : `❌ 연결 실패: ${result?.description ?? "알 수 없는 오류"}\nTELEGRAM_TOKEN이 맞는지 확인해 주세요.`;
  return new Response(body, {
    status: ok ? 200 : 500,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/setup") {
      return setup(env, url.origin);
    }

    if (request.method === "POST" && url.pathname === "/telegram") {
      const secret = request.headers.get("x-telegram-bot-api-secret-token");
      if (secret !== (await webhookSecret(env))) return new Response("forbidden", { status: 403 });
      const update = (await request.json()) as TelegramUpdate;
      const msg = update.message;
      if (msg?.text) {
        // 텔레그램에는 바로 "받았다"고 답하고, 실제 처리는 뒤에서 이어서 해요.
        ctx.waitUntil(handleMessage(env, msg.chat.id, msg.text));
      }
      return new Response("ok");
    }

    return new Response("일정 비서 봇이 동작 중이에요. 처음이라면 /setup 주소를 열어 주세요.", {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },

  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const state = await loadState(env.STORE);
    if (state.ownerChatId === null) return;
    const { messages, changed } = collectDueReminders(state, Date.now());
    if (changed) await saveState(env.STORE, state);
    for (const text of messages) await send(env, state.ownerChatId, text);
  },
} satisfies ExportedHandler<Env>;
