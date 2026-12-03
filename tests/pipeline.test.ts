import assert from "node:assert/strict";
import { describe, test } from "node:test";

import JSZip from "jszip";

import { runPipeline } from "@/lib/pipeline";
import { InputError } from "@/lib/read/types";
import { SelectionError } from "@/lib/selection/select-data";

import { FAKE_MODEL, installFakeLlm } from "./helpers/fake-llm";
import { fixtureFile, fixtureJson, MINI_SOURCES, MINI_TOPIC } from "./helpers/fixtures";

// 파이프라인 (설계서 3장 ①~⑦): 가벼운 데이터와 가짜 LLM으로 처음부터 PPTX까지 돌린다

const structure = fixtureJson("llm/households-mini-structure.json");
const selection = fixtureJson("llm/households-mini-selection.json");
const draft = fixtureJson("llm/households-mini-draft.json");

function run(options: Partial<Parameters<typeof runPipeline>[0]> = {}) {
  return runPipeline({
    topic: MINI_TOPIC,
    audience: null,
    files: [fixtureFile("data/households-mini.csv")],
    sources: { ...MINI_SOURCES },
    modelId: FAKE_MODEL,
    generatedAt: "2026-12-03",
    ...options,
  });
}

describe("runPipeline", () => {
  test("읽기부터 렌더링까지 순서대로 진행해 PPTX를 만든다", async () => {
    const llm = installFakeLlm([{ json: structure }, { json: selection }, { json: draft }]);
    const progress: string[] = [];
    let structureTables = 0;
    let selectionBundles = 0;
    const result = await run({
      onProgress: (p) => progress.push(`${p.stage}:${p.status}`),
      onStructure: (tables) => (structureTables = tables.length),
      onSelection: (s) => (selectionBundles = s.bundles.length),
    });
    assert.deepEqual(progress, [
      "read:start",
      "read:done",
      "structure:start",
      "structure:attempt",
      "structure:done",
      "selection:start",
      "selection:attempt",
      "selection:done",
      "facts:start",
      "facts:done",
      "plan:start",
      "plan:attempt",
      "plan:done",
      "render:start",
      "render:done",
    ]);
    assert.equal(structureTables, 1);
    assert.equal(selectionBundles, 2);
    assert.equal(llm.calls.length, 3);
    assert.deepEqual(result.warnings, []);
    const zip = await JSZip.loadAsync(result.pptx);
    assert.equal(Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length, 6);
    assert.equal(Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)).length, 2);
  });

  test("출처가 없는 파일이 있으면 LLM을 부르기 전에 멈춘다 (설계서 10장)", async () => {
    const llm = installFakeLlm([]);
    await assert.rejects(run({ sources: { "households-mini.csv": "  " } }), (e: unknown) => {
      assert.ok(e instanceof InputError);
      assert.match(e.message, /출처가 입력되지 않은 파일이 있습니다: households-mini.csv/);
      return true;
    });
    assert.equal(llm.calls.length, 0);
  });

  test("읽을 수 없는 파일은 LLM을 부르기 전에 멈춘다", async () => {
    const llm = installFakeLlm([]);
    const files = [{ name: "a.xlsx", data: new TextEncoder().encode("a,b\n1,2") }];
    await assert.rejects(run({ files, sources: { "a.xlsx": "출처" } }), (e: unknown) => e instanceof InputError && /XLSX 파일이 아니거나 손상/.test(e.message));
    assert.equal(llm.calls.length, 0);
  });

  test("데이터 선택에서 멈추면 구성안과 PPTX를 만들지 않는다", async () => {
    const unavailable = { ...(selection as object), bundles: [], unavailable: { reason: "2010년 값이 없습니다.", missing: ["2010년"] } };
    const llm = installFakeLlm([{ json: structure }, { json: unavailable }]);
    const progress: string[] = [];
    await assert.rejects(run({ onProgress: (p) => progress.push(`${p.stage}:${p.status}`) }), SelectionError);
    assert.equal(llm.calls.length, 2);
    assert.ok(!progress.some((p) => p.startsWith("plan") || p.startsWith("render")));
  });

  test("중단 신호가 오면 다음 단계로 가지 않고 그 이유로 멈춘다", async () => {
    const llm = installFakeLlm([{ json: structure }, { json: selection }, { json: draft }]);
    const controller = new AbortController();
    const reason = new Error("사용자 중단");
    await assert.rejects(
      run({ abortSignal: controller.signal, onStructure: () => controller.abort(reason) }),
      (e: unknown) => e === reason,
    );
    assert.equal(llm.calls.length, 1);
  });
});
