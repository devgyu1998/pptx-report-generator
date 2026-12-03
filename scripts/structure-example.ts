// 파일을 읽어 LLM 구조 파악과 정리를 실행한다 (plan.md 3단계 확인용)
// 사용법: npm run structure:example -- <모델 ID> <결과 JSON> <파일> [파일 ...]
// 정리된 표는 결과 JSON에만 저장하고 화면에는 요약만 출력한다 (AGENTS.md 7장: 데이터 내용을 로그에 남기지 않는다)
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvFile } from "node:process";

import { readFiles } from "@/lib/read/read-files";
import { describeStructure, StructureError } from "@/lib/structure/describe-structure";
import type { TidyTable } from "@/lib/structure/schema";

const AGGREGATION_LABEL = { additive: "더할 수 있음", ratio: "분자·분모 비율", other: "합치지 않음" } as const;

// 표끼리 같은지 볼 때 원본 위치는 빼고 분류·항목·시점·값만 비교한다
function signature(table: TidyTable): string {
  return JSON.stringify(
    table.rows.map((row) => [
      row.path,
      Object.entries(row.values).map(([item, byPeriod]) => [item, Object.entries(byPeriod).map(([p, v]) => [p, v.value])]),
    ]),
  );
}

async function main() {
  const [modelId, outPath, ...filePaths] = process.argv.slice(2);
  if (!modelId || !outPath || filePaths.length === 0) {
    console.error("사용법: npm run structure:example -- <모델 ID> <결과 JSON> <파일> [파일 ...]");
    process.exit(1);
  }
  if (existsSync(".env")) loadEnvFile(".env");

  const inputs = await Promise.all(
    filePaths.map(async (p) => ({ name: path.basename(p), data: new Uint8Array(await readFile(p)) })),
  );
  const files = readFiles(inputs);
  console.log(`모델 ${modelId}, 파일 ${files.length}개, 시트 ${files.reduce((n, f) => n + f.sheets.length, 0)}개\n`);

  const started = Date.now();
  const onAttempt = (a: { attempt: number; issues: string[]; inputTokens?: number; outputTokens?: number }) => {
    const tokens = `입력 ${a.inputTokens ?? "?"} / 출력 ${a.outputTokens ?? "?"} 토큰`;
    console.log(`${a.attempt}번째 시도: ${a.issues.length === 0 ? "통과" : `문제 ${a.issues.length}개`} (${tokens})`);
    for (const issue of a.issues) console.log(`  - ${issue}`);
  };

  try {
    const { structure, tables, attempts } = await describeStructure({ files, modelId, onAttempt });
    console.log(`\n걸린 시간 ${((Date.now() - started) / 1000).toFixed(1)}초\n`);

    for (const s of structure.sheets) {
      console.log(`[${s.file} / ${s.sheet}] ${s.kind}`);
    }
    const base = tables[0];
    for (const table of tables) {
      console.log(`\n${table.id} ${table.sources.map((s) => `${s.file} / ${s.sheet}`).join(" + ")}`);
      console.log(`  분류: ${table.categoryNames.join(" > ")} | 줄 ${table.rows.length}개`);
      console.log(`  시점: ${table.periods.length}개 (${table.periods[0]} ~ ${table.periods.at(-1)}, 주기 ${table.frequency})`);
      for (const item of table.items) {
        const ratio = item.aggregation === "ratio" ? ` = ${item.numerator} ÷ ${item.denominator} × ${item.multiplier ?? 1}` : "";
        const values = table.rows.flatMap((row) => Object.values(row.values[item.name] ?? {}));
        const missing = values.filter((v) => v.value === null).length;
        console.log(
          `  항목: ${item.name} (${item.unit ?? "단위 없음"}${item.unitFrom ? `, ${item.unitFrom}에서 가져옴` : ""}) ${AGGREGATION_LABEL[item.aggregation]}${ratio} | 값 ${values.length}개 중 결측 ${missing}개`,
        );
      }
      // 기호만 센다. 값 자체는 출력하지 않는다
      const all = table.rows.flatMap((row) => Object.values(row.values).flatMap((byPeriod) => Object.values(byPeriod)));
      const count = (keys: string[]) => Object.fromEntries([...new Set(keys)].map((k) => [k, keys.filter((x) => x === k).length]));
      console.log(`  결측 칸의 원래 글자: ${JSON.stringify(count(all.filter((v) => v.value === null).map((v) => v.raw.trim())))}`);
      console.log(`  표시: ${JSON.stringify(count(all.flatMap((v) => (v.marker ? [v.marker] : []))))}`);
      const rowUnits = table.rows.flatMap((row) => (row.unit ? [row.unit] : []));
      if (rowUnits.length > 0) console.log(`  줄 단위: ${JSON.stringify(count(rowUnits))} (단위 없는 줄 ${table.rows.length - rowUnits.length}개)`);
      if (table !== base) console.log(`  ${base.id}와 같은 내용: ${signature(table) === signature(base) ? "예" : "아니오"}`);
    }

    await writeFile(outPath, JSON.stringify({ modelId, attempts, structure, tables }, null, 2));
    console.log(`\n결과를 저장했습니다: ${outPath}`);
  } catch (error) {
    if (error instanceof StructureError) {
      console.error(`\n실패: ${error.message}`);
      await writeFile(outPath, JSON.stringify({ modelId, attempts: error.attempts, structure: error.structure, issues: error.issues }, null, 2));
      console.error(`마지막 구조 설명과 문제를 저장했습니다: ${outPath}`);
      process.exit(1);
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
