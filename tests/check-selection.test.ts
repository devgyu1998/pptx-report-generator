import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { checkSelection, normalizeRowIds } from "@/lib/selection/check-selection";
import { type Bundle, type Selection, selectionSchema } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

import { fixtureJson, householdTables, rowId, tablesFrom, textFile } from "./helpers/fixtures";
import { additive, dataSheet, layout, ratio, structure } from "./helpers/structure";

// 설계서 4.4·5.4·11.1(데이터 선택): 같은 단위가 서로 다른 깊이에 있는 표(예시 1 KOSIS 파일)에서
// 17개 시도를 고르는지, 잘못 고르면 합계 확인에서 잡히는지

const tables = householdTables();
const [table] = tables;
// 실제 LLM(gpt-6-luna)이 예시 1 주제로 고른 결과 (6단계 시험에서 저장)
const saved = selectionSchema.parse(fixtureJson("llm/households-selection.json"));

let selection: Selection;
let provinces: Bundle;
beforeEach(() => {
  selection = structuredClone(saved);
  provinces = selection.bundles.find((b) => b.id === "province_comparison")!;
});

const id = (...path: string[]) => rowId(table, ...path);

describe("예시 1: 17개 시도 고르기", () => {
  test("저장된 실제 선택은 확인을 통과하고 합계 검산이 맞는다", () => {
    const { issues, totalChecks } = checkSelection(selection, tables);
    assert.deepEqual(issues, []);
    assert.deepEqual(totalChecks, [
      { bundle: "national_trend", status: "notApplicable", note: null },
      // 비율 항목은 분자(1인가구)와 분모(일반가구)를 각각 합계 줄과 맞춰 본다
      { bundle: "province_comparison", status: "passed", note: "2곳 맞음" },
    ]);
  });

  test("고른 17줄은 시도 단계이고, 합계 줄은 전국이며, 통합 지역 줄과 시군구 줄은 없다", () => {
    assert.equal(provinces.rows.length, 17);
    assert.equal(provinces.totalRow, id("전국", "소계", "소계"));
    const paths = provinces.rows.map((r) => table.rows.find((row) => row.id === r)!.path);
    assert.ok(paths.every((p) => p[2] === "소계"));
    assert.ok(!provinces.rows.includes(id("전남광주통합특별시", "소계", "소계")));
    assert.ok(provinces.rows.includes(id("전남광주통합특별시", "광주광역시", "소계")));
    assert.ok(provinces.rows.includes(id("서울특별시", "소계", "소계")));
  });

  test("시도 하나를 빠뜨리면 합계가 맞지 않고 개수도 맞지 않는다", () => {
    provinces.rows = provinces.rows.filter((r) => r !== id("서울특별시", "소계", "소계"));
    const { issues } = checkSelection(selection, tables);
    assert.match(issues.join("\n"), /고른 줄 16개의 합이 합계 줄 r1 전국 > 소계 > 소계와 2곳 맞지 않습니다/);
    assert.match(issues.join("\n"), /고른 줄이 16개인데 체크리스트 개수\("17개 시도"\)는 17개입니다/);
  });

  test("시도 대신 그 아래 시군구 줄을 고르면 합계에서 잡힌다 (경로 길이가 같아 상하위 확인으로는 못 잡는 경우)", () => {
    provinces.rows = provinces.rows.map((r) => (r === id("서울특별시", "소계", "소계") ? id("서울특별시", "종로구", "소계") : r));
    assert.match(checkSelection(selection, tables).issues.join(), /합이 합계 줄 .* 맞지 않습니다/);
  });

  test("통합 지역 줄과 그 아래 두 시도를 함께 고르면 빈 값으로 잡힌다", () => {
    provinces.rows = [...provinces.rows, id("전남광주통합특별시", "소계", "소계")];
    assert.match(checkSelection(selection, tables).issues.join(), /값이 없는 칸이 1개 있습니다/);
  });

  test("값이 모두 빈 줄을 합계 줄로 고르면 다시 받는다", () => {
    provinces.totalRow = id("전남광주통합특별시", "소계", "소계");
    assert.match(checkSelection(selection, tables).issues.join(), /합계를 맞춰 볼 값이 없습니다/);
  });

  test("합계 줄을 rows에도 넣으면 잡는다", () => {
    provinces.rows = [...provinces.rows, provinces.totalRow!];
    assert.match(checkSelection(selection, tables).issues.join(), /합계 줄 r1를 rows에도 넣었습니다/);
  });

  test("요청한 기간이 표에 없으면(필요한 연도 값이 없는 데이터) 없는 시점으로 잡는다 (설계서 11.1 요청 조건)", () => {
    selection.bundles[0].periods = ["2010", ...selection.bundles[0].periods];
    assert.match(checkSelection(selection, tables).issues.join(), /\[national_trend\] 표 t1에 없는 시점: 2010/);
  });
});

describe("묶음 확인", () => {
  test("없는 표·줄·항목·합계 줄", () => {
    provinces.rows = [...provinces.rows, "r9999"];
    provinces.items = ["없는항목"];
    provinces.totalRow = "r8888";
    const issues = checkSelection(selection, tables).issues.join("\n");
    assert.match(issues, /없는 줄 id: r9999/);
    assert.match(issues, /없는 항목 name: 없는항목/);
    assert.match(issues, /합계 줄 "r8888"는 표 t1에 없습니다/);
    selection.bundles[0].table = "t9";
    assert.match(checkSelection(selection, tables).issues.join(), /표 "t9"는 없습니다/);
  });

  test("같은 줄·시점·항목·묶음 id를 두 번 넣으면 잡는다", () => {
    provinces.rows = [...provinces.rows, provinces.rows[0]];
    selection.bundles[0].periods = [...selection.bundles[0].periods, "2024"];
    selection.bundles[0].id = provinces.id;
    const issues = checkSelection(selection, tables).issues.join("\n");
    assert.match(issues, /묶음 id "province_comparison"가 겹칩니다/);
    assert.match(issues, /같은 줄을 두 번 넣었습니다/);
    assert.match(issues, /같은 시점을 두 번 넣었습니다: 2024/);
  });

  test("묶음이 하나도 없으면 다시 받는다", () => {
    selection.bundles = [];
    assert.match(checkSelection(selection, tables).issues.join(), /데이터 묶음이 없습니다/);
  });

  test("여러 줄인데 coverage가 없다", () => {
    provinces.coverage = null;
    assert.match(checkSelection(selection, tables).issues.join(), /coverage에 주제가 요구한 비교 범위/);
  });

  test("일부 비교(subset)인데 합계 줄을 적었다", () => {
    provinces.coverage = "subset";
    assert.match(checkSelection(selection, tables).issues.join(), /totalRow를 null로 둡니다/);
  });

  test("전체 비교인데 합계 줄도 이유도 없으면 다시 받고, 이유가 있으면 검산 안 함으로 남긴다", () => {
    provinces.totalRow = null;
    assert.match(checkSelection(selection, tables).issues.join(), /totalRow가 비어 있습니다/);
    provinces.totalMissingReason = "표에 합계 줄이 없음";
    const { issues, totalChecks } = checkSelection(selection, tables);
    assert.deepEqual(issues, []);
    assert.deepEqual(totalChecks[1], { bundle: "province_comparison", status: "skipped", note: "합계 줄 없음: 표에 합계 줄이 없음" });
  });

  test("체크리스트의 기간·항목·개수와 다르면 잡는다 (설계서 5.4)", () => {
    selection.bundles[0].periods = selection.bundles[0].periods.slice(1);
    selection.checklist.items[1].items = ["1인가구"];
    selection.checklist.counts[0].count = 18;
    selection.checklist.scopes[0].bundle = "b9";
    const issues = checkSelection(selection, tables).issues.join("\n");
    assert.match(issues, /\[national_trend\] 시점이 체크리스트 기간\("2015~2024년"\)과 다릅니다 \(빠진 시점: 2015\)/);
    assert.match(issues, /체크리스트 항목\("1인 가구 비중"\) 중 묶음에 없는 항목: 1인가구/);
    assert.match(issues, /체크리스트 개수\("17개 시도"\)는 18개입니다/);
    assert.match(issues, /체크리스트가 없는 묶음 id를 가리킵니다: b9/);
  });

  test("기간 밖 시점을 더 넣어도 잡는다", () => {
    selection.bundles[0].periods = [...selection.bundles[0].periods, "2025"];
    assert.match(checkSelection(selection, tables).issues.join(), /기간 밖 시점: 2025/);
  });

  test("추가 계산은 집계 방식에 맞는 것만 받는다 (설계서 5.1·4.3)", () => {
    selection.extraCalculations = [
      { bundle: provinces.id, item: "1인가구비율", kind: "sum", reason: "비율 합계" },
      { bundle: provinces.id, item: "1인가구비율", kind: "combinedRatio", reason: "합친 비율" },
      { bundle: "b9", item: "1인가구비율", kind: "sum", reason: "" },
      { bundle: provinces.id, item: "일반가구", kind: "sum", reason: "" },
    ];
    const issues = checkSelection(selection, tables).issues;
    assert.equal(issues.length, 3);
    assert.match(issues[0], /"1인가구비율"\(ratio\)에는 sum 계산을 할 수 없습니다/);
    assert.match(issues[1], /없는 묶음 id "b9"/);
    assert.match(issues[2], /추가 계산의 항목 "일반가구"이 묶음에 없습니다/);
  });
});

describe("작은 표로 보는 확인", () => {
  const nested: TidyTable[] = tablesFrom(
    [textFile("p.csv", "품목,2024\n총지수,100\n  농림수산품,30\n  공산품,70\n")],
    structure(dataSheet("p.csv", layout({ valueEndCol: 1, item: { where: "none", row: null, onlyItem: "지수" }, items: [additive("지수", "2020=100")] }))),
  );
  const bundle = (over: Partial<Bundle>): Selection => ({
    checklist: { periods: [], items: [], scopes: [], counts: [], charts: [], questions: [], insightCount: null, slideCount: null },
    bundles: [{ id: "b1", purpose: "", table: "t1", rows: ["r1"], items: ["지수"], periods: ["2024"], coverage: null, totalRow: null, totalMissingReason: null, reason: "", ...over }],
    extraCalculations: [],
    unavailable: null,
  });

  test("상위 줄과 그 하위 줄을 함께 고르면 잡는다 (설계서 4.4)", () => {
    const { issues } = checkSelection(bundle({ rows: ["r1", "r2"], coverage: "subset" }), nested);
    assert.match(issues.join(), /상위 줄과 그 하위 줄을 함께 골랐습니다 \(1쌍, 예: r1 총지수 ⊃ r2 총지수 > 농림수산품\)/);
  });

  test("하위 줄만 고르고 상위 줄을 합계 줄로 두면 통과한다", () => {
    const { issues, totalChecks } = checkSelection(bundle({ rows: ["r2", "r3"], coverage: "all", totalRow: "r1" }), nested);
    assert.deepEqual(issues, []);
    assert.equal(totalChecks[0].status, "passed");
  });

  test("한 묶음 안에서 줄마다 단위가 다르면 잡는다", () => {
    const mixed = tablesFrom(
      [textFile("u.csv", "품목,단위,2024\n가,2020=100,1\n나,2025.12=100,2\n")],
      structure(dataSheet("u.csv", layout({ unitColumn: 1, valueStartCol: 2, valueEndCol: 2, item: { where: "none", row: null, onlyItem: "지수" }, items: [additive("지수", null)] }))),
    );
    const { issues } = checkSelection(bundle({ rows: ["r1", "r2"], coverage: "subset" }), mixed);
    assert.match(issues.join(), /항목 "지수"의 단위가 줄마다 다릅니다 \(2020=100: r1; 2025.12=100: r2\)/);
  });

  test("분자·분모 중 일부가 비어 끝까지 맞추지 못하면 skipped로 남긴다", () => {
    const partial = tablesFrom(
      [textFile("r.csv", "지역,1인,일반,비율\n전국,30,100,30.0\n가,10,40,25.0\n나,20,,\n")],
      structure(
        dataSheet(
          "r.csv",
          layout({
            period: { where: "none", row: null, column: null, frequency: "other" },
            item: { where: "header", row: 0, onlyItem: null },
            valueStartCol: 1,
            valueEndCol: 3,
            items: [additive("1인", "가구"), additive("일반", "가구"), ratio("비율", "%", "1인", "일반")],
          }),
        ),
      ),
    );
    // 고른 칸(비율)이 비면 먼저 빈 칸으로 걸리므로, 비율은 있고 분모만 빈 경우를 본다
    partial[0].rows[2].values["비율"] = { "": { value: 50, raw: "50.0", marker: null, source: { file: "r.csv", sheet: "r.csv", row: 3, col: 3 } } };
    const { issues, totalChecks } = checkSelection(bundle({ rows: ["r2", "r3"], items: ["비율"], periods: [""], coverage: "all", totalRow: "r1" }), partial);
    assert.deepEqual(issues, []);
    assert.equal(totalChecks[0].status, "skipped");
    assert.match(totalChecks[0].note!, /합계 일치: 1인 \(시점 없음\)\. 값이 비어 검산 미완료: 일반 \(시점 없음\): r3 나 값 없음/);
  });

  test("더할 수 없는 항목(other)만 있으면 합계를 맞춰 볼 수 없어 skipped다", () => {
    const { totalChecks } = checkSelection(bundle({ rows: ["r2", "r3"], items: ["지수"], coverage: "all", totalRow: "r1" }), [
      { ...nested[0], items: [{ ...nested[0].items[0], aggregation: "other" }] },
    ]);
    assert.equal(totalChecks[0].status, "skipped");
  });
});

describe("normalizeRowIds", () => {
  test("모델이 붙여 온 표 id 접두어(t1.r5)를 뗀다", () => {
    selection.bundles[0].rows = ["t1.r1"];
    provinces.totalRow = "t1.r1";
    normalizeRowIds(selection);
    assert.deepEqual(selection.bundles[0].rows, ["r1"]);
    assert.equal(provinces.totalRow, "r1");
  });
});
