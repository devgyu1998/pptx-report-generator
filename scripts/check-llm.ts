// 키가 등록된 모델마다 짧은 호출을 보내 연결을 확인한다 (plan.md 2단계 확인용)
// 사용법: npm run llm:check
// 3~4단계처럼 정해진 JSON(Output.object + zod)으로 받아, 형식 출력이 되는지도 함께 본다.
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

import { generateText, Output } from "ai";
import { z } from "zod";

import { getLanguageModel, hasProviderKey, MODELS } from "@/lib/llm/models";

const checkSchema = z.object({
  greeting: z.string().min(1),
  regions: z.array(z.string().min(1)).length(3),
});

// 확인용 호출이라 넉넉히 둔다. 실제 단계별 상한은 3~4단계에서 사용량을 재 보고 정한다 (설계서 9장)
const MAX_OUTPUT_TOKENS = 2048;
const TIMEOUT_MS = 60_000;

// 제공사 오류 메시지에 키 일부가 섞여 나올 수 있어 가린다 (AGENTS.md 7장: 키를 로그에 남기지 않는다)
function redactKeys(message: string): string {
  return message.replace(/\b(sk-[\w-]{4,}|AIza[\w-]{10,})/g, "[가림]");
}

async function main() {
  // tsx는 .env를 자동으로 읽지 않는다 (Next.js 서버는 자동으로 읽는다)
  if (existsSync(".env")) {
    loadEnvFile(".env");
  }

  let called = 0;
  let failed = 0;
  for (const model of MODELS) {
    if (!hasProviderKey(model.provider)) {
      console.log(`- 건너뜀  ${model.label} (${model.id}): 키 없음`);
      continue;
    }
    called += 1;
    const started = Date.now();
    try {
      const { output, usage } = await generateText({
        model: getLanguageModel(model.id),
        output: Output.object({ schema: checkSchema }),
        prompt: "greeting에는 한국어 인사말 한 문장을, regions에는 한국의 광역시 이름 세 개를 넣어 주세요.",
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeout: TIMEOUT_MS,
        maxRetries: 1,
      });
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(
        `✓ 성공    ${model.label} (${model.id}): ${seconds}초, 입력 ${usage.inputTokens ?? "?"} / 출력 ${usage.outputTokens ?? "?"} 토큰 → ${output.regions.join(", ")}`,
      );
    } catch (error: unknown) {
      failed += 1;
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      console.log(`✗ 실패    ${model.label} (${model.id}): ${redactKeys(message)}`);
    }
  }

  if (called === 0) {
    console.error("\n등록된 API 키가 없습니다. .env.example을 보고 .env에 키를 넣어 주세요.");
    process.exit(1);
  }
  console.log(`\n호출 ${called}개 중 성공 ${called - failed}개, 실패 ${failed}개`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? redactKeys(error.message) : error);
  process.exit(1);
});
