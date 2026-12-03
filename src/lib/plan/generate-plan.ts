import { generateText, type LanguageModel, type ModelMessage, NoObjectGeneratedError, Output } from "ai";
import { z } from "zod";

import type { FactSet } from "@/lib/facts/schema";
import { getLanguageModel, MODELS } from "@/lib/llm/models";
import type { RenderInput } from "@/lib/render/input";
import type { Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";
import { verifyDraft } from "@/lib/validation/verify-draft";

import { type Draft, type DraftResponse, draftResponseSchema, fromDraftResponse } from "./draft-schema";
import { buildPlanFeedback, buildPlanPrompt, PLAN_INSTRUCTIONS } from "./prompt";

// 설계서 10장: 구성안 검증에 걸리면 문제를 지적해서 재시도하고, 최대 3회 뒤에도 실패하면 렌더링하지 않는다
const MAX_ATTEMPTS = 3;
// 설계서 9장: 출력 토큰 상한. 주제 5개 × 모델 2개로 잰 최대값은 claude-haiku-5-5 13,611 (생각 토큰 약 1만 포함),
// gpt-6-luna 4,157이었다. 생각 토큰은 들쭉날쭉해서 최대값의 1.5배 남짓으로 둔다
const MAX_OUTPUT_TOKENS = 24_000;

// Anthropic 구조화 출력은 스키마를 문법으로 컴파일하는데, 구성안 형식은 칸이 많아 "문법이 너무 크다"며 거절된다
// (문자열 칸 80개만으로도 거절됨을 확인). 그래서 Anthropic에는 스키마를 지시문에 넣고 JSON 글로 받아 zod로 검사하고,
// 형식이 틀리면 어느 칸이 틀렸는지 알려 재시도한다 (설계서 10장). OpenAI·Google은 구조화 출력을 그대로 쓴다
const JSON_TEXT_INSTRUCTIONS = [
  PLAN_INSTRUCTIONS,
  "## 답 형식",
  "구성안을 JSON 객체 하나로 답합니다. 코드 블록 표시나 설명 글을 붙이지 않습니다.",
  "아래는 답의 모양을 정한 JSON 스키마입니다. 스키마를 되풀이하지 말고, 이 모양을 따르는 실제 값을 답합니다. 답의 맨 위 칸은 report, sections, slides, rowLabels, answers입니다.",
  JSON.stringify(z.toJSONSchema(draftResponseSchema, { io: "input" })),
].join("\n\n");

/** 구성안 한 번의 기록. 화면 진행 표시와 사용량 측정에 쓴다 */
export interface PlanAttempt {
  attempt: number;
  issues: string[];
  inputTokens: number | undefined;
  outputTokens: number | undefined;
}

/** 재시도해도 검증을 통과하지 못했을 때 낸다 (설계서 10장: 렌더링하지 않고 실패 항목을 알린다) */
export class PlanError extends Error {
  constructor(
    message: string,
    readonly issues: string[],
    readonly draft: Draft | null,
    readonly attempts: PlanAttempt[],
  ) {
    super(message);
    this.name = "PlanError";
  }
}

/**
 * LLM이 구성안 초안을 쓰고, 코드가 검사(⑥-1) → 채우기 → 최종 문장 검사(⑥-2)를 한다 (설계서 3장 ⑤⑥).
 * 통과하면 숫자가 채워진 렌더러 입력을 돌려준다.
 */
export async function generatePlan(options: {
  topic: string;
  audience: string | null;
  selection: Selection;
  tables: TidyTable[];
  facts: FactSet;
  sources: Record<string, string>;
  generatedAt: string;
  modelId: string;
  /** 화면에서 중단하거나 연결이 끊기면 LLM 호출을 멈춘다 */
  abortSignal?: AbortSignal;
  onAttempt?: (attempt: PlanAttempt) => void;
}): Promise<{ draft: Draft; input: RenderInput; warnings: string[]; attempts: PlanAttempt[] }> {
  const { topic, audience, selection, tables, facts, sources, generatedAt, modelId, abortSignal, onAttempt } = options;
  const model = getLanguageModel(modelId);
  const jsonText = MODELS.find((m) => m.id === modelId)?.provider === "anthropic";
  const messages: ModelMessage[] = [{ role: "user", content: buildPlanPrompt({ topic, audience, selection, tables, facts }) }];
  const attempts: PlanAttempt[] = [];
  let lastDraft: Draft | null = null;
  let lastIssues: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let reply: DraftResponse | null = null;
    let raw: string | null = null;
    let draft: Draft | null = null;
    let issues: string[] = [];
    let result: { input: RenderInput; warnings: string[] } | null = null;
    let usage: { inputTokens: number | undefined; outputTokens: number | undefined } = { inputTokens: undefined, outputTokens: undefined };
    try {
      const response = await requestDraft(model, jsonText, messages, abortSignal);
      usage = response.usage;
      reply = response.reply;
      raw = response.raw;
      if (reply) ({ draft, issues } = fromDraftResponse(reply));
      else issues = response.issues;
      if (draft) {
        const verified = await verifyDraft({ draft, selection, tables, facts, sources, generatedAt, topic });
        issues = verified.issues;
        if (verified.input) result = { input: verified.input, warnings: verified.warnings };
      }
    } catch (error) {
      // 형식이 맞지 않는 응답(잘린 응답 포함)은 재시도한다 (설계서 9장)
      if (NoObjectGeneratedError.isInstance(error)) {
        usage = { inputTokens: error.usage?.inputTokens, outputTokens: error.usage?.outputTokens };
        issues = ["응답이 정해진 JSON 형식에 맞지 않았습니다. 형식에 맞춰 구성안 전체를 다시 답하세요."];
      } else {
        throw error;
      }
    }

    const record = { attempt, issues, ...usage };
    attempts.push(record);
    onAttempt?.(record);

    if (draft && result && issues.length === 0) return { draft, input: result.input, warnings: result.warnings, attempts };
    if (draft) lastDraft = draft;
    lastIssues = issues;
    messages.push(
      // 형식이 틀린 답도 그대로 돌려줘야 무엇을 고칠지 안다
      { role: "assistant", content: reply ? JSON.stringify(reply) : (raw ?? "(형식 오류)") },
      { role: "user", content: buildPlanFeedback(issues) },
    );
  }

  throw new PlanError(
    `구성안을 ${MAX_ATTEMPTS}번 받았지만 검증을 통과하지 못해 PPT를 만들지 않았습니다. 아래 내용을 확인해 주세요.`,
    lastIssues,
    lastDraft,
    attempts,
  );
}

type Usage = { inputTokens: number | undefined; outputTokens: number | undefined };

/** 구성안 응답 한 번. 형식이 틀리면 reply 없이 문제를 돌려준다 */
async function requestDraft(model: LanguageModel, jsonText: boolean, messages: ModelMessage[], abortSignal: AbortSignal | undefined): Promise<{ reply: DraftResponse | null; raw: string | null; issues: string[]; usage: Usage }> {
  if (!jsonText) {
    const response = await generateText({
      model,
      instructions: PLAN_INSTRUCTIONS,
      messages,
      output: Output.object({ schema: draftResponseSchema }),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      abortSignal,
    });
    return { reply: response.output, raw: null, issues: [], usage: { inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens } };
  }
  const response = await generateText({ model, instructions: JSON_TEXT_INSTRUCTIONS, messages, maxOutputTokens: MAX_OUTPUT_TOKENS, abortSignal });
  const usage = { inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens };
  if (response.finishReason === "length") {
    return { reply: null, raw: null, issues: ["응답이 길이 한도에서 잘렸습니다. 글을 더 짧게 써서 구성안 전체를 다시 답하세요."], usage };
  }
  const text = response.text;
  let value: unknown;
  try {
    value = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    return { reply: null, raw: text, issues: ["응답이 JSON이 아니었습니다. 정해진 형식의 JSON 객체 하나만 다시 답하세요."], usage };
  }
  // 지시문의 스키마를 그대로 되풀이한 답 (Haiku에서 확인)
  if (value && typeof value === "object" && ("$schema" in value || "properties" in value)) {
    return { reply: null, raw: text, issues: ["JSON 스키마를 그대로 답했습니다. 스키마가 아니라 그 모양을 따르는 구성안 값(report, sections, slides, rowLabels, answers)을 답하세요."], usage };
  }
  const parsed = draftResponseSchema.safeParse(value);
  if (parsed.success) return { reply: parsed.data, raw: text, issues: [], usage };
  // 값은 넣지 않고 칸 위치와 이유만 알린다
  const issues = parsed.error.issues.slice(0, 20).map((e) => `형식: ${e.path.join(".") || "전체"} 칸 - ${e.message}`);
  return { reply: null, raw: text, issues, usage };
}
