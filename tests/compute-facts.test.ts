import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { computeFacts } from "@/lib/facts/compute-facts";
import { displayDiff, displayRank, displayRate, displayValue, formatNumber, rawDecimals, roundTo, unitKind } from "@/lib/facts/format";
import type { Fact } from "@/lib/facts/schema";
import type { Bundle, ExtraCalculation, Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

import { miniHouseholdTables, rowId, tablesFrom, textFile } from "./helpers/fixtures";
import { additive, dataSheet, layout, structure } from "./helpers/structure";

// 설계서 5.1·4.3·11.1(집계): fact는 묶음 모양으로 코드가 계산한다. 비율은 더하거나 평균 내지 않고, 전체값은 합계 줄에서 읽는다

function select(bundle: Partial<Bundle>, extraCalculations: ExtraCalculation[] = []): Selection {
  return {
    checklist: { periods: [], items: [], scopes: [], counts: [], charts: [], questions: [], insightCount: null, slideCount: null },
    bundles: [{ id: "b1", purpose: "", table: "t1", rows: ["r1"], items: ["값"], periods: [], coverage: null, totalRow: null, totalMissingReason: null, reason: "", ...bundle }],
    extraCalculations,
    unavailable: null,
  };
}

/** 지역 × 연도 값 표 (항목 "값") */
function table(csv: string, unit = "명"): TidyTable[] {
  const header = csv.split("\n")[0].split(",");
  return tablesFrom(
    [textFile("t.csv", csv)],
    structure(dataSheet("t.csv", layout({ valueEndCol: header.length - 1, item: { where: "none", row: null, onlyItem: "값" }, items: [additive("값", unit)] }))),
  );
}

const byKind = (facts: Fact[], kind: Fact["kind"]) => facts.filter((f) => f.kind === kind);
const one = (facts: Fact[], kind: Fact["kind"], label?: RegExp) => {
  const found = byKind(facts, kind).filter((f) => !label || label.test(f.label));
  assert.equal(found.length, 1, `${kind} ${label ?? ""} fact가 하나여야 함 (${found.length}개)`);
  return found[0];
};

describe("추이 (한 줄 × 여러 시점)", () => {
  const mini = miniHouseholdTables();
  const national = rowId(mini[0], "전국", "소계", "소계");
  const { facts } = computeFacts(select({ rows: [national], items: ["1인가구비율"], periods: ["2024", "2022", "2023"] }), mini);

  test("관측값은 원본 자릿수와 단위로 표기한다", () => {
    const v = one(facts, "value", /2024/);
    assert.equal(v.value, 36.1);
    assert.deepEqual(v.display, { slide: "36.1%", notes: "36.1%", signed: "36.1%" });
    assert.deepEqual(v.refs, [{ row: national, path: ["전국", "소계", "소계"], item: "1인가구비율", period: "2024" }]);
  });

  test("전체 기간 변화량은 %p로, 노트는 %포인트로, 방향은 따로 둔다", () => {
    const change = one(facts, "change", /2022→2024 \(전체 기간\)/);
    assert.equal(change.value, 1.6);
    assert.equal(change.direction, "up");
    assert.deepEqual(change.display, { slide: "1.6%p", notes: "1.6%포인트", signed: "+1.6%p" });
    const rate = one(facts, "changeRate", /2022→2024 \(전체 기간\)/);
    assert.equal(rate.display?.slide, "4.6%");
  });

  test("시점은 모델이 적은 순서가 아니라 표의 순서로 계산한다", () => {
    assert.deepEqual(one(facts, "trend").refs.map((r) => r.period), ["2022", "2023", "2024"]);
  });

  test("추세는 모든 연속 구간을 본다", () => {
    const trend = one(facts, "trend");
    assert.deepEqual(trend.segments, { up: 2, down: 0, flat: 0 });
    assert.equal(trend.display?.slide, "2구간 모두 상승");
    const rise = one(facts, "maxRise");
    assert.equal(rise.value, 1);
    assert.deepEqual(rise.spans, [{ from: "2022", to: "2023" }]);
    assert.equal(byKind(facts, "maxFall").length, 0);
  });

  test("중간에 한 번 내린 추이는 '모두 상승'이 아니다", () => {
    const t = table("지역,2021,2022,2023,2024\n가,10,12,11,15");
    const result = computeFacts(select({ periods: ["2021", "2022", "2023", "2024"] }), t).facts;
    const trend = one(result, "trend");
    assert.deepEqual(trend.segments, { up: 2, down: 1, flat: 0 });
    assert.equal(trend.display?.slide, "3구간 중 상승 2 · 하락 1 · 보합 0");
    assert.equal(one(result, "maxFall").value, -1);
    assert.equal(one(result, "maxFall").direction, "down");
  });

  test("시점이 둘이면 구간 fact를 따로 만들지 않고 추세는 만든다", () => {
    const result = computeFacts(select({ periods: ["2021", "2022"] }), table("지역,2021,2022\n가,10,12")).facts;
    assert.equal(byKind(result, "change").length, 1);
    assert.equal(one(result, "trend").display?.slide, "1구간 모두 상승");
  });

  test("증감률: 시작값이 0이나 음수면 계산하지 않고, 부호가 바뀐 변화는 표시한다", () => {
    const t = table("지역,2023,2024\n영,0,5\n음,-2,3", "억원");
    const zero = computeFacts(select({ rows: ["r1"], periods: ["2023", "2024"] }), t).facts;
    assert.equal(one(zero, "changeRate").value, null);
    assert.match(one(zero, "changeRate").note!, /시작값이 0/);
    const negative = computeFacts(select({ rows: ["r2"], periods: ["2023", "2024"] }), t).facts;
    assert.equal(one(negative, "changeRate").value, null);
    assert.equal(one(negative, "change").signChange, "toPositive");
    assert.equal(one(negative, "change").display?.slide, "5억원");
  });
});

describe("비교 (여러 줄 × 한 시점)", () => {
  const t = table("지역,2024\n전국,100\n가,40\n나,40\n다,20");

  test("순위는 공동 순위를 매기고 다음 순위는 건너뛴다", () => {
    const { facts } = computeFacts(select({ rows: ["r2", "r3", "r4"], periods: ["2024"], coverage: "all", totalRow: "r1" }), t);
    const ranks = byKind(facts, "rank").map((f) => f.display?.slide);
    assert.deepEqual(ranks, ["공동 1위", "공동 1위", "3위"]);
    assert.equal(one(facts, "top").note, "공동 2곳");
    assert.equal(one(facts, "topGap").value, 20);
    assert.equal(one(facts, "range").display?.signed, "20명");
  });

  test("전체값은 합계 줄에서 읽는다 (설계서 11.1 집계)", () => {
    const { facts } = computeFacts(select({ rows: ["r2", "r3", "r4"], periods: ["2024"], coverage: "all", totalRow: "r1" }), t);
    const baseline = one(facts, "baseline");
    assert.equal(baseline.value, 100);
    assert.equal(baseline.baselineSource, "totalRow");
    assert.deepEqual(baseline.refs.map((r) => r.row), ["r1"]);
    assert.deepEqual(byKind(facts, "baselineDiff").map((f) => f.display?.signed), ["-60명", "-60명", "-80명"]);
    assert.equal(one(facts, "belowBaseline").value, 3);
  });

  test("일부 비교(subset)는 기준값을 만들지 않는다", () => {
    const { facts, notes } = computeFacts(select({ rows: ["r2", "r3"], periods: ["2024"], coverage: "subset" }), t);
    assert.equal(byKind(facts, "baseline").length, 0);
    assert.deepEqual(notes, [{ bundle: "b1", note: "일부 비교라 기준값을 만들지 않음" }]);
  });

  test("합계 줄이 없는 전체 비교에서 더할 수 있는 값은 고른 줄을 더한다", () => {
    const { facts } = computeFacts(select({ rows: ["r2", "r3", "r4"], periods: ["2024"], coverage: "all", totalMissingReason: "없음" }), t);
    const baseline = one(facts, "baseline");
    assert.deepEqual([baseline.value, baseline.baselineSource], [100, "combined"]);
  });

  test("합계 줄이 없는 전체 비교에서 비율은 분자 합 ÷ 분모 합으로 다시 계산하고, 비율을 더하거나 평균 내지 않는다", () => {
    const mini = miniHouseholdTables();
    const [m] = mini;
    const rows = [rowId(m, "서울특별시", "소계", "소계"), rowId(m, "부산광역시", "소계", "소계"), rowId(m, "대구광역시", "소계", "소계")];
    const { facts } = computeFacts(select({ rows, items: ["1인가구비율"], periods: ["2024"], coverage: "all", totalMissingReason: "세 시도만 올림" }), mini);
    const cells = rows.map((id) => m.rows.find((r) => r.id === id)!.values);
    const num = cells.reduce((s, v) => s + v["1인가구"]["2024"].value!, 0);
    const den = cells.reduce((s, v) => s + v["일반가구"]["2024"].value!, 0);
    const mean = cells.reduce((s, v) => s + v["1인가구비율"]["2024"].value!, 0) / 3;
    const baseline = one(facts, "baseline");
    assert.ok(Math.abs(baseline.value! - (num / den) * 100) < 1e-9);
    assert.ok(Math.abs(baseline.value! - mean) > 0.1, "단순 평균과 달라야 함");
    // 근거는 분자·분모 칸이다
    assert.deepEqual([...new Set(baseline.refs.map((r) => r.item))].sort(), ["1인가구", "일반가구"]);
  });

  test("합칠 수 없는 항목(other)은 합계 줄이 없으면 기준값 없이 진행한다", () => {
    const idx = tablesFrom(
      [textFile("i.csv", "품목,2024\n가,101.5\n나,99.0")],
      structure(dataSheet("i.csv", layout({ valueEndCol: 1, item: { where: "none", row: null, onlyItem: "지수" }, items: [{ ...additive("지수", "2020=100"), aggregation: "other" }] }))),
    );
    const { facts, notes } = computeFacts(select({ rows: ["r1", "r2"], items: ["지수"], periods: ["2024"], coverage: "all", totalMissingReason: "없음" }), idx);
    assert.equal(byKind(facts, "baseline").length, 0);
    assert.match(notes[0].note, /합칠 수 없는 항목/);
    // 지수의 차이는 포인트, 값에는 기준 표기를 붙이지 않는다
    assert.equal(one(facts, "range").display?.slide, "2.5포인트");
    assert.equal(one(facts, "top").display?.slide, "101.5");
  });

  test("합계 줄의 그 시점 값이 비면 그 시점만 기준값 없이 진행한다", () => {
    const mini = miniHouseholdTables();
    const [m] = mini;
    const rows = [rowId(m, "전남광주통합특별시", "광주광역시", "소계"), rowId(m, "전남광주통합특별시", "전라남도", "소계")];
    const { facts, notes } = computeFacts(select({ rows, items: ["1인가구비율"], periods: ["2024"], coverage: "all", totalRow: rowId(m, "전남광주통합특별시", "소계", "소계") }), mini);
    assert.equal(byKind(facts, "baseline").length, 0);
    assert.match(notes[0].note, /값이 비어 그 시점은 기준값 없이 진행/);
  });
});

describe("여러 줄 × 여러 시점", () => {
  test("줄별 전체 기간 변화량·증감률 순위를 매기고, 시작값이 0인 줄은 증감률 순위에서 뺀다", () => {
    const t = table("지역,2023,2024\n가,10,15\n나,20,22\n다,0,4");
    const { facts } = computeFacts(select({ rows: ["r1", "r2", "r3"], periods: ["2023", "2024"], coverage: "subset" }), t);
    assert.deepEqual(byKind(facts, "changeRank").map((f) => f.display?.slide), ["1위", "3위", "2위"]);
    const rateRanks = byKind(facts, "changeRateRank");
    assert.deepEqual(rateRanks.map((f) => f.display?.slide ?? null), ["1위", "2위", null]);
    assert.equal(rateRanks[0].rank?.of, 2);
  });
});

describe("추가 계산 (데이터 선택에서 요청한 것만)", () => {
  const t = table("지역,2024\n가,30\n나,10");
  test("합계와 비중", () => {
    const { facts } = computeFacts(
      select({ rows: ["r1", "r2"], periods: ["2024"], coverage: "subset" }, [
        { bundle: "b1", item: "값", kind: "sum", reason: "" },
        { bundle: "b1", item: "값", kind: "share", reason: "" },
      ]),
      t,
    );
    assert.equal(one(facts, "sum").display?.slide, "40명");
    assert.deepEqual(byKind(facts, "share").map((f) => f.display?.slide), ["75.0%", "25.0%"]);
  });

  test("요청하지 않으면 만들지 않는다", () => {
    const { facts } = computeFacts(select({ rows: ["r1", "r2"], periods: ["2024"], coverage: "subset" }), t);
    assert.equal(byKind(facts, "sum").length + byKind(facts, "share").length, 0);
  });
});

describe("잘못된 입력", () => {
  test("확인을 거치지 않은 묶음(없는 표·줄, 빈 칸)은 코드 오류로 멈춘다", () => {
    const t = table("지역,2024\n가,-");
    assert.throws(() => computeFacts(select({ table: "t9", periods: ["2024"] }), t), /표 t9이 없습니다/);
    assert.throws(() => computeFacts(select({ rows: ["r9"], periods: ["2024"] }), t), /줄 r9이 표 t1에 없습니다/);
    assert.throws(() => computeFacts(select({ periods: ["2024"] }), t), /값이 비어 있습니다/);
  });
});

describe("표기 (format.ts)", () => {
  test("단위 종류", () => {
    assert.equal(unitKind("%"), "percent");
    assert.equal(unitKind("% of internal resources"), "percent");
    assert.equal(unitKind("2020=100"), "index");
    assert.equal(unitKind("백만달러"), "plain");
  });

  test("원본 자릿수는 지수 표기까지 반영한다", () => {
    assert.equal(rawDecimals("36.1"), 1);
    assert.equal(rawDecimals("1,744,070"), 0);
    assert.equal(rawDecimals("1e-3"), 3);
    assert.equal(rawDecimals("1.25E+2"), 0);
  });

  test("계산 오차를 지우고 천 단위 쉼표를 붙인다", () => {
    assert.equal(roundTo(28.6 - 27.9, 1), 0.7);
    assert.equal(roundTo(-0.0001, 2), 0);
    assert.equal(formatNumber(-1234567.891, 1), "-1,234,567.9");
    assert.equal(formatNumber(1880776.9, 1), "1,880,776.9");
  });

  test("영문 단위는 띄어 쓰고, 방향 없는 차이에는 부호를 붙이지 않는다", () => {
    assert.equal(displayValue(12.3, 1, "billion cubic meters").slide, "12.3 billion cubic meters");
    assert.equal(displayDiff(-3, 0, "명", false).signed, "3명");
    assert.equal(displayDiff(-3, 0, "명").signed, "-3명");
    assert.equal(displayRate(-12.345).signed, "-12.3%");
    assert.equal(displayRank(6, true).slide, "공동 6위");
  });
});
