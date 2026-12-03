import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { computeFacts } from "@/lib/facts/compute-facts";
import type { Draft } from "@/lib/plan/draft-schema";
import { selectionSchema, type Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";
import { FillError, fillPlan, fixParticle } from "@/lib/validation/fill-plan";

import { sentence, slide } from "./helpers/draft";
import { fixtureJson, householdTables, miniContext, tablesFrom, textFile } from "./helpers/fixtures";
import { additive, dataSheet, layout, structure } from "./helpers/structure";

// 채우기 (설계서 3장 ⑥, 5.1, 6.2, 10장): {fact:id}를 표기 값으로, 묶음 + 항목을 렌더러 데이터 묶음으로 바꾼다. 숫자는 모두 fact와 정리된 표에서 온다

describe("fixParticle: 값의 끝소리에 맞춘 조사", () => {
  test("숫자를 읽은 소리로 조사를 고른다", () => {
    assert.equal(fixParticle("29,380,991.0백만달러", "으로 늘었다"), "로 늘었다");
    assert.equal(fixParticle("36.1%", "으로"), "로");
    assert.equal(fixParticle("1.6%p", "이 올랐다"), "가 올랐다");
    assert.equal(fixParticle("3", "를"), "을");
    assert.equal(fixParticle("17", "로"), "로");
    assert.equal(fixParticle("10", "는"), "은");
    assert.equal(fixParticle("1위", "와"), "와");
    assert.equal(fixParticle("2곳", "가"), "이");
  });

  test("조사가 아니거나 읽는 법을 모르면 그대로 둔다", () => {
    assert.equal(fixParticle("36.1%", "이상"), "이상");
    assert.equal(fixParticle("12.3 billion cubic meters", "으로"), "으로");
    assert.equal(fixParticle("36.1%", "로는"), "로는");
  });
});

describe("mini 초안 채우기", () => {
  test("차트 값은 정리된 표의 값이고, 비교 막대는 큰 순서로 놓는다", () => {
    const ctx = miniContext();
    const draft = structuredClone(ctx.draft);
    ctx.selection.bundles[1].rows = ["r8", "r2", "r7"];
    const { input, warnings } = fillPlan({ ...ctx, draft });
    assert.deepEqual(warnings, []);
    const trend = input.datasets.d4;
    assert.deepEqual(trend.categories, ["2022", "2023", "2024"]);
    assert.deepEqual(trend.series, [{ name: "전국", values: [34.5, 35.5, 36.1] }]);
    assert.equal(trend.unit, "%");
    assert.equal(trend.source, ctx.sources["households-mini.csv"]);
    const compare = input.datasets.d5;
    assert.deepEqual(compare.categories, ["서울특별시", "부산광역시", "대구광역시"]);
    assert.deepEqual(compare.series[0].values, [39.9, 37.2, 35.5]);
    const chart = input.plan.slides[4];
    assert.ok(chart.type === "chart" && chart.chart.highlight === "서울특별시");
  });

  test("슬라이드·노트·부호 표기를 고른다 (설계서 5.1)", () => {
    const ctx = miniContext();
    const draft = structuredClone(ctx.draft);
    slide(draft, 4, "chart").notes = [sentence("전국 비중은 {fact:b1.f4} 올랐습니다.", "b1.f4")];
    const { input, texts } = fillPlan({ ...ctx, draft });
    const summary = input.plan.slides[1];
    assert.ok(summary.type === "summary");
    assert.equal(summary.metrics[1].value, "+1.6%p");
    assert.equal(input.plan.slides[3].notes, "전국 비중은 1.6%포인트 올랐습니다.");
    // fact를 넣은 자리를 기록해 숫자 검사에서 뺀다
    const note = texts.find((t) => t.where === "4번째 슬라이드 발표자 노트 1번째 문장")!;
    assert.deepEqual(note.spans, [{ start: 7, end: 14, fact: "b1.f4" }]);
  });

  test("출처가 없는 파일의 데이터는 채우지 않는다 (설계서 4.1·6.1)", () => {
    const ctx = miniContext();
    assert.throws(() => fillPlan({ ...ctx, sources: {} }), (e: unknown) => e instanceof FillError && /출처가 입력되지 않은 파일 households-mini.csv/.test(e.message));
  });

  test("없는 fact·묶음·줄 이름은 채울 수 없다", () => {
    const ctx = miniContext();
    const draft = structuredClone(ctx.draft);
    slide(draft, 6, "insight").title = sentence("{fact:b9.f1}", "b9.f1");
    draft.rowLabels = draft.rowLabels.filter((l) => l.row !== "r8");
    slide(draft, 4, "chart").chart.bundle = "b9";
    assert.throws(
      () => fillPlan({ ...ctx, draft }),
      (e: unknown) =>
        e instanceof FillError &&
        e.issues.some((i) => /없는 fact "b9.f1"/.test(i)) &&
        e.issues.some((i) => /줄 "r8"의 표시 이름/.test(i)) &&
        e.issues.some((i) => /없는 데이터 묶음 "b9"/.test(i)),
    );
  });
});

/** 표지 + 전체 폭 차트 하나짜리 초안 */
function chartDraft(bundle: string, kind: "column" | "bar", labels: { row: string; label: string }[]): Draft {
  return {
    report: { kind: "통계 브리핑", title: sentence("제목"), subtitle: sentence("부제") },
    sections: [{ id: "s1", title: "비교", description: "설명" }],
    slides: [
      { type: "cover", keyNumbers: [sentence("핵심")], notes: [sentence("노트")] },
      { type: "chart", layout: "full", section: "s1", title: sentence("차트"), highlight: "", subtitle: "부제", notes: [sentence("노트")], chart: { kind, bundle, item: "1인가구비율", bubbleItems: [], highlightRow: "" }, keyMessage: sentence("메시지") },
    ],
    rowLabels: labels.map((l) => ({ bundle, ...l })),
    answers: [],
  };
}

describe("차트 모양 바꾸기 (설계서 10장)", () => {
  const tables: TidyTable[] = householdTables();
  const base: Selection = selectionSchema.parse(fixtureJson("llm/households-selection.json"));
  const provinces = base.bundles.find((b) => b.id === "province_comparison")!;
  const labels = provinces.rows.map((row) => ({ row, label: tables[0].rows.find((r) => r.id === row)!.path.filter((p) => p !== "소계").pop()! }));
  const fill = (selection: Selection) =>
    fillPlan({ draft: chartDraft(provinces.id, "column", labels), selection, tables, facts: computeFacts(selection, tables), sources: { "households.csv": "KOSIS" }, generatedAt: "2026-12-03" });

  test("항목이 10개를 넘는 세로 막대는 가로 막대로 바꾼다", () => {
    const slide2 = fill(structuredClone(base)).input.plan.slides[1];
    assert.ok(slide2.type === "chart");
    assert.equal(slide2.chart.kind, "bar");
  });

  test("주제가 세로 막대를 지정했으면 바꾸지 않는다", () => {
    const selection = structuredClone(base);
    selection.checklist.charts.find((c) => c.bundle === provinces.id)!.kind = "column";
    const slide2 = fill(selection).input.plan.slides[1];
    assert.ok(slide2.type === "chart");
    assert.equal(slide2.chart.kind, "column");
  });

  test("17개 시도 값이 원본 표와 같고 큰 순서다", () => {
    const d = fill(structuredClone(base)).input.datasets.d2;
    assert.equal(d.categories.length, 17);
    assert.equal(d.categories[0], "서울특별시");
    const values = d.series[0].values;
    assert.deepEqual(values, [...values].sort((a, b) => b - a));
    assert.equal(values[0], 39.9);
  });
});

describe("표시 자릿수", () => {
  test("보이는 자리에서 0으로 보이는 값이 있으면 경고하고 출처 칸에 적는다", () => {
    const tables = tablesFrom(
      [textFile("z.csv", "지역,2024\n가,0.00001\n나,5")],
      structure(dataSheet("z.csv", layout({ valueEndCol: 1, item: { where: "none", row: null, onlyItem: "1인가구비율" }, items: [additive("1인가구비율", "톤")] }))),
    );
    const selection: Selection = {
      checklist: { periods: [], items: [], scopes: [], counts: [], charts: [], questions: [], insightCount: null, slideCount: null },
      bundles: [{ id: "b1", purpose: "", table: "t1", rows: ["r1", "r2"], items: ["1인가구비율"], periods: ["2024"], coverage: "subset", totalRow: null, totalMissingReason: null, reason: "" }],
      extraCalculations: [],
      unavailable: null,
    };
    const { input, warnings } = fillPlan({
      draft: chartDraft("b1", "column", [{ row: "r1", label: "가" }, { row: "r2", label: "나" }]),
      selection,
      tables,
      facts: computeFacts(selection, tables),
      sources: { "z.csv": "출처" },
      generatedAt: "2026-12-03",
    });
    assert.match(warnings.join(), /표시 자릿수\(소수 4자리\) 때문에 0으로 보이는 값이 있음/);
    assert.equal(input.datasets.d2.decimals, 4);
    assert.match(input.datasets.d2.source, /표시 자릿수로 인해 일부 값이 0으로 보일 수 있음/);
    // 원본 값은 줄이지 않고 그대로 넣는다
    assert.ok(input.datasets.d2.series[0].values.includes(0.00001));
  });
});
