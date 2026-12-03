import { connection } from "next/server";

import { getAvailableModels, getDefaultModelId } from "@/lib/llm/models";

/** 키가 등록된 모델 목록과 처음 골라 둘 모델 (설계서 2장 1번: 모델 선택) */
export async function GET() {
  // 키는 실행 환경의 환경 변수로 정해지므로, 빌드 때 목록을 굳히지 않고 요청마다 읽는다
  await connection();
  const models = getAvailableModels().map(({ id, label, tier }) => ({ id, label, tier }));
  return Response.json({ models, defaultModelId: getDefaultModelId(models) });
}
