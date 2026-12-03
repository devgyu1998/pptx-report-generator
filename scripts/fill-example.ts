// 저장한 구조·선택 결과와 손으로 쓴 구성안 초안으로 PPTX를 만든다 (LLM 없이 채우기·검증·렌더링 확인용). LLM은 부르지 않는다.
// 구성안 생성과 같은 검사(verifyDraft: 초안 검사 → 채우기 → 최종 문장 검사)를 한 뒤 렌더링한다.
// 사용법: npm run fill:example -- <구조 JSON> <선택 JSON> <초안 JSON> <출처 JSON> <주제 TXT> <출력 PPTX> [렌더러 입력 JSON]
// 출처 JSON은 { "파일 이름": "출처 글" } 모양이다 (설계서 2장 3번: 파일마다 출처 입력).
// 데이터 내용은 출력하지 않고 개수·경고만 출력한다 (AGENTS.md 7장)
import { readFile, writeFile } from "node:fs/promises";

import { computeFacts } from "@/lib/facts/compute-facts";
import { draftSchema } from "@/lib/plan/draft-schema";
import { renderPptx } from "@/lib/render/render-pptx";
import { checkSelection, normalizeRowIds } from "@/lib/selection/check-selection";
import { selectionSchema } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";
import { verifyDraft } from "@/lib/validation/verify-draft";

async function main() {
  const [structurePath, selectionPath, draftPath, sourcesPath, topicPath, outPath, inputOutPath] = process.argv.slice(2);
  if (!structurePath || !selectionPath || !draftPath || !sourcesPath || !topicPath || !outPath) {
    console.error("사용법: npm run fill:example -- <구조 JSON> <선택 JSON> <초안 JSON> <출처 JSON> <주제 TXT> <출력 PPTX> [렌더러 입력 JSON]");
    process.exit(1);
  }
  const tables = JSON.parse(await readFile(structurePath, "utf8")).tables as TidyTable[];
  const selection = selectionSchema.parse(JSON.parse(await readFile(selectionPath, "utf8")).selection);
  const draft = draftSchema.parse(JSON.parse(await readFile(draftPath, "utf8")));
  const sources = JSON.parse(await readFile(sourcesPath, "utf8")) as Record<string, string>;
  const topic = (await readFile(topicPath, "utf8")).trim();

  normalizeRowIds(selection);
  const { issues } = checkSelection(selection, tables);
  if (issues.length > 0) {
    console.error("데이터 선택이 확인을 통과하지 못했습니다:");
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exit(1);
  }
  const facts = computeFacts(selection, tables);

  const { issues: draftIssues, warnings, input } = await verifyDraft({
    draft,
    selection,
    tables,
    facts,
    sources,
    generatedAt: new Date().toISOString().slice(0, 10),
    topic,
  });
  for (const warning of warnings) console.log(`경고: ${warning.replace(/"[^"]*"/g, "\"…\"")}`);
  if (!input) fail("구성안 검사", draftIssues);
  const pptx = await renderPptx(input);
  await writeFile(outPath, pptx);
  if (inputOutPath) await writeFile(inputOutPath, JSON.stringify(input, null, 2));
  console.log(`슬라이드 ${input.plan.slides.length}장, 데이터 묶음 ${Object.keys(input.datasets).length}개`);
  console.log(`만들었습니다: ${outPath}`);
}

// 검사 문제에는 채운 문장(데이터 값)이 들어 있어서, 따옴표 안의 글은 지우고 위치와 규칙만 출력한다 (AGENTS.md 7장)
function fail(stage: string, issues: string[]): never {
  console.error(`${stage} 실패 ${issues.length}개:`);
  for (const issue of issues) console.error(`  - ${issue.replace(/"[^"]*"/g, "\"…\"")}`);
  process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
