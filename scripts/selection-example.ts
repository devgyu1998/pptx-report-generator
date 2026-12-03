// 저장한 구조 설명으로 정리된 표를 만들고, LLM 데이터 선택을 실행한다 (plan.md 3단계 확인용)
// 사용법: npm run selection:example -- <모델 ID> <주제 파일> <구조 JSON> <결과 JSON> <파일> [파일 ...]
// 구조 JSON은 structure:example의 결과 파일이다. 구조 파악을 다시 부르지 않고 선택만 시험한다 (설계서 8장: 구조 설명이 오면 구조 파악을 건너뛴다)
// 고른 줄의 이름·값은 결과 JSON에만 저장하고 화면에는 요약만 출력한다 (AGENTS.md 7장: 데이터 내용을 로그에 남기지 않는다)
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvFile } from "node:process";

import { readFiles } from "@/lib/read/read-files";
import { selectData, SelectionError } from "@/lib/selection/select-data";
import { buildTables } from "@/lib/structure/build-tables";
import { structureSchema } from "@/lib/structure/schema";

async function main() {
  const [modelId, topicPath, structurePath, outPath, ...filePaths] = process.argv.slice(2);
  if (!modelId || !topicPath || !structurePath || !outPath || filePaths.length === 0) {
    console.error("사용법: npm run selection:example -- <모델 ID> <주제 파일> <구조 JSON> <결과 JSON> <파일> [파일 ...]");
    process.exit(1);
  }
  if (existsSync(".env")) loadEnvFile(".env");

  const topic = (await readFile(topicPath, "utf8")).trim();
  const structure = structureSchema.parse(JSON.parse(await readFile(structurePath, "utf8")).structure);
  const inputs = await Promise.all(
    filePaths.map(async (p) => ({ name: path.basename(p), data: new Uint8Array(await readFile(p)) })),
  );
  const built = buildTables(readFiles(inputs), structure);
  if (built.issues.length > 0 || built.stops.length > 0) {
    console.error("저장한 구조 설명이 파일과 맞지 않습니다:");
    for (const s of [...built.issues, ...built.stops]) console.error(`  - ${s}`);
    process.exit(1);
  }
  const { tables } = built;
  console.log(`모델 ${modelId}, 표 ${tables.length}개, 줄 ${tables.reduce((n, t) => n + t.rows.length, 0)}개\n`);

  const started = Date.now();
  const onAttempt = (a: { attempt: number; issues: string[]; inputTokens?: number; outputTokens?: number }) => {
    const tokens = `입력 ${a.inputTokens ?? "?"} / 출력 ${a.outputTokens ?? "?"} 토큰`;
    console.log(`${a.attempt}번째 시도: ${a.issues.length === 0 ? "통과" : `문제 ${a.issues.length}개`} (${tokens})`);
    for (const issue of a.issues) console.log(`  - ${issue}`);
  };

  try {
    const { selection, totalChecks, attempts } = await selectData({ topic, audience: null, tables, modelId, onAttempt });
    console.log(`\n걸린 시간 ${((Date.now() - started) / 1000).toFixed(1)}초\n`);

    const { checklist } = selection;
    console.log("체크리스트");
    for (const c of checklist.periods) console.log(`  기간 [${c.bundle}] 시점 ${c.periods.length}개 (${c.periods[0]} ~ ${c.periods.at(-1)})`);
    for (const c of checklist.items) console.log(`  항목 [${c.bundle}] ${c.items.join(", ")}`);
    for (const c of checklist.scopes) console.log(`  범위 [${c.bundle}] ${c.text}`);
    for (const c of checklist.counts) console.log(`  개수 [${c.bundle}] ${c.count}`);
    for (const c of checklist.charts) console.log(`  차트 [${c.bundle}] ${c.text}`);
    console.log(`  질문 ${checklist.questions.length}개, 시사점 ${checklist.insightCount ?? "-"}개, 장수 ${checklist.slideCount ?? "-"}`);

    for (const b of selection.bundles) {
      console.log(`\n${b.id} ${b.purpose} (표 ${b.table})`);
      const check = totalChecks.find((c) => c.bundle === b.id);
      console.log(`  줄 ${b.rows.length}개, 범위 ${b.coverage ?? "-"}, 합계 줄 ${b.totalRow ?? "없음"}${b.totalMissingReason ? ` (없는 이유: ${b.totalMissingReason})` : ""}`);
      console.log(`  합계 검산: ${check ? `${check.status}${check.note ? ` (${check.note})` : ""}` : "-"}`);
      console.log(`  항목: ${b.items.join(", ")}`);
      console.log(`  시점: ${b.periods.length}개 (${b.periods[0]} ~ ${b.periods.at(-1)})`);
    }
    for (const c of selection.extraCalculations) console.log(`\n추가 계산: [${c.bundle}] ${c.item} ${c.kind}`);

    await writeFile(outPath, JSON.stringify({ modelId, attempts, selection, totalChecks }, null, 2));
    console.log(`\n결과를 저장했습니다: ${outPath}`);
  } catch (error) {
    if (error instanceof SelectionError) {
      console.error(`\n실패: ${error.message}`);
      for (const issue of error.issues) console.error(`  - ${issue}`);
      await writeFile(outPath, JSON.stringify({ modelId, attempts: error.attempts, selection: error.selection, issues: error.issues }, null, 2));
      console.error(`마지막 선택과 문제를 저장했습니다: ${outPath}`);
      process.exit(1);
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
