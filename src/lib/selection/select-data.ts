import { generateText, type ModelMessage, NoObjectGeneratedError, Output } from "ai";

import { getLanguageModel } from "@/lib/llm/models";
import type { TidyTable } from "@/lib/structure/schema";

import { checkSelection, normalizeRowIds, type TotalCheck } from "./check-selection";
import { buildSelectionFeedback, buildSelectionPrompt, SELECTION_INSTRUCTIONS } from "./prompt";
import { type Selection, selectionSchema } from "./schema";

// 설계서 10장: 데이터 선택 오류는 피드백 후 재시도하고, 계속 맞지 않으면 멈춘다
const MAX_ATTEMPTS = 3;
// TODO: 출력 토큰 상한은 실제 사용량을 재 보고 정한다 (plan.md 4단계, 설계서 9장). 지금은 넉넉한 임시 값이다
const MAX_OUTPUT_TOKENS = 16_000;
// TODO: 보내는 표의 크기 기준(토큰)은 5종 실측 후 사용자와 정한다 (plan.md 3단계, 설계서 4.4·미정 사항 3).
// 정하기 전까지는 크기로 멈추지 않는다

/** 데이터 선택 한 번의 기록. 화면 진행 표시와 사용량 측정에 쓴다 */
export interface SelectionAttempt {
  attempt: number;
  issues: string[];
  inputTokens: number | undefined;
  outputTokens: number | undefined;
}

/** 데이터 선택을 끝낼 수 없을 때 낸다: 만들 수 없다고 답했거나, 재시도해도 확인을 통과하지 못했을 때 (설계서 10장) */
export class SelectionError extends Error {
  constructor(
    message: string,
    readonly issues: string[],
    readonly selection: Selection | null,
    readonly attempts: SelectionAttempt[],
  ) {
    super(message);
    this.name = "SelectionError";
  }
}

/**
 * LLM이 주제에 맞는 데이터를 고르고, 코드가 정리된 표의 값으로 확인한다 (설계서 3장 ③, 4.4).
 * 확인에 걸리면 이유를 붙여 다시 받는다.
 */
export async function selectData(options: {
  topic: string;
  audience: string | null;
  tables: TidyTable[];
  modelId: string;
  /** 화면에서 중단하거나 연결이 끊기면 LLM 호출을 멈춘다 */
  abortSignal?: AbortSignal;
  onAttempt?: (attempt: SelectionAttempt) => void;
}): Promise<{ selection: Selection; totalChecks: TotalCheck[]; attempts: SelectionAttempt[] }> {
  const { topic, audience, tables, modelId, abortSignal, onAttempt } = options;
  const model = getLanguageModel(modelId);
  const messages: ModelMessage[] = [{ role: "user", content: buildSelectionPrompt({ topic, audience, tables }) }];
  const attempts: SelectionAttempt[] = [];
  let lastSelection: Selection | null = null;
  let lastIssues: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let selection: Selection | null = null;
    let issues: string[];
    let totalChecks: TotalCheck[] = [];
    let usage: { inputTokens: number | undefined; outputTokens: number | undefined } = {
      inputTokens: undefined,
      outputTokens: undefined,
    };
    try {
      const result = await generateText({
        model,
        instructions: SELECTION_INSTRUCTIONS,
        messages,
        output: Output.object({ schema: selectionSchema }),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        abortSignal,
      });
      selection = result.output;
      usage = { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens };
      if (selection.unavailable) {
        // 설계서 10장: 요청 조건에 답할 데이터가 부족하면 멈추고 부족한 것을 알린다
        const reasons = [selection.unavailable.reason, ...selection.unavailable.missing.map((m) => `부족한 것: ${m}`)];
        const record = { attempt, issues: reasons, ...usage };
        attempts.push(record);
        onAttempt?.(record);
        throw new SelectionError("주제에 답할 데이터가 부족해 보고서를 만들 수 없습니다.", reasons, selection, attempts);
      }
      normalizeRowIds(selection);
      ({ issues, totalChecks } = checkSelection(selection, tables));
    } catch (error) {
      // 형식이 맞지 않는 응답(잘린 응답 포함)은 재시도한다 (설계서 9장). 그 밖의 오류는 그대로 올린다
      if (!NoObjectGeneratedError.isInstance(error)) throw error;
      usage = { inputTokens: error.usage?.inputTokens, outputTokens: error.usage?.outputTokens };
      issues = ["응답이 정해진 JSON 형식에 맞지 않았습니다. 형식에 맞춰 데이터 선택 전체를 다시 답하세요."];
    }

    const record = { attempt, issues, ...usage };
    attempts.push(record);
    onAttempt?.(record);

    if (selection && issues.length === 0) return { selection, totalChecks, attempts };
    if (selection) lastSelection = selection;
    lastIssues = issues;
    messages.push(
      { role: "assistant", content: selection ? JSON.stringify(selection) : "(형식 오류)" },
      { role: "user", content: buildSelectionFeedback(issues) },
    );
  }

  throw new SelectionError(
    `데이터 선택을 ${MAX_ATTEMPTS}번 받았지만 확인을 통과하지 못했습니다. 아래 내용을 확인해 주세요.`,
    lastIssues,
    lastSelection,
    attempts,
  );
}
