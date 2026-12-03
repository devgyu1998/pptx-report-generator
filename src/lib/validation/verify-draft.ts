import type { FactSet } from "@/lib/facts/schema";
import type { Draft } from "@/lib/plan/draft-schema";
import type { RenderInput } from "@/lib/render/input";
import type { Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

import { checkDraft } from "./check-draft";
import { checkText } from "./check-text";
import { FillError, fillPlan } from "./fill-plan";

/** 구성안 초안 하나를 검사한 결과. 문제가 없을 때만 input이 있다 */
export interface DraftVerification {
  issues: string[];
  warnings: string[];
  input: RenderInput | null;
}

/**
 * 초안 검사(⑥-1) → 채우기 → 최종 문장 검사(⑥-2)를 한다 (설계서 6.4).
 * 초안 검사에 걸려도 채울 수 있으면 채워서 문장·글자 폭까지 함께 본다. 문제를 한 번에 알려야 재시도 한 번에 함께 고친다
 * (글자 넘침이 마지막 시도에서야 드러나는 일을 막음). 없는 fact·묶음처럼 채울 수 없으면 채우기가 FillError를 내고,
 * 그때는 초안 문제와 채우기 문제만 알린다
 */
export async function verifyDraft(options: {
  draft: Draft;
  selection: Selection;
  tables: TidyTable[];
  facts: FactSet;
  sources: Record<string, string>;
  generatedAt: string;
  topic: string;
}): Promise<DraftVerification> {
  const { draft, selection, tables, facts, sources, generatedAt, topic } = options;
  const draftIssues = checkDraft({ draft, selection, tables, facts });
  try {
    const filled = fillPlan({ draft, selection, tables, facts, sources, generatedAt });
    const text = await checkText({ input: filled.input, texts: filled.texts, facts, draft, selection, tables, topic });
    const issues = [...new Set([...draftIssues, ...text.issues])];
    return { issues, warnings: [...filled.warnings, ...text.warnings], input: issues.length === 0 ? filled.input : null };
  } catch (error) {
    if (!(error instanceof FillError)) throw error;
    return { issues: [...new Set([...draftIssues, ...error.issues])], warnings: [], input: null };
  }
}
