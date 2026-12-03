import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { runPipeline } from "@/lib/pipeline";
import { SelectionError } from "@/lib/selection/select-data";
import { PlanError } from "@/lib/plan/generate-plan";

import { E2E_MODEL, E2E_TIMEOUT_MS, e2eOptions, saveE2eOutput } from "../helpers/e2e";
import { fixtureFile, MINI_SOURCES, MINI_TOPIC } from "../helpers/fixtures";
import { cachedValues, embeddedNumbers, openPptx, slideText } from "../helpers/pptx";

// 실제 LLM으로 가벼운 1인 가구 데이터(예시 1 원본에서 10줄)를 끝까지 돌린다 (설계서 11.1).
// 문장과 구성은 실행마다 달라지므로 장수, 차트 수, 차트 값, 답만 본다

const sortNumbers = (values: number[]) => [...values].sort((a, b) => a - b);

function run(topic: string) {
  return runPipeline({
    topic,
    audience: null,
    files: [fixtureFile("data/households-mini.csv")],
    sources: { ...MINI_SOURCES },
    modelId: E2E_MODEL!,
    generatedAt: "2026-12-03",
  });
}

describe(`실제 LLM: 1인 가구 mini (${E2E_MODEL ?? "모델 없음"})`, e2eOptions, () => {
  test("6장, 차트 2개, 차트 값이 원본과 같고 서울 39.9%가 답에 들어 있다", { timeout: E2E_TIMEOUT_MS }, async () => {
    const result = await run(MINI_TOPIC);
    saveE2eOutput("households-mini", result.pptx);
    const { slideCount, charts, read } = await openPptx(result.pptx);
    assert.equal(slideCount, 6);
    assert.equal(charts.length, 2);

    // 원본 CSV의 값: 전국 2022~2024년 34.5·35.5·36.1%, 2024년 서울·부산·대구 39.9·37.2·35.5%
    const expected = [
      [34.5, 35.5, 36.1],
      [35.5, 37.2, 39.9],
    ];
    const drawn = charts.map((c) => sortNumbers(cachedValues(c.xml)));
    const embedded = charts.map((c) => sortNumbers(embeddedNumbers(c)));
    for (const values of expected) {
      assert.ok(drawn.some((d) => JSON.stringify(d) === JSON.stringify(values)), `차트 값 ${values.join(", ")}: ${JSON.stringify(drawn)}`);
      assert.ok(embedded.some((d) => JSON.stringify(d) === JSON.stringify(values)), `내장 엑셀 값 ${values.join(", ")}: ${JSON.stringify(embedded)}`);
    }

    const texts: string[] = [];
    for (let i = 1; i <= slideCount; i += 1) texts.push(slideText(await read(`ppt/slides/slide${i}.xml`)));
    assert.ok(texts.some((t) => t.includes("서울") && t.includes("39.9%")), "서울 39.9%가 슬라이드 글에 있어야 함");
    console.log(`[e2e] 1인 가구 mini: ${E2E_MODEL}, 경고 ${result.warnings.length}개`);
  });

  test("데이터에 없는 시점(2010년)을 물으면 PPTX를 만들지 않고 멈춘다 (설계서 10장)", { timeout: E2E_TIMEOUT_MS }, async () => {
    const topic = "2010년 한국의 1인 가구 비중은 얼마였고 2024년과 비교하면 얼마나 늘었나요? 표지 포함 5장의 한국어 PPT로 답해 주세요.";
    await assert.rejects(run(topic), (e: unknown) => {
      assert.ok(e instanceof SelectionError || e instanceof PlanError, `멈춘 단계: ${e instanceof Error ? e.name : String(e)}`);
      console.log(`[e2e] 데이터 부족: ${e.name}, 문제 ${e.issues.length}개`);
      return true;
    });
  });
});
