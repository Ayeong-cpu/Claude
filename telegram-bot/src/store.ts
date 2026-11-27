// 봇의 모든 데이터를 KV의 "state" 키 하나에 JSON으로 저장해요.
// 한 사람이 쓰는 개인 봇이라 이 정도면 충분하고, 무료 한도 안에서 넉넉하게 돌아가요.

export interface ScheduleEvent {
  id: number;
  title: string;
  /** 시작 시각 (epoch ms) */
  start: number;
  /** 몇 분 전에 알릴지. 예: [60] = 1시간 전, [1440, 30] = 하루 전 + 30분 전 */
  reminders: number[];
  /** 이미 보낸 알림 (reminders 값) */
  sent: number[];
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface BotState {
  ownerChatId: number | null;
  /** 따로 말하지 않으면 쓰는 기본 알림 */
  defaultReminders: number[];
  events: ScheduleEvent[];
  nextId: number;
  /** "그거 4시로 바꿔줘" 같은 말을 이해하려고 최근 대화를 조금 기억해요 */
  history: ChatTurn[];
}

const KEY = "state";
const MAX_HISTORY = 10;

export function emptyState(): BotState {
  return { ownerChatId: null, defaultReminders: [60], events: [], nextId: 1, history: [] };
}

export async function loadState(kv: KVNamespace): Promise<BotState> {
  const raw = await kv.get<BotState>(KEY, "json");
  return raw ? { ...emptyState(), ...raw } : emptyState();
}

export async function saveState(kv: KVNamespace, state: BotState): Promise<void> {
  state.history = state.history.slice(-MAX_HISTORY);
  await kv.put(KEY, JSON.stringify(state));
}
