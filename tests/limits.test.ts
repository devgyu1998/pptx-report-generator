import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  detectFormat,
  MAX_AUDIENCE_LENGTH,
  MAX_FILE_SIZE,
  MAX_FILES,
  MAX_SOURCE_LENGTH,
  MAX_TOPIC_LENGTH,
  MAX_TOTAL_SIZE,
  validateInput,
} from "@/lib/read/limits";

// 설계서 4.1·10장: 파일을 읽기 전에 막을 수 있는 입력 오류

const ok = { topic: "주제", audience: "", files: [{ name: "a.csv", size: 10, source: "KOSIS" }] };

describe("validateInput", () => {
  test("정상 입력은 문제가 없다", () => {
    assert.deepEqual(validateInput(ok), []);
  });

  test("주제가 비었거나 공백뿐이면 막는다", () => {
    assert.match(validateInput({ ...ok, topic: "   " }).join(), /주제를 입력/);
  });

  test("주제 길이는 1000자까지 (앞뒤 공백은 세지 않음)", () => {
    assert.deepEqual(validateInput({ ...ok, topic: ` ${"가".repeat(MAX_TOPIC_LENGTH)} ` }), []);
    assert.match(validateInput({ ...ok, topic: "가".repeat(MAX_TOPIC_LENGTH + 1) }).join(), /1000자까지.*1001자/);
  });

  test("대상 독자는 50자까지", () => {
    assert.deepEqual(validateInput({ ...ok, audience: "가".repeat(MAX_AUDIENCE_LENGTH) }), []);
    assert.match(validateInput({ ...ok, audience: "가".repeat(MAX_AUDIENCE_LENGTH + 1) }).join(), /대상 독자/);
  });

  test("파일이 없거나 5개를 넘으면 막는다", () => {
    assert.match(validateInput({ ...ok, files: [] }).join(), /1개 이상/);
    const files = Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ name: `f${i}.csv`, size: 1, source: "s" }));
    assert.match(validateInput({ ...ok, files }).join(), /5개까지/);
  });

  test("같은 이름의 파일은 출처를 구분할 수 없어 막는다", () => {
    const file = { name: "a.csv", size: 1, source: "s" };
    assert.match(validateInput({ ...ok, files: [file, file] }).join(), /같은 이름/);
  });

  test("받지 않는 형식, 빈 파일, 너무 큰 파일을 막는다", () => {
    const errors = validateInput({
      ...ok,
      files: [
        { name: "a.pdf", size: 1, source: "s" },
        { name: "b.csv", size: 0, source: "s" },
        { name: "c.xlsx", size: MAX_FILE_SIZE + 1, source: "s" },
      ],
    });
    assert.equal(errors.length, 3);
    assert.match(errors[0], /a\.pdf: 지원하지 않는 형식/);
    assert.match(errors[1], /b\.csv: 빈 파일/);
    assert.match(errors[2], /c\.xlsx: 파일 하나는 10MB/);
  });

  test("출처가 없거나 50자를 넘으면 막는다 (설계서 4.1: 출처는 파일마다 필수)", () => {
    assert.match(validateInput({ ...ok, files: [{ name: "a.csv", size: 1, source: " " }] }).join(), /출처를 입력/);
    const long = "가".repeat(MAX_SOURCE_LENGTH + 1);
    assert.match(validateInput({ ...ok, files: [{ name: "a.csv", size: 1, source: long }] }).join(), /출처는 50자까지/);
  });

  test("파일 크기 합계가 20MB를 넘으면 막는다", () => {
    const size = MAX_FILE_SIZE;
    const files = [0, 1, 2].map((i) => ({ name: `f${i}.csv`, size, source: "s" }));
    assert.ok(size * 3 > MAX_TOTAL_SIZE);
    assert.match(validateInput({ ...ok, files }).join(), /합계는 20MB/);
  });

  test("문제를 하나씩이 아니라 한 번에 모두 알린다", () => {
    const errors = validateInput({ topic: "", audience: "", files: [{ name: "a.doc", size: 0, source: "" }] });
    assert.equal(errors.length, 4);
  });
});

describe("detectFormat", () => {
  test("확장자로 형식을 정하고 대소문자를 가리지 않는다", () => {
    assert.equal(detectFormat("자료.XLSX"), "xlsx");
    assert.equal(detectFormat("a.b.xls"), "xls");
    assert.equal(detectFormat("data.CSV"), "csv");
    assert.equal(detectFormat("data.txt"), "txt");
  });

  test("받지 않는 형식이나 확장자가 없으면 null", () => {
    assert.equal(detectFormat("a.pdf"), null);
    assert.equal(detectFormat("README"), null);
    assert.equal(detectFormat("a.xlsx.zip"), null);
  });
});
