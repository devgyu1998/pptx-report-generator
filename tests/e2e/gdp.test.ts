import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import Papa from "papaparse";

import { runPipeline } from "@/lib/pipeline";

import { E2E_MODEL, E2E_TIMEOUT_MS, e2eOptions, saveE2eOutput } from "../helpers/e2e";
import { FIXTURES_DIR, fixtureFile, fixtureJson } from "../helpers/fixtures";
import { cachedValues, embeddedNumbers, openPptx, slideText } from "../helpers/pptx";

// 실제 LLM으로 예시 2(한국·미국·일본 명목 GDP)를 끝까지 돌린다 (설계서 11.1).
// 차트 값은 코드와 따로 원본 CSV를 읽어 맞춰 본다

const sortNumbers = (values: number[]) => [...values].sort((a, b) => a - b);

/** 원본 CSV에서 세 나라의 2020~2024년 금액 15개 */
function sourceValues(): number[] {
  const text = readFileSync(path.join(FIXTURES_DIR, "data/gdp.csv"), "utf8").replace(/^\uFEFF/, "");
  const rows = Papa.parse<string[]>(text, { skipEmptyLines: true }).data;
  const header = rows[0];
  const years = ["2020", "2021", "2022", "2023", "2024"].map((y) => header.indexOf(y));
  return ["한국", "미국", "일본"].flatMap((country) => {
    const row = rows.find((r) => r[1] === country);
    assert.ok(row, `원본에 ${country} 줄이 있어야 함`);
    return years.map((col) => Number(row[col].replaceAll(",", "")));
  });
}

describe(`실제 LLM: 명목 GDP (${E2E_MODEL ?? "모델 없음"})`, e2eOptions, () => {
  test("5장, 선 차트 1개, 차트 값 15개가 원본 CSV와 같고 미국 37.5%가 답에 들어 있다", { timeout: E2E_TIMEOUT_MS }, async () => {
    const result = await runPipeline({
      topic: readFileSync(path.join(FIXTURES_DIR, "data/gdp-topic.txt"), "utf8").trim(),
      audience: null,
      files: [fixtureFile("data/gdp.csv")],
      sources: fixtureJson<Record<string, string>>("data/gdp-sources.json"),
      modelId: E2E_MODEL!,
      generatedAt: "2026-12-03",
    });
    saveE2eOutput("gdp", result.pptx);
    const { slideCount, charts, read } = await openPptx(result.pptx);
    assert.equal(slideCount, 5);
    assert.equal(charts.length, 1);
    assert.match(charts[0].xml, /<c:lineChart>/);
    const expected = sortNumbers(sourceValues());
    assert.equal(expected.length, 15);
    assert.deepEqual(sortNumbers(cachedValues(charts[0].xml)), expected);
    assert.deepEqual(sortNumbers(embeddedNumbers(charts[0])), expected);

    // 2020년 대비 2024년 증가율이 가장 높은 나라: 미국 37.5% (원본 값으로 계산한 답)
    const texts: string[] = [];
    for (let i = 1; i <= slideCount; i += 1) texts.push(slideText(await read(`ppt/slides/slide${i}.xml`)));
    assert.ok(texts.some((t) => t.includes("미국") && t.includes("37.5%")), "미국 37.5%가 슬라이드 글에 있어야 함");
    console.log(`[e2e] GDP: ${E2E_MODEL}, 경고 ${result.warnings.length}개`);
  });
});
