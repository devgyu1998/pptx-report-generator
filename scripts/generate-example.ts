// 주제와 원본 파일만으로 처음부터 끝까지 PPTX를 만든다 (설계서 11.3 범용성 확인용)
// 사용법: npm run generate:example -- <모델 ID> <주제 TXT> <출처 JSON> <출력 PPTX> <파일> [파일 ...]
// 출처 JSON은 { "파일 이름": "출처 글" } 모양이다. 결과 JSON(<출력 PPTX>.json)에 구성안 초안·시도 기록·경고를 저장한다.
// 화면에는 단계·시도·문제 수만 출력하고, 문제 글의 따옴표 안(데이터 값)은 지운다 (AGENTS.md 7장)
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvFile } from "node:process";

import { runPipeline } from "@/lib/pipeline";
import type { PlanAttempt } from "@/lib/plan/generate-plan";
import { PlanError } from "@/lib/plan/generate-plan";

const STAGE_LABEL = { read: "읽기", structure: "구조 파악", selection: "데이터 선택", facts: "계산", plan: "구성안", render: "렌더링" } as const;
const hide = (text: string) => text.replace(/"[^"]*"/g, "\"…\"");

async function main() {
  const [modelId, topicPath, sourcesPath, outPath, ...filePaths] = process.argv.slice(2);
  if (!modelId || !topicPath || !sourcesPath || !outPath || filePaths.length === 0) {
    console.error("사용법: npm run generate:example -- <모델 ID> <주제 TXT> <출처 JSON> <출력 PPTX> <파일> [파일 ...]");
    process.exit(1);
  }
  if (existsSync(".env")) loadEnvFile(".env");
  const topic = (await readFile(topicPath, "utf8")).trim();
  const sources = JSON.parse(await readFile(sourcesPath, "utf8")) as Record<string, string>;
  const files = await Promise.all(filePaths.map(async (p) => ({ name: path.basename(p), data: new Uint8Array(await readFile(p)) })));

  const started = Date.now();
  const planAttempts: PlanAttempt[] = [];
  try {
    const result = await runPipeline({
      topic,
      audience: null,
      files,
      sources,
      modelId,
      generatedAt: new Date().toISOString().slice(0, 10),
      onProgress: (p) => {
        if (p.status === "start") console.log(`${STAGE_LABEL[p.stage]}…`);
        if (p.status === "attempt") {
          const a = p.attempt;
          console.log(`  ${a.attempt}번째 시도: ${a.issues.length === 0 ? "통과" : `문제 ${a.issues.length}개`} (입력 ${a.inputTokens ?? "?"} / 출력 ${a.outputTokens ?? "?"} 토큰)`);
          for (const issue of a.issues) console.log(`    - ${hide(issue)}`);
          if (p.stage === "plan") planAttempts.push(p.attempt);
        }
      },
    });
    await writeFile(outPath, result.pptx);
    await writeFile(`${outPath}.json`, JSON.stringify({ modelId, planAttempts, warnings: result.warnings, selection: result.selection, input: result.input }, null, 2));
    for (const warning of result.warnings) console.log(`경고: ${hide(warning)}`);
    console.log(`걸린 시간 ${((Date.now() - started) / 1000).toFixed(1)}초. 만들었습니다: ${outPath}`);
  } catch (error) {
    if (error instanceof PlanError) {
      await writeFile(`${outPath}.json`, JSON.stringify({ modelId, planAttempts, issues: error.issues, draft: error.draft }, null, 2));
      console.error(`실패: ${error.message}`);
      for (const issue of error.issues) console.error(`  - ${hide(issue)}`);
      process.exit(1);
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
