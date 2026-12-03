import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { readFiles } from "@/lib/read/read-files";
import { buildTables } from "@/lib/structure/build-tables";
import type { Structure, TidyTable } from "@/lib/structure/schema";

import { fixtureFile, fixtureJson, rowId } from "./helpers/fixtures";
import { additive, dataSheet, layout, ratio, rawFile, structure } from "./helpers/structure";

// 설계서 4.2·11.1(구조): 구조 설명대로 정리된 표를 만들고, 설명이 파일과 맞지 않으면 문제(issues)로, 파일 쪽 문제면 멈춤(stops)으로 알린다

/** 정리된 표를 비교하기 쉬운 모양으로: "경로|항목|시점" → 값 */
function valuesOf(table: TidyTable): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const row of table.rows) {
    for (const [item, byPeriod] of Object.entries(row.values)) {
      for (const [period, v] of Object.entries(byPeriod)) out[`${row.path.join(">")}|${item}|${period}`] = v.value;
    }
  }
  return out;
}

function build(files: ReturnType<typeof rawFile>[], s: Structure) {
  return buildTables(files, s);
}

describe("정리된 표 만들기", () => {
  test("시점이 헤더에 있는 표와 열에 있는 표가 같은 정리된 표가 된다 (설계서 11.1 구조)", () => {
    const wide = rawFile("wide.csv", [
      ["지역", "2023", "2024"],
      ["전국", "10", "12"],
      ["서울", "4", "5"],
    ]);
    const long = rawFile("long.csv", [
      ["지역", "연도", "인구"],
      ["전국", "2023", "10"],
      ["전국", "2024", "12"],
      ["서울", "2023", "4"],
      ["서울", "2024", "5"],
    ]);
    const a = build([wide], structure(dataSheet("wide.csv", layout())));
    const b = build(
      [long],
      structure(
        dataSheet(
          "long.csv",
          layout({
            period: { where: "column", row: null, column: 1, frequency: "year" },
            item: { where: "header", row: 0, onlyItem: null },
            valueStartCol: 2,
            valueEndCol: 2,
          }),
        ),
      ),
    );
    assert.deepEqual(a.issues, []);
    assert.deepEqual(b.issues, []);
    assert.deepEqual(valuesOf(a.tables[0]), valuesOf(b.tables[0]));
    assert.deepEqual(a.tables[0].periods, b.tables[0].periods);
    assert.deepEqual(a.tables[0].rows.map((r) => r.path), b.tables[0].rows.map((r) => r.path));
  });

  test("값마다 원본 위치와 원래 글자를 기록한다", () => {
    const { tables } = build([rawFile("a.csv", [["지역", "2024"], ["전국", "36.10"]])], structure(dataSheet("a.csv", layout({ valueEndCol: 1 }))));
    const v = tables[0].rows[0].values["인구"]["2024"];
    assert.equal(v.value, 36.1);
    assert.equal(v.raw, "36.10");
    assert.deepEqual(v.source, { file: "a.csv", sheet: "a.csv", row: 1, col: 1 });
  });

  test("숫자 뒤의 단위는 떼고, 다른 글자는 표시로 남기고, 숫자가 없는 칸은 결측이다", () => {
    const { tables, issues, stops } = build(
      [rawFile("a.csv", [["지역", "2022", "2023", "2024 p)"], ["전국", "1,234명", "12.5 p", "-"]])],
      structure(dataSheet("a.csv", layout({ valueEndCol: 3 }))),
    );
    assert.deepEqual([issues, stops], [[], []]);
    const byPeriod = tables[0].rows[0].values["인구"];
    assert.deepEqual([byPeriod["2022"].value, byPeriod["2022"].marker], [1234, null]);
    assert.deepEqual([byPeriod["2023"].value, byPeriod["2023"].marker], [12.5, "p"]);
    // 시점에 띄어 붙은 표시는 시점 이름에서 떼어 값의 표시로 옮긴다
    assert.deepEqual([byPeriod["2024"].value, byPeriod["2024"].raw, byPeriod["2024"].marker], [null, "-", "p)"]);
    assert.deepEqual(tables[0].periods, ["2022", "2023", "2024"]);
  });

  test("숫자 앞에 기호가 붙은 칸은 부호를 바꿀 수 있어 읽지 않고 멈춘다", () => {
    const { stops, issues } = build([rawFile("a.csv", [["지역", "2023", "2024"], ["전국", "▲3", "5"]])], structure(dataSheet("a.csv", layout())));
    assert.deepEqual(issues, []);
    assert.match(stops.join(), /숫자 앞에 글자가 붙은 값 칸이 1개/);
  });

  test("들여쓰기로 단계를 나눈 분류를 경로로 읽는다", () => {
    const { tables } = build(
      [rawFile("a.csv", [["지역", "2024"], ["전국", "10"], ["  서울", "4"], ["    종로구", "1"], ["  부산", "3"]])],
      structure(dataSheet("a.csv", layout({ valueEndCol: 1 }))),
    );
    assert.deepEqual(tables[0].rows.map((r) => r.path), [["전국"], ["전국", "서울"], ["전국", "서울", "종로구"], ["전국", "부산"]]);
  });

  test("상위 분류를 한 번만 적은 표는 빈 칸에 위 값을 이어 받는다", () => {
    const { tables, issues } = build(
      [rawFile("a.csv", [["시도", "시군구", "2024"], ["서울", "종로구", "1"], ["", "중구", "2"], ["부산", "중구", "3"]])],
      structure(dataSheet("a.csv", layout({ categories: [{ column: 0, name: "시도" }, { column: 1, name: "시군구" }], valueStartCol: 2, valueEndCol: 2 }))),
    );
    assert.deepEqual(issues, []);
    assert.deepEqual(tables[0].rows.map((r) => r.path), [["서울", "종로구"], ["서울", "중구"], ["부산", "중구"]]);
  });

  test("분류가 없는 표는 한 줄이다", () => {
    const { tables, issues } = build(
      [rawFile("a.csv", [["2023", "2024"], ["10", "12"]])],
      structure(dataSheet("a.csv", layout({ categories: [], valueStartCol: 0, valueEndCol: 1 }))),
    );
    assert.deepEqual(issues, []);
    assert.equal(tables[0].rows.length, 1);
    assert.deepEqual(tables[0].rows[0].path, []);
  });

  test("단위 열이 있으면 줄마다 단위를 읽는다", () => {
    const { tables, issues } = build(
      [rawFile("a.csv", [["지역", "단위", "2024"], ["전국", "명", "10"], ["가구", "가구", "3"]])],
      structure(dataSheet("a.csv", layout({ unitColumn: 1, valueStartCol: 2, valueEndCol: 2, items: [additive("인구", null)] }))),
    );
    assert.deepEqual(issues, []);
    assert.deepEqual(tables[0].rows.map((r) => r.unit), ["명", "가구"]);
  });

  test("예시 1 원본(KOSIS CSV)을 저장된 구조 설명으로 정리하면 값이 원본과 같다", () => {
    const built = buildTables(readFiles([fixtureFile("data/households.csv")]), fixtureJson<Structure>("llm/households-structure.json"));
    assert.deepEqual([built.issues, built.stops], [[], []]);
    const [table] = built.tables;
    assert.equal(table.periods.length, 11);
    assert.deepEqual(table.items.map((i) => i.name), ["1인가구비율", "1인가구", "일반가구"]);
    const national = table.rows.find((r) => r.id === rowId(table, "전국", "소계", "소계"))!;
    assert.equal(national.values["1인가구비율"]["2024"].value, 36.1);
    assert.equal(national.values["일반가구"]["2024"].value, 22294419);
    const seoul = table.rows.find((r) => r.id === rowId(table, "서울특별시", "소계", "소계"))!;
    assert.equal(seoul.values["1인가구비율"]["2024"].value, 39.9);
    // 값이 모두 빈 통합 지역 줄도 줄로 남고 값은 결측이다
    const merged = table.rows.find((r) => r.id === rowId(table, "전남광주통합특별시", "소계", "소계"))!;
    assert.equal(merged.values["1인가구비율"]["2024"].value, null);
  });
});

describe("비율 검산 (설계서 4.2·4.3, 11.1 구조)", () => {
  const rows = [
    ["지역", "1인가구", "일반가구", "비율"],
    ["전국", "8044948", "22294419", "36.1"],
    ["서울", "1660813", "4159502", "39.9"],
  ];
  const ratioLayout = (items: ReturnType<typeof additive>[]) =>
    layout({ period: { where: "none", row: null, column: null, frequency: "other" }, item: { where: "header", row: 0, onlyItem: null }, valueStartCol: 1, valueEndCol: 3, items });

  test("분자 ÷ 분모 × 100이 표의 값과 맞으면 통과한다", () => {
    const { issues } = build([rawFile("a.csv", rows)], structure(dataSheet("a.csv", ratioLayout([additive("1인가구", "가구"), additive("일반가구", "가구"), ratio("비율", "%", "1인가구", "일반가구")]))));
    assert.deepEqual(issues, []);
  });

  test("분자·분모를 바꿔 적은 틀린 집계 방식을 잡는다", () => {
    const { issues } = build([rawFile("a.csv", rows)], structure(dataSheet("a.csv", ratioLayout([additive("1인가구", "가구"), additive("일반가구", "가구"), ratio("비율", "%", "일반가구", "1인가구")]))));
    assert.match(issues.join(), /비율 항목 "비율"이 일반가구 ÷ 1인가구 × 100와 맞지 않습니다 \(2개 중 2개/);
  });

  test("곱하는 수를 틀리게 적어도 잡는다", () => {
    const { issues } = build([rawFile("a.csv", rows)], structure(dataSheet("a.csv", ratioLayout([additive("1인가구", "가구"), additive("일반가구", "가구"), ratio("비율", "%", "1인가구", "일반가구", 1)]))));
    assert.match(issues.join(), /맞지 않습니다/);
  });

  test("분자·분모가 표에 없는 비율은 other로 하라고 알린다", () => {
    const { issues } = build([rawFile("a.csv", rows)], structure(dataSheet("a.csv", ratioLayout([additive("1인가구", "가구"), additive("일반가구", "가구"), ratio("비율", "%", "없는항목", "일반가구")]))));
    assert.match(issues.join(), /분자·분모는 표에 있는 다른 항목의 name이어야/);
  });
});

describe("구조 설명이 파일과 맞지 않으면 다시 받을 문제로 알린다", () => {
  const sheet = rawFile("a.csv", [["지역", "2023", "2024"], ["전국", "10", "12"], ["서울", "4", "5"]]);

  test("없는 파일·시트, 설명이 빠진 시트", () => {
    const { issues } = build([sheet], structure(dataSheet("b.csv", layout())));
    assert.match(issues.join(), /파일 "b.csv"의 시트 "b.csv"는 없습니다/);
    assert.match(issues.join(), /시트 "a.csv"에 대한 설명이 없습니다/);
  });

  test("데이터 시트인데 layout이 비었다", () => {
    const { issues } = build([sheet], { sheets: [{ file: "a.csv", sheet: "a.csv", kind: "data", layout: null }] });
    assert.match(issues.join(), /layout이 비어 있습니다/);
  });

  test("데이터 시트가 하나도 없으면(메타·빈 시트뿐) 다시 보라고 알린다 (설계서 10장)", () => {
    const { issues } = build([sheet], { sheets: [{ file: "a.csv", sheet: "a.csv", kind: "meta", layout: null }] });
    assert.match(issues.join(), /데이터 시트가 하나도 없습니다/);
  });

  test("행·열 번호가 시트 범위를 넘는다", () => {
    const { issues } = build([sheet], structure(dataSheet("a.csv", layout({ dataStartRow: 9, valueEndCol: 7 }))));
    assert.match(issues.join(), /dataStartRow 9이 시트 행 수\(3\)를 넘습니다/);
    assert.match(issues.join(), /값 열 범위 1~7가 맞지 않습니다/);
  });

  test("분류·단위 열이 값 열 안에 있거나 헤더 행이 데이터 뒤에 있다", () => {
    const { issues } = build(
      [sheet],
      structure(dataSheet("a.csv", layout({ categories: [{ column: 1, name: "x" }], unitColumn: 2, period: { where: "header", row: 1, column: null, frequency: "year" } }))),
    );
    assert.match(issues.join(), /단위 열 2이 값 열 범위 안에 있습니다/);
    assert.match(issues.join(), /분류 열 1이 값 열 범위 안에 있습니다/);
    assert.match(issues.join(), /시점이 헤더에 있다면 row에 데이터 시작 전의 헤더 행 번호/);
  });

  test("항목이 하나뿐인 표인데 onlyItem이 없다", () => {
    const { issues } = build([sheet], structure(dataSheet("a.csv", layout({ item: { where: "none", row: null, onlyItem: null } }))));
    assert.match(issues.join(), /onlyItem에 그 항목의 label/);
  });

  test("헤더 글자와 다른 항목 label", () => {
    const { issues } = build(
      [rawFile("a.csv", [["지역", "인구수"], ["전국", "10"]])],
      structure(dataSheet("a.csv", layout({ period: { where: "none", row: null, column: null, frequency: "other" }, item: { where: "header", row: 0, onlyItem: null }, valueEndCol: 1 }))),
    );
    assert.match(issues.join(), /items에 없는 항목 이름이 있습니다: "인구수"/);
  });

  test("항목 name이 겹친다", () => {
    const { issues } = build([sheet], structure(dataSheet("a.csv", layout({ items: [additive("인구", "명", "x"), additive("인구2", "명", "x")] }))));
    assert.match(issues.join(), /항목 name이 겹칩니다/);
  });

  test("분류 열을 빠뜨려 같은 칸에 값이 두 번 나온다", () => {
    const { issues } = build(
      [rawFile("a.csv", [["시도", "시군구", "2024"], ["서울", "중구", "1"], ["부산", "중구", "2"]])],
      structure(dataSheet("a.csv", layout({ categories: [{ column: 1, name: "시군구" }], valueStartCol: 2, valueEndCol: 2 }))),
    );
    assert.match(issues.join(), /같은 분류·항목·시점에 값이 두 번 나옵니다/);
  });

  test("이어 받을 상위 분류가 없는 빈 분류 칸", () => {
    const { issues } = build(
      [rawFile("a.csv", [["시도", "시군구", "2024"], ["", "중구", "1"]])],
      structure(dataSheet("a.csv", layout({ categories: [{ column: 0, name: "시도" }, { column: 1, name: "시군구" }], valueStartCol: 2, valueEndCol: 2 }))),
    );
    assert.match(issues.join(), /분류·시점·항목 이름이 비어 있는 값이 있습니다/);
  });

  test("주기대로 읽을 수 없는 시점", () => {
    const { issues } = build([rawFile("a.csv", [["지역", "2024", "합계"], ["전국", "1", "2"]])], structure(dataSheet("a.csv", layout())));
    assert.match(issues.join(), /시점 "합계"을\(를\) 주기 "year"로 읽지 못했습니다/);
  });

  test("값 범위를 좁게 답해 옆 열이나 아래 행의 데이터를 빠뜨렸다", () => {
    const wide = rawFile("a.csv", [["지역", "2023", "2024"], ["전국", "10", "12"], ["서울", "4", "5"]]);
    assert.match(build([wide], structure(dataSheet("a.csv", layout({ valueEndCol: 1 })))).issues.join(), /2열 헤더 "2024"\(시점\)/);
    assert.match(build([wide], structure(dataSheet("a.csv", layout({ dataEndRow: 1 })))).issues.join(), /2행 "서울"/);
  });

  test("범위 바깥의 주석 줄(숫자 없음)은 빠뜨린 데이터로 보지 않는다", () => {
    const withNote = rawFile("a.csv", [["지역", "2023", "2024"], ["전국", "10", "12"], ["주: 잠정치", "", ""]]);
    assert.deepEqual(build([withNote], structure(dataSheet("a.csv", layout({ dataEndRow: 1 })))).issues, []);
  });

  test("단위 열에 숫자만 든 칸이 있다", () => {
    const { issues } = build(
      [rawFile("a.csv", [["지역", "코드", "2024"], ["전국", "11", "10"]])],
      structure(dataSheet("a.csv", layout({ unitColumn: 1, valueStartCol: 2, valueEndCol: 2 }))),
    );
    assert.match(issues.join(), /단위 열 1에 숫자만 든 칸이 있습니다/);
  });

  test("설명이 틀린 동안 나온 멈춤은 버리고 다시 받는다", () => {
    const { issues, stops } = build(
      [rawFile("a.csv", [["지역", "2023", "2024"], ["전국", "▲3", "12"]]), rawFile("b.csv", [["x"]])],
      structure(dataSheet("a.csv", layout())),
    );
    assert.ok(issues.length > 0);
    assert.deepEqual(stops, []);
  });
});

describe("파일 쪽 문제는 멈춘다 (설계서 10장)", () => {
  test("단위를 어디에서도 찾지 못하면 멈춘다", () => {
    const { issues, stops } = build([rawFile("a.csv", [["지역", "2023", "2024"], ["전국", "10", "12"]])], structure(dataSheet("a.csv", layout({ items: [additive("인구", null)] }))));
    assert.deepEqual(issues, []);
    assert.match(stops.join(), /항목 "인구"의 단위를 표·제목·주석 어디에서도 찾지 못했습니다/);
  });

  test("단위가 없는 표는 함께 올린 같은 이름 항목의 단위를 쓴다", () => {
    const a = rawFile("a.csv", [["지역", "2024"], ["전국", "10"]]);
    const b = rawFile("b.csv", [["시도", "단위표기", "2024"], ["서울", "x", "4"]]);
    const { tables, stops } = build(
      [a, b],
      structure(
        dataSheet("a.csv", layout({ valueEndCol: 1, items: [additive("인구", null)] })),
        dataSheet("b.csv", layout({ categories: [{ column: 0, name: "시도" }, { column: 1, name: "단위표기" }], valueStartCol: 2, valueEndCol: 2, items: [additive("인구", "명")] })),
      ),
    );
    assert.deepEqual(stops, []);
    const filled = tables.find((t) => t.file === "a.csv")!;
    assert.equal(filled.items[0].unit, "명");
    assert.equal(filled.items[0].unitFrom, tables.find((t) => t.file === "b.csv")!.id);
  });

  test("한 분류 줄 안에서 단위가 행마다 다르면 멈춘다", () => {
    const { stops } = build(
      [rawFile("a.csv", [["지역", "연도", "단위", "값"], ["전국", "2023", "명", "10"], ["전국", "2024", "천명", "12"]])],
      structure(
        dataSheet(
          "a.csv",
          layout({
            period: { where: "column", row: null, column: 1, frequency: "year" },
            item: { where: "header", row: 0, onlyItem: null },
            unitColumn: 2,
            valueStartCol: 3,
            valueEndCol: 3,
            items: [additive("값", null)],
          }),
        ),
      ),
    );
    assert.match(stops.join(), /같은 분류 줄 안에서 단위가 행마다 다릅니다/);
  });
});
