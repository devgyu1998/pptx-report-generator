// 손으로 쓴 렌더러 입력(JSON)으로 PPTX를 만든다 (plan.md 1단계 확인용)
// 사용법: npm run render:example -- <입력 JSON> <출력 PPTX>
import { readFile, writeFile } from "node:fs/promises";

import { renderPptx } from "@/lib/render/render-pptx";

async function main() {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    console.error("사용법: npm run render:example -- <입력 JSON> <출력 PPTX>");
    process.exit(1);
  }
  const input: unknown = JSON.parse(await readFile(inputPath, "utf8"));
  const pptx = await renderPptx(input);
  await writeFile(outputPath, pptx);
  console.log(`만들었습니다: ${outputPath}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
