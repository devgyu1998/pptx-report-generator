import { generateText, type ModelMessage, NoObjectGeneratedError, Output } from "ai";

import { getLanguageModel } from "@/lib/llm/models";
import type { RawFile } from "@/lib/read/types";

import { buildTables } from "./build-tables";
import { buildFeedbackPrompt, buildStructurePrompt, STRUCTURE_INSTRUCTIONS } from "./prompt";
import { type Structure, structureSchema, type TidyTable } from "./schema";

// 설계서 10장: 구조 설명이 맞지 않으면 피드백 후 재시도하고, 계속 실패하면 멈춘다
const MAX_ATTEMPTS = 3;
// TODO: 출력 토큰 상한은 실제 사용량을 재 보고 정한다 (plan.md 4단계, 설계서 9장). 지금은 넉넉한 임시 값이다
const MAX_OUTPUT_TOKENS = 16_000;

/** 구조 파악 한 번의 기록. 화면 진행 표시와 사용량 측정에 쓴다 */
export interface StructureAttempt {
  attempt: number;
  issues: string[];
  inputTokens: number | undefined;
  outputTokens: number | undefined;
}

/** 재시도해도 구조 설명이 파일과 맞지 않을 때 낸다. 마지막 설명은 사용자가 고쳐서 다시 보낼 수 있다 (설계서 8장) */
export class StructureError extends Error {
  constructor(
    message: string,
    readonly issues: string[],
    readonly structure: Structure | null,
    readonly attempts: StructureAttempt[],
  ) {
    super(message);
    this.name = "StructureError";
  }
}

/**
 * LLM이 표 읽는 법을 설명하고, 코드가 파일 전체를 정리·확인한다 (설계서 3장 ②, 4.2).
 * 확인에 걸리면 문제를 알려 주고 다시 받는다.
 */
export async function describeStructure(options: {
  files: RawFile[];
  modelId: string;
  /** 화면에서 중단하거나 연결이 끊기면 LLM 호출을 멈춘다 */
  abortSignal?: AbortSignal;
  onAttempt?: (attempt: StructureAttempt) => void;
}): Promise<{ structure: Structure; tables: TidyTable[]; attempts: StructureAttempt[] }> {
  const { files, modelId, abortSignal, onAttempt } = options;
  const model = getLanguageModel(modelId);
  const messages: ModelMessage[] = [{ role: "user", content: buildStructurePrompt(files) }];
  const attempts: StructureAttempt[] = [];
  let lastStructure: Structure | null = null;
  let lastIssues: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let structure: Structure | null = null;
    let issues: string[];
    let usage: { inputTokens: number | undefined; outputTokens: number | undefined } = {
      inputTokens: undefined,
      outputTokens: undefined,
    };
    try {
      const result = await generateText({
        model,
        instructions: STRUCTURE_INSTRUCTIONS,
        messages,
        output: Output.object({ schema: structureSchema }),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        abortSignal,
      });
      structure = result.output;
      usage = { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens };
      const built = buildTables(files, structure);
      if (built.stops.length > 0) {
        // 파일 쪽 문제라 구조 설명을 다시 받아도 풀리지 않는다. 바로 멈추고 알린다
        const record = { attempt, issues: built.stops, ...usage };
        attempts.push(record);
        onAttempt?.(record);
        throw new StructureError("파일 내용 때문에 더 진행할 수 없습니다. 아래 내용을 확인해 주세요.", built.stops, structure, attempts);
      }
      issues = built.issues;
    } catch (error) {
      // 형식이 맞지 않는 응답(잘린 응답 포함)은 재시도한다 (설계서 9장). 키·연결 오류는 그대로 올린다
      if (!NoObjectGeneratedError.isInstance(error)) throw error;
      usage = { inputTokens: error.usage?.inputTokens, outputTokens: error.usage?.outputTokens };
      issues = ["응답이 정해진 JSON 형식에 맞지 않았습니다. 형식에 맞춰 구조 설명 전체를 다시 답하세요."];
    }

    const record = { attempt, issues, ...usage };
    attempts.push(record);
    onAttempt?.(record);

    if (structure && issues.length === 0) {
      return { structure, tables: buildTables(files, structure).tables, attempts };
    }
    if (structure) lastStructure = structure;
    lastIssues = issues;
    messages.push(
      { role: "assistant", content: structure ? JSON.stringify(structure) : "(형식 오류)" },
      { role: "user", content: buildFeedbackPrompt(issues) },
    );
  }

  throw new StructureError(
    `표 구조를 ${MAX_ATTEMPTS}번 설명받았지만 파일과 맞지 않습니다. 파일 내용을 확인해 다시 만들어 주세요.`,
    lastIssues,
    lastStructure,
    attempts,
  );
}
