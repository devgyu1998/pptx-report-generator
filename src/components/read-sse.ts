import type { GenerateEvent } from "@/app/api/generate/events";

/**
 * POST 응답 본문을 SSE 이벤트로 읽는다. EventSource는 POST를 보낼 수 없어 직접 나눈다 (설계서 8장).
 * 한 번에 여러 이벤트가 오거나 한 이벤트가 나뉘어 올 수 있어 빈 줄이 올 때까지 모아 둔다.
 */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<GenerateEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = parseBlock(block);
      if (event) yield event;
    }
  }
}

function parseBlock(block: string): GenerateEvent | null {
  // ':'로 시작하는 줄은 연결 유지 신호라 SSE 규칙대로 버린다
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  return JSON.parse(data) as GenerateEvent;
}
