import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { GET } from "@/app/api/download/[id]/route";
import type { GenerateEvent } from "@/app/api/generate/events";
import { POST } from "@/app/api/generate/route";
import { MODELS } from "@/lib/llm/models";
import type { FileInput } from "@/lib/read/read-files";
import { removeResult } from "@/lib/result-store";

import { FAKE_MODEL, type FakeReply, installFakeLlm } from "./helpers/fake-llm";
import { fixtureFile, fixtureJson, MINI_SOURCES, MINI_TOPIC, textFile } from "./helpers/fixtures";
import { dataSheet, layout, structure } from "./helpers/structure";

// 생성 API (설계서 8장, 10장): 입력이 틀리면 400, 맞으면 SSE로 진행 상황과 결과·오류를 보낸다.
// 다운로드 API: 저장한 PPTX를 내려 주고, 없으면 404. 가짜 LLM으로 시험한다

const miniStructure = fixtureJson("llm/households-mini-structure.json");
const miniSelection = fixtureJson("llm/households-mini-selection.json");
const miniDraft = fixtureJson<{ slides: { chart?: { commentary?: { body: unknown } } }[] }>("llm/households-mini-draft.json");

interface RequestOptions {
  topic?: string;
  audience?: string;
  modelId?: string;
  files?: FileInput[];
  sources?: string[];
  meta?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function makeRequest(options: RequestOptions = {}): Request {
  const files = options.files ?? [fixtureFile("data/households-mini.csv")];
  const sources = options.sources ?? files.map((f) => MINI_SOURCES[f.name as keyof typeof MINI_SOURCES] ?? "출처");
  const form = new FormData();
  form.set(
    "meta",
    options.meta ??
      JSON.stringify({ topic: options.topic ?? MINI_TOPIC, audience: options.audience ?? "", modelId: options.modelId ?? FAKE_MODEL, sources }),
  );
  for (const file of files) form.append("files", new File([new Uint8Array(file.data)], file.name));
  return new Request("http://localhost/api/generate", { method: "POST", body: form, headers: options.headers, signal: options.signal });
}

async function errorsOf(response: Response): Promise<string[]> {
  assert.equal(response.status, 400);
  return ((await response.json()) as { errors: string[] }).errors;
}

/** SSE 응답을 끝까지 읽어 이벤트 목록으로 바꾼다. ':' 줄(연결 유지 신호)은 건너뛴다 */
async function eventsOf(response: Response): Promise<GenerateEvent[]> {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
  const text = await response.text();
  return text
    .split("\n\n")
    .filter((block) => block.trim() && !block.startsWith(":"))
    .map((block) => {
      const type = /^event: (.+)$/m.exec(block)?.[1];
      const data = JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? "null") as GenerateEvent;
      assert.equal(data.type, type, "event 이름과 data.type이 같아야 함");
      return data;
    });
}

async function generate(replies: FakeReply[], options: RequestOptions = {}) {
  const llm = installFakeLlm(replies);
  const events = await eventsOf(await POST(makeRequest(options)));
  return { llm, events, last: events.at(-1)! };
}

function download(id: string) {
  return GET(new Request(`http://localhost/api/download/${id}`), { params: Promise.resolve({ id }) });
}

describe("POST /api/generate: 입력 검사 (스트림을 열지 않고 400)", () => {
  test("요청 크기가 제한을 넘으면 본문을 읽기 전에 막는다", async () => {
    installFakeLlm([]);
    const errors = await errorsOf(await POST(makeRequest({ headers: { "content-length": String(30 * 1024 * 1024) } })));
    assert.match(errors.join(), /파일 합계가 너무 큽니다/);
  });

  test("multipart가 아니거나 meta가 형식에 맞지 않으면 막는다", async () => {
    installFakeLlm([]);
    const notForm = new Request("http://localhost/api/generate", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    assert.deepEqual(await errorsOf(await POST(notForm)), ["요청 형식이 올바르지 않습니다."]);
    assert.deepEqual(await errorsOf(await POST(makeRequest({ meta: "{깨진 JSON" }))), ["요청 형식이 올바르지 않습니다."]);
    assert.deepEqual(await errorsOf(await POST(makeRequest({ meta: JSON.stringify({ topic: "주제" }) }))), ["요청 형식이 올바르지 않습니다."]);
  });

  test("파일과 출처의 개수가 다르면 막는다", async () => {
    installFakeLlm([]);
    assert.deepEqual(await errorsOf(await POST(makeRequest({ sources: ["a", "b"] }))), ["파일과 출처의 개수가 맞지 않습니다."]);
  });

  test("주제·출처가 비었거나 형식이 틀린 파일은 문제를 모두 모아 알린다", async () => {
    installFakeLlm([]);
    const errors = await errorsOf(await POST(makeRequest({ topic: "  ", files: [textFile("a.pdf", "x")], sources: [""] })));
    assert.ok(errors.includes("주제를 입력해 주세요."));
    assert.ok(errors.some((e) => /a\.pdf/.test(e) && /형식/.test(e)), errors.join(" / "));
    assert.ok(errors.some((e) => /출처/.test(e)), errors.join(" / "));
  });

  test("키가 없는 회사의 모델은 고를 수 없다 (설계서 9장)", async () => {
    installFakeLlm([]);
    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const openai = MODELS.find((m) => m.provider === "openai")!.id;
      assert.deepEqual(await errorsOf(await POST(makeRequest({ modelId: openai }))), ["고를 수 없는 모델입니다. API 키가 등록된 모델을 골라 주세요."]);
      assert.match((await errorsOf(await POST(makeRequest({ modelId: "gpt-0" })))).join(), /고를 수 없는 모델/);
    } finally {
      if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
    }
  });
});

describe("POST /api/generate: SSE 진행과 결과", () => {
  test("진행 상황, 구조 미리보기, 선택 결과를 보내고 완료되면 내려받을 주소를 준다", async () => {
    const { events, last } = await generate([{ json: miniStructure }, { json: miniSelection }, { json: miniDraft }]);
    const types = events.map((e) => e.type);
    assert.ok(types.indexOf("structure") < types.indexOf("selection"));
    assert.deepEqual(
      events.filter((e) => e.type === "progress").map((e) => `${e.stage}:${e.status}`),
      ["read", "structure", "selection", "facts", "plan", "render"].flatMap((s) => [`${s}:start`, `${s}:done`]),
    );
    assert.deepEqual(
      events.filter((e) => e.type === "attempt").map((e) => [e.stage, e.attempt, e.issueCount]),
      [["structure", 1, 0], ["selection", 1, 0], ["plan", 1, 0]],
    );

    const structureEvent = events.find((e) => e.type === "structure");
    assert.ok(structureEvent?.type === "structure");
    assert.equal(structureEvent.tables[0].rowCount, 8);
    // 미리보기 값은 앞 몇 줄만 보낸다
    assert.ok(structureEvent.tables[0].sample.length <= 4);

    const selectionEvent = events.find((e) => e.type === "selection");
    assert.ok(selectionEvent?.type === "selection");
    assert.deepEqual(selectionEvent.bundles.map((b) => [b.id, b.rowCount, b.coverage]), [["b1", 1, null], ["b2", 3, "subset"]]);
    assert.equal(selectionEvent.checklist.slideCount, 6);

    assert.ok(last.type === "done");
    assert.equal(last.slideCount, 6);
    assert.equal(last.chartCount, 2);
    assert.deepEqual(last.warnings, []);
    assert.ok(new Date(last.expiresAt).getTime() > Date.now());

    // 다운로드 API로 받은 파일이 PPTX다
    const id = last.downloadUrl.split("/").pop()!;
    const file = await download(id);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    assert.match(file.headers.get("content-disposition") ?? "", /attachment; filename="output\.pptx"/);
    const bytes = new Uint8Array(await file.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 2)], [0x50, 0x4b], "zip(PK)로 시작해야 함");
    await removeResult(id);
  });

  test("재시도가 있으면 시도마다 문제 수를 보낸다 (문제 내용은 보내지 않음)", async () => {
    const bad = structuredClone(miniDraft);
    bad.slides[3].chart!.commentary!.body = [{ text: "전국 비중은 36.1%입니다.", facts: ["b1.f3"] }];
    const { events, last } = await generate([{ json: miniStructure }, { json: miniSelection }, { json: bad }, { json: miniDraft }]);
    const planAttempts = events.filter((e) => e.type === "attempt" && e.stage === "plan");
    assert.deepEqual(planAttempts.map((e) => e.type === "attempt" && [e.attempt, e.issueCount > 0]), [[1, true], [2, false]]);
    assert.ok(last.type === "done");
    // 테스트를 돌릴 때마다 결과 파일이 쌓이지 않게 지운다
    await removeResult(last.downloadUrl.split("/").pop()!);
  });
});

describe("POST /api/generate: 오류 종류 (설계서 10장)", () => {
  test("읽을 수 없는 파일은 input 오류로 알린다", async () => {
    const { last, llm } = await generate([], { files: [textFile("a.xlsx", "a,b\n1,2")] });
    assert.ok(last.type === "error");
    assert.equal(last.kind, "input");
    assert.equal(last.stage, "read");
    assert.match(last.message, /XLSX 파일이 아니거나 손상/);
    assert.equal(llm.calls.length, 0);
  });

  test("파일 쪽 문제로 구조를 정리할 수 없으면 structure 오류와 문제 목록을 보낸다", async () => {
    const { last } = await generate([{ json: structure(dataSheet("a.csv", layout())) }], { files: [textFile("a.csv", "지역,2023,2024\n전국,▲3,5\n")] });
    assert.ok(last.type === "error");
    assert.equal(last.kind, "structure");
    assert.equal(last.stage, "structure");
    assert.match(last.issues.join(), /숫자 앞에 글자가 붙은 값 칸/);
  });

  test("주제에 답할 데이터가 없으면 selection 오류로 부족한 것을 알리고 PPTX를 만들지 않는다", async () => {
    const unavailable = { ...(miniSelection as object), bundles: [], unavailable: { reason: "2010년 값이 없습니다.", missing: ["2010년 1인 가구 비중"] } };
    const { events, last } = await generate([{ json: miniStructure }, { json: unavailable }]);
    assert.ok(last.type === "error");
    assert.equal(last.kind, "selection");
    assert.deepEqual(last.issues, ["2010년 값이 없습니다.", "부족한 것: 2010년 1인 가구 비중"]);
    assert.ok(!events.some((e) => e.type === "done" || (e.type === "progress" && e.stage === "render")));
  });

  test("구성안이 세 번 모두 검증에 걸리면 plan 오류로 알리고 PPTX를 만들지 않는다", async () => {
    const bad = structuredClone(miniDraft);
    bad.slides[3].chart!.commentary!.body = [{ text: "전국 비중은 36.1%입니다.", facts: ["b1.f3"] }];
    const { events, last } = await generate([{ json: miniStructure }, { json: miniSelection }, { json: bad }, { json: bad }, { json: bad }]);
    assert.ok(last.type === "error");
    assert.equal(last.kind, "plan");
    assert.equal(last.stage, "plan");
    assert.match(last.issues.join(), /fact가 아닌 수치/);
    assert.ok(!events.some((e) => e.type === "done" || (e.type === "progress" && e.stage === "render")));
  });

  test("키 오류는 model 오류로 알리고, 제공사 응답 원문 대신 상태 코드만 보낸다", async () => {
    const { last } = await generate([{ status: 401 }]);
    assert.ok(last.type === "error");
    assert.equal(last.kind, "model");
    assert.equal(last.stage, "structure");
    assert.equal(last.message, "모델 호출에 실패했습니다. API 키·연결을 확인하거나 다른 모델로 바꿔 보세요.");
    assert.deepEqual(last.issues, ["HTTP 상태 코드 401"]);
    assert.ok(!JSON.stringify(last).includes("서버 원문"));
  });

  test("제공사 서버 오류가 재시도 끝에도 이어지면 마지막 상태 코드를 알린다", async () => {
    const { last, llm } = await generate([{ status: 500 }, { status: 500 }, { status: 500 }]);
    assert.ok(last.type === "error");
    assert.equal(last.kind, "model");
    assert.deepEqual(last.issues, ["HTTP 상태 코드 500"]);
    assert.equal(llm.calls.length, 3);
  });

  test("요청이 이미 끊겼으면 LLM을 부르지 않고 오류 이벤트 없이 닫는다 (알릴 곳이 없음)", async () => {
    const controller = new AbortController();
    controller.abort();
    const { events, llm } = await generate([], { signal: controller.signal });
    // 스트림은 열렸고 읽기까지 한 뒤 구조 파악 전에 멈춘다
    assert.deepEqual(
      events.map((e) => e.type === "progress" && `${e.stage}:${e.status}`),
      ["read:start", "read:done"],
    );
    assert.ok(!events.some((e) => e.type === "error" || e.type === "done"));
    assert.equal(llm.calls.length, 0);
  });
});

describe("GET /api/download/[id]", () => {
  test("없는 id, 모양이 틀린 id는 404로 보관 시간을 안내한다", async () => {
    for (const id of ["00000000-0000-4000-8000-000000000000", "..%2F..%2Fetc", "abc"]) {
      const response = await download(id);
      assert.equal(response.status, 404);
      assert.match(((await response.json()) as { message: string }).message, /보관 시간\(1시간\)이 지났을 수 있습니다/);
    }
  });
});
