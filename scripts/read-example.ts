// 같은 표를 여러 형식으로 받은 파일을 읽어, 숫자 칸이 같은 위치에서 같은 값으로 읽히는지 본다 (plan.md 3단계 확인용)
// 사용법: npm run read:example -- <파일> <파일> ...
// 첫 파일의 첫 데이터 시트를 기준으로 나머지 파일의 첫 시트와 비교한다. 셀 내용은 출력하지 않는다 (AGENTS.md 7장)
import { readFile } from "node:fs/promises";
import path from "node:path";

import { readFiles } from "@/lib/read/read-files";
import type { RawSheet } from "@/lib/read/types";

function isNumber(cell: string): boolean {
  return cell.trim() !== "" && Number.isFinite(Number(cell));
}

function compare(base: RawSheet, other: RawSheet) {
  const rows = Math.max(base.rows.length, other.rows.length);
  let numbers = 0;
  let numberMismatch = 0;
  let textMismatch = 0;
  const examples: string[] = [];
  for (let r = 0; r < rows; r += 1) {
    const a = base.rows[r] ?? [];
    const b = other.rows[r] ?? [];
    const cols = Math.max(a.length, b.length);
    for (let c = 0; c < cols; c += 1) {
      const x = a[c] ?? "";
      const y = b[c] ?? "";
      if (isNumber(x) || isNumber(y)) {
        numbers += 1;
        if (!(isNumber(x) && isNumber(y) && Number(x) === Number(y))) {
          numberMismatch += 1;
          if (examples.length < 5) examples.push(`숫자 ${r}행 ${c}열`);
        }
      } else if (x !== y) {
        textMismatch += 1;
        if (examples.length < 5) examples.push(`글자 ${r}행 ${c}열 (${x === "" ? "빈칸" : "있음"} / ${y === "" ? "빈칸" : "있음"})`);
      }
    }
  }
  return { numbers, numberMismatch, textMismatch, examples };
}

async function main() {
  const paths = process.argv.slice(2);
  if (paths.length === 0) {
    console.error("사용법: npm run read:example -- <파일> <파일> ...");
    process.exit(1);
  }
  const inputs = await Promise.all(
    paths.map(async (p) => ({ name: path.basename(p), data: new Uint8Array(await readFile(p)) })),
  );
  const files = readFiles(inputs);

  for (const file of files) {
    console.log(`\n${file.name} (${file.format}${file.encoding ? `, ${file.encoding}` : ""})`);
    for (const sheet of file.sheets) {
      const cols = Math.max(0, ...sheet.rows.map((r) => r.length));
      console.log(`  - 시트 "${sheet.name}": ${sheet.rows.length}행 × ${cols}열, 병합 ${sheet.merges.length}개`);
    }
  }

  const [base, ...others] = files;
  console.log(`\n기준: ${base.name}의 첫 시트`);
  let failed = false;
  for (const file of others) {
    const result = compare(base.sheets[0], file.sheets[0]);
    if (result.numberMismatch > 0) failed = true;
    console.log(
      `${result.numberMismatch === 0 ? "✓" : "✗"} ${file.name}: 숫자 칸 ${result.numbers}개 중 다름 ${result.numberMismatch}개, 글자 칸 다름 ${result.textMismatch}개`,
    );
    for (const example of result.examples) console.log(`    · ${example}`);
  }
  if (failed) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
