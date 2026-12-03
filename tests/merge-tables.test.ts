import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { readFiles } from "@/lib/read/read-files";
import { buildTables } from "@/lib/structure/build-tables";
import type { Structure } from "@/lib/structure/schema";

import { fixtureFile, fixtureJson } from "./helpers/fixtures";
import { additive, dataSheet, layout, rawFile, structure } from "./helpers/structure";

// 설계서 4.2·11.1(여러 시트): 구조가 같은 시트는 합치고, 다른 시트는 따로 정리하고, 메타 시트는 뺀다

const yearly = (name: string, header: string[], ...rows: string[][]) => rawFile(name, [["지역", ...header], ...rows]);

describe("여러 시트·파일 합치기", () => {
  test("구조가 같은 시트는 하나로 합치고 메타 시트는 뺀다", () => {
    const files = [
      { name: "book.xlsx", format: "xlsx" as const, sheets: [
        { name: "2023", rows: [["지역", "2023"], ["전국", "10"], ["서울", "4"]], merges: [] },
        { name: "2024", rows: [["지역", "2024"], ["전국", "12"], ["서울", "5"]], merges: [] },
        { name: "메타정보", rows: [["통계표명", "인구"]], merges: [] },
      ] },
    ];
    const s: Structure = {
      sheets: [
        dataSheet("book.xlsx", layout({ valueEndCol: 1 }), "2023"),
        dataSheet("book.xlsx", layout({ valueEndCol: 1 }), "2024"),
        { file: "book.xlsx", sheet: "메타정보", kind: "meta", layout: null },
      ],
    };
    const { tables, issues, stops } = buildTables(files, s);
    assert.deepEqual([issues, stops], [[], []]);
    assert.equal(tables.length, 1);
    const [table] = tables;
    assert.equal(table.id, "t1");
    assert.deepEqual(table.sources, [{ file: "book.xlsx", sheet: "2023" }, { file: "book.xlsx", sheet: "2024" }]);
    assert.deepEqual(table.periods, ["2023", "2024"]);
    assert.deepEqual(table.rows.map((r) => r.id), ["r1", "r2"]);
    assert.equal(table.rows[1].values["인구"]["2024"].value, 5);
  });

  test("구조가 다른 시트는 따로 정리한다", () => {
    const a = yearly("a.csv", ["2024"], ["전국", "10"]);
    const b = yearly("b.csv", ["2024"], ["전국", "3"]);
    const { tables } = buildTables(
      [a, b],
      structure(dataSheet("a.csv", layout({ valueEndCol: 1 })), dataSheet("b.csv", layout({ valueEndCol: 1, item: { where: "none", row: null, onlyItem: "가구" }, items: [additive("가구", "가구")] }))),
    );
    assert.deepEqual(tables.map((t) => [t.id, t.items[0].name]), [["t1", "인구"], ["t2", "가구"]]);
  });

  test("같은 통계표를 여러 형식으로 올리면 값이 같으므로 한 표가 된다 (예시 1 XLSX·CSV·TXT)", () => {
    const csv = fixtureFile("data/households.csv");
    const txt = { ...fixtureFile("data/households.csv"), name: "households.txt" };
    const base = fixtureJson<Structure>("llm/households-structure.json").sheets[0];
    const s: Structure = { sheets: [base, { ...base, file: "households.txt", sheet: "households.txt" }] };
    const built = buildTables(readFiles([csv, txt]), s);
    assert.deepEqual([built.issues, built.stops], [[], []]);
    assert.equal(built.tables.length, 1);
    assert.equal(built.tables[0].sources.length, 2);
    const single = buildTables(readFiles([csv]), { sheets: [base] }).tables[0];
    assert.equal(built.tables[0].rows.length, single.rows.length);
  });

  test("모델이 붙인 항목 name이 파일마다 달라도 원본 label이 같으면 합친다", () => {
    const { tables, issues } = buildTables(
      [yearly("a.csv", ["2023"], ["전국", "10"]), yearly("b.csv", ["2024"], ["전국", "12"])],
      structure(
        dataSheet("a.csv", layout({ valueEndCol: 1 })),
        dataSheet("b.csv", layout({ valueEndCol: 1, items: [additive("인구", "명", "총인구")] })),
      ),
    );
    assert.deepEqual(issues, []);
    assert.equal(tables.length, 1);
    assert.deepEqual(Object.keys(tables[0].rows[0].values), ["인구"]);
    assert.deepEqual(Object.keys(tables[0].rows[0].values["인구"]), ["2023", "2024"]);
  });

  test("겹치는 칸의 값이 다르면 고르지 않고 멈춘다", () => {
    const { stops } = buildTables(
      [yearly("a.csv", ["2024"], ["전국", "10"]), yearly("b.csv", ["2024"], ["전국", "11"])],
      structure(dataSheet("a.csv", layout({ valueEndCol: 1 })), dataSheet("b.csv", layout({ valueEndCol: 1 }))),
    );
    assert.match(stops.join(), /같은 분류·항목·시점의 값이 1곳 다릅니다 \(예: 전국 \/ 인구 \/ 2024: 10 ≠ 11\)/);
  });

  test("항목 단위가 파일마다 다르면 멈춘다", () => {
    const { stops } = buildTables(
      [yearly("a.csv", ["2023"], ["전국", "10"]), yearly("b.csv", ["2024"], ["전국", "12"])],
      structure(dataSheet("a.csv", layout({ valueEndCol: 1 })), dataSheet("b.csv", layout({ valueEndCol: 1, items: [additive("인구", "천명")] }))),
    );
    assert.match(stops.join(), /항목 "인구"의 단위가 파일마다 다릅니다 \(명, 천명\)/);
  });

  test("한쪽 표에만 단위가 있으면 그 단위를 쓴다", () => {
    const { tables, stops } = buildTables(
      [yearly("a.csv", ["2023"], ["전국", "10"]), yearly("b.csv", ["2024"], ["전국", "12"])],
      structure(dataSheet("a.csv", layout({ valueEndCol: 1, items: [additive("인구", null)] })), dataSheet("b.csv", layout({ valueEndCol: 1 }))),
    );
    assert.deepEqual(stops, []);
    assert.equal(tables[0].items[0].unit, "명");
  });
});
