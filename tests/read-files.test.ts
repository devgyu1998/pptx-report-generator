import assert from "node:assert/strict";
import { describe, test } from "node:test";

import JSZip from "jszip";
import * as XLSX from "xlsx";

import { MAX_SHEETS_PER_FILE, MAX_TOTAL_ROWS } from "@/lib/read/limits";
import { decodeText, readFile, readFiles } from "@/lib/read/read-files";
import { InputError } from "@/lib/read/types";

import { fixtureFile, textFile } from "./helpers/fixtures";

// 설계서 4.1: XLSX·XLS·CSV·TXT를 셀 그대로 읽는다. 숫자 변환·빈 칸 채우기는 정리(②)에서 한다

/** 시트들로 통합 문서를 만든다. 셀 값은 aoa(행 배열)로 받는다 */
function workbook(sheets: { name: string; rows: unknown[][]; merges?: XLSX.Range[] }[], bookType: XLSX.BookType): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    if (s.merges) ws["!merges"] = s.merges;
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  return new Uint8Array(XLSX.write(wb, { type: "buffer", bookType }) as Buffer);
}

const SAMPLE = [
  ["행정구역", "2023", "2024"],
  ["전국", 1234567.5, 36.1],
  ["  서울특별시", 1000, ""],
  ["", "", ""],
];

describe("XLSX", () => {
  test("셀 글자를 그대로 읽고, 숫자는 서식 없이 원래 값으로 읽는다", () => {
    const data = workbook([{ name: "데이터", rows: SAMPLE, merges: [{ s: { r: 0, c: 1 }, e: { r: 0, c: 2 } }] }], "xlsx");
    const file = readFile({ name: "a.xlsx", data });
    assert.equal(file.format, "xlsx");
    const [sheet] = file.sheets;
    assert.equal(sheet.name, "데이터");
    assert.deepEqual(sheet.rows[1], ["전국", "1234567.5", "36.1"]);
    // 들여쓰기는 분류 단계를 나타낼 수 있어 지우지 않는다 (설계서 4.2)
    assert.equal(sheet.rows[2][0], "  서울특별시");
    // 끝의 빈 행은 지운다
    assert.equal(sheet.rows.length, 3);
    assert.deepEqual(sheet.merges, [{ startRow: 0, startCol: 1, endRow: 0, endCol: 2 }]);
  });

  test("천 단위 서식이 걸린 숫자도 서식 글자가 아니라 값으로 읽는다", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([["값"], [1744070.2]]);
    ws.A2.z = "#,##0.0";
    XLSX.utils.book_append_sheet(wb, ws, "s");
    const data = new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
    assert.equal(readFile({ name: "a.xlsx", data }).sheets[0].rows[1][0], "1744070.2");
  });

  test("여러 시트를 순서대로 모두 읽고, 빈 시트는 빈 표로 읽는다", () => {
    const data = workbook(
      [
        { name: "데이터", rows: SAMPLE },
        { name: "메타정보", rows: [["통계표명", "1인가구비율"]] },
        { name: "빈 시트", rows: [] },
      ],
      "xlsx",
    );
    const file = readFile({ name: "a.xlsx", data });
    assert.deepEqual(file.sheets.map((s) => s.name), ["데이터", "메타정보", "빈 시트"]);
    assert.deepEqual(file.sheets[2].rows, []);
  });

  test("헤더의 <br> 태그를 뺀다 (웹 표를 내보낸 파일)", () => {
    const data = workbook([{ name: "s", rows: [["1인가구비율<br>(A÷B×100) (%)"]] }], "xlsx");
    assert.equal(readFile({ name: "a.xlsx", data }).sheets[0].rows[0][0], "1인가구비율(A÷B×100) (%)");
  });

  test("ZIP이 아닌 XLSX는 손상된 파일로 막는다", () => {
    assert.throws(() => readFile(textFile("a.xlsx", "a,b\n1,2")), (e: unknown) => e instanceof InputError && /XLSX 파일이 아니거나 손상/.test(e.message));
  });

  test("ZIP이지만 통합 문서가 아니면 열 수 없다고 알린다", async () => {
    const zip = new JSZip();
    zip.file("hello.txt", "not a workbook");
    const data = new Uint8Array(await zip.generateAsync({ type: "nodebuffer" }));
    assert.throws(() => readFile({ name: "a.xlsx", data }), (e: unknown) => e instanceof InputError && /파일을 열 수 없습니다/.test(e.message));
  });

  test(`시트가 ${MAX_SHEETS_PER_FILE}개를 넘으면 막는다`, () => {
    const sheets = Array.from({ length: MAX_SHEETS_PER_FILE + 1 }, (_, i) => ({ name: `s${i}`, rows: [["a"]] }));
    assert.throws(() => readFile({ name: "a.xlsx", data: workbook(sheets, "xlsx") }), (e: unknown) => e instanceof InputError && /시트는 파일당 10개까지/.test(e.message));
  });
});

describe("XLS", () => {
  test("옛 엑셀 형식(BIFF8)의 한국어와 숫자를 읽는다", () => {
    const file = readFile({ name: "a.xls", data: workbook([{ name: "데이터", rows: SAMPLE }], "biff8") });
    assert.equal(file.format, "xls");
    assert.deepEqual(file.sheets[0].rows[1], ["전국", "1234567.5", "36.1"]);
    assert.equal(file.sheets[0].rows[0][0], "행정구역");
  });
});

describe("CSV·TXT", () => {
  test("EUC-KR(CP949) 파일을 판별해서 읽는다 (KOSIS CSV)", () => {
    const file = readFile(fixtureFile("data/households-mini.csv"));
    assert.equal(file.encoding, "euc-kr");
    assert.equal(file.sheets.length, 1);
    assert.equal(file.sheets[0].name, "households-mini.csv");
    assert.deepEqual(file.sheets[0].rows[2].slice(0, 4), ["전국", "소계", "소계", "27.2"]);
    // 헤더의 <br>은 빠진다
    assert.equal(file.sheets[0].rows[1][3], "1인가구비율(A÷B×100) (%)");
  });

  test("UTF-8 BOM은 떼고 읽는다", () => {
    const file = readFile(fixtureFile("data/gdp.csv"));
    assert.equal(file.encoding, "utf-8");
    assert.equal(file.sheets[0].rows[0][0], "통계표");
  });

  test("BOM 없는 UTF-8과 UTF-16LE를 판별한다", () => {
    assert.deepEqual(decodeText(new TextEncoder().encode("서울,1")), { text: "서울,1", encoding: "utf-8" });
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("서울\t1", "utf16le")]);
    assert.deepEqual(decodeText(new Uint8Array(utf16)), { text: "서울\t1", encoding: "utf-16le" });
  });

  test("구분자를 판별한다: 쉼표, 탭, 세미콜론", () => {
    assert.deepEqual(readFile(textFile("a.csv", "a,b\n1,2")).sheets[0].rows, [["a", "b"], ["1", "2"]]);
    assert.deepEqual(readFile(textFile("a.txt", "a\tb\n1\t2")).sheets[0].rows, [["a", "b"], ["1", "2"]]);
    assert.deepEqual(readFile(textFile("a.csv", "a;b\n1;2")).sheets[0].rows, [["a", "b"], ["1", "2"]]);
  });

  test("따옴표 안의 쉼표는 칸을 나누지 않는다", () => {
    assert.deepEqual(readFile(textFile("a.csv", 'name,value\n"1,434,669.7",x')).sheets[0].rows[1], ["1,434,669.7", "x"]);
  });

  test("끝의 빈 줄은 지우고 중간의 빈 줄은 남긴다 (행 번호를 원본 위치와 같게)", () => {
    const rows = readFile(textFile("a.csv", "a,b\n\n1,2\n\n\n")).sheets[0].rows;
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[2], ["1", "2"]);
  });

  test("닫히지 않은 따옴표는 읽지 않고 알린다", () => {
    assert.throws(() => readFile(textFile("a.csv", 'a,b\n"1,2\n3,4')), (e: unknown) => e instanceof InputError && /따옴표가 닫히지 않아/.test(e.message));
  });
});

describe("readFiles", () => {
  test("받지 않는 형식은 막는다", () => {
    assert.throws(() => readFiles([textFile("a.pdf", "x")]), (e: unknown) => e instanceof InputError && /지원하지 않는 형식/.test(e.message));
  });

  test(`모든 파일의 행 수 합계가 ${MAX_TOTAL_ROWS.toLocaleString("ko-KR")}행을 넘으면 막는다`, () => {
    const half = "1\n".repeat(MAX_TOTAL_ROWS / 2);
    assert.equal(readFiles([textFile("a.csv", half), textFile("b.csv", half)]).length, 2);
    assert.throws(
      () => readFiles([textFile("a.csv", half), textFile("b.csv", `${half}1\n`)]),
      (e: unknown) => e instanceof InputError && /전체 행 수는 100,000행까지/.test(e.message),
    );
  });

  test("파일 여러 개를 이름과 함께 읽는다", () => {
    const files = readFiles([textFile("a.csv", "x,1"), fixtureFile("data/households-mini.csv")]);
    assert.deepEqual(files.map((f) => f.name), ["a.csv", "households-mini.csv"]);
  });
});
