// 저장한 구조 파악 결과(정리된 표)와 데이터 선택 결과로 fact를 계산한다 (plan.md 3단계 확인용). LLM은 부르지 않는다.
// 사용법: npm run facts:example -- <구조 JSON> <선택 JSON> <결과 JSON>
// 구조 JSON은 structure:example, 선택 JSON은 selection:example의 결과 파일이다.
// fact의 이름·값은 결과 JSON에만 저장하고 화면에는 종류별 개수만 출력한다 (AGENTS.md 7장: 데이터 내용을 로그에 남기지 않는다)
import { readFile, writeFile } from "node:fs/promises";

import { computeFacts } from "@/lib/facts/compute-facts";
import { checkSelection, normalizeRowIds } from "@/lib/selection/check-selection";
import { selectionSchema } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

async function main() {
  const [structurePath, selectionPath, outPath] = process.argv.slice(2);
  if (!structurePath || !selectionPath || !outPath) {
    console.error("사용법: npm run facts:example -- <구조 JSON> <선택 JSON> <결과 JSON>");
    process.exit(1);
  }
  const tables = JSON.parse(await readFile(structurePath, "utf8")).tables as TidyTable[];
  const selection = selectionSchema.parse(JSON.parse(await readFile(selectionPath, "utf8")).selection);

  // fact 계산은 데이터 선택 확인을 통과한 선택만 받는다
  normalizeRowIds(selection);
  const { issues } = checkSelection(selection, tables);
  if (issues.length > 0) {
    console.error("데이터 선택이 확인을 통과하지 못했습니다:");
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exit(1);
  }

  const { facts, notes } = computeFacts(selection, tables);
  for (const bundle of selection.bundles) {
    const mine = facts.filter((f) => f.bundle === bundle.id);
    const kinds = new Map<string, number>();
    for (const f of mine) kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1);
    const empty = mine.filter((f) => f.value === null && f.kind !== "trend").length;
    console.log(`${bundle.id}: 줄 ${bundle.rows.length} × 항목 ${bundle.items.length} × 시점 ${bundle.periods.length} → fact ${mine.length}개${empty > 0 ? ` (계산 못 함 ${empty}개)` : ""}`);
    console.log(`  ${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")}`);
    for (const n of notes.filter((x) => x.bundle === bundle.id)) console.log(`  메모: ${n.note}`);
  }
  await writeFile(outPath, JSON.stringify({ facts, notes }, null, 2));
  console.log(`\n결과를 저장했습니다: ${outPath}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
