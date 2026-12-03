import { after } from "node:test";

// 실제 제공사를 부르지 않고 LLM 호출 경로(재시도, 형식 오류, 키 오류, 중단)를 시험한다.
// AI SDK는 요청할 때마다 globalThis.fetch를 읽으므로, fetch를 가짜로 바꿔 Anthropic Messages API 응답을 흉내 낸다.
// src 코드는 바꾸지 않는다.

/** 테스트에서 쓰는 모델. Anthropic 모델이라 구조·선택은 구조화 출력(JSON 글), 구성안은 JSON 글로 받는다 */
export const FAKE_MODEL = "claude-haiku-5-5";

/** 가짜 응답 하나 */
export type FakeReply =
  /** JSON 값을 글로 답함 */
  | { json: unknown }
  /** 글 그대로 답함 (JSON이 아닌 답 등) */
  | { text: string; stopReason?: "end_turn" | "max_tokens" }
  /** HTTP 오류 */
  | { status: number };

// 한 파일에서 여러 번 설치해도 테스트가 끝나면 진짜 fetch와 원래 키로 돌아가도록 처음 값을 잡아 둔다
const REAL_FETCH = globalThis.fetch;
const REAL_ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;

export interface FakeLlm {
  /** 받은 요청 본문들 (순서대로) */
  calls: { model: string; messages: { role: string; content: unknown }[]; [key: string]: unknown }[];
  /** 남은 응답 수 */
  remaining: () => number;
}

/**
 * 가짜 LLM을 설치한다. 요청마다 replies를 앞에서부터 하나씩 답한다. 응답이 모자라면 테스트가 실패한다.
 * Anthropic 키는 가짜 값으로 둔다 (키가 있어야 모델을 고를 수 있음)
 */
export function installFakeLlm(replies: FakeReply[]): FakeLlm {
  const queue = [...replies];
  const calls: FakeLlm["calls"] = [];
  process.env.ANTHROPIC_API_KEY = "test-key";
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    init?.signal?.throwIfAborted();
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    const reply = queue.shift();
    if (!reply) throw new Error(`가짜 LLM 응답이 모자람 (${calls.length}번째 요청)`);
    if ("status" in reply) {
      return new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key (서버 원문)" } }), {
        status: reply.status,
        headers: { "content-type": "application/json" },
      });
    }
    const text = "json" in reply ? JSON.stringify(reply.json) : reply.text;
    const stopReason = "json" in reply ? "end_turn" : (reply.stopReason ?? "end_turn");
    return new Response(
      JSON.stringify({
        id: `msg_${calls.length}`,
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text }],
        stop_reason: stopReason,
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 50 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  after(() => {
    globalThis.fetch = REAL_FETCH;
    if (REAL_ANTHROPIC_KEY === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = REAL_ANTHROPIC_KEY;
  });
  return { calls, remaining: () => queue.length };
}

/** 요청의 마지막 사용자 메시지 글 (재시도 피드백 확인용) */
export function lastUserText(call: FakeLlm["calls"][number]): string {
  const last = [...call.messages].reverse().find((m) => m.role === "user");
  const content = last?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c: { text?: string }) => c.text ?? "").join("");
  return "";
}
