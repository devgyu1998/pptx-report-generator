import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadEnvFile } from "node:process";

import { getAvailableModels, getDefaultModelId } from "@/lib/llm/models";

// 실제 LLM 테스트 (npm run test:e2e) 설정. 비용과 시간이 들어 npm test와 나눈다.
// 키는 프로젝트의 .env에서 읽는다 (이미 있는 환경 변수가 먼저다). 키가 하나도 없으면 테스트를 건너뛴다

if (existsSync(".env")) loadEnvFile(".env");

/** 시험할 모델: E2E_MODEL, 없으면 키가 있는 기본 모델. 키가 없으면 null */
export const E2E_MODEL: string | null = process.env.E2E_MODEL?.trim() || getDefaultModelId(getAvailableModels());

/** describe 옵션: 키가 없으면 이유와 함께 건너뛴다 */
export const e2eOptions = { skip: E2E_MODEL ? false : "LLM API 키가 없어 건너뜀 (.env 또는 환경 변수)" };

/** 실제 LLM 호출이 여러 번 이어지므로 테스트 하나에 넉넉한 시간을 준다 */
export const E2E_TIMEOUT_MS = 15 * 60 * 1000;

/**
 * E2E_OUT_DIR가 있으면 만든 PPTX를 <폴더>/<모델>/<이름>.pptx로 남긴다 (모델별 결과를 눈으로 비교할 때).
 * 없으면 아무것도 남기지 않는다. 검사보다 먼저 저장해서, 검사에 걸린 결과도 열어 볼 수 있게 한다
 */
export function saveE2eOutput(name: string, pptx: Buffer): void {
  const root = process.env.E2E_OUT_DIR?.trim();
  if (!root || !E2E_MODEL) return;
  const dir = path.join(root, E2E_MODEL);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${name}.pptx`), pptx);
}
