import { computeFacts } from "@/lib/facts/compute-facts";
import type { FactSet } from "@/lib/facts/schema";
import { generatePlan, type PlanAttempt } from "@/lib/plan/generate-plan";
import { type FileInput, readFiles } from "@/lib/read/read-files";
import { InputError } from "@/lib/read/types";
import type { RenderInput } from "@/lib/render/input";
import { renderPptx } from "@/lib/render/render-pptx";
import type { TotalCheck } from "@/lib/selection/check-selection";
import type { Selection } from "@/lib/selection/schema";
import { type SelectionAttempt, selectData } from "@/lib/selection/select-data";
import { describeStructure, type StructureAttempt } from "@/lib/structure/describe-structure";
import type { TidyTable } from "@/lib/structure/schema";

/** 처리 단계 (설계서 3장 ①~⑦). 화면 진행 표시에 쓴다 */
export type PipelineStage = "read" | "structure" | "selection" | "facts" | "plan" | "render";

/** 진행 상황 하나. 데이터 내용은 담지 않고 단계·시도·문제 수만 담는다 (AGENTS.md 7장) */
export type PipelineProgress =
  | { stage: PipelineStage; status: "start" | "done" }
  | { stage: "structure"; status: "attempt"; attempt: StructureAttempt }
  | { stage: "selection"; status: "attempt"; attempt: SelectionAttempt }
  | { stage: "plan"; status: "attempt"; attempt: PlanAttempt };

/** 생성 결과 */
export interface PipelineResult {
  pptx: Buffer;
  /** 생성은 했지만 알릴 것 (원인 단정 표현, 0처럼 보이는 값 등) */
  warnings: string[];
  tables: TidyTable[];
  selection: Selection;
  facts: FactSet;
  /** 숫자를 채운 렌더러 입력. 차트 값을 원본과 맞춰 볼 때 쓴다 */
  input: RenderInput;
}

/**
 * 주제와 데이터 파일로 PPTX를 만든다 (설계서 3장 ①~⑦).
 * 각 단계의 오류(InputError, StructureError, SelectionError, PlanError)는 그대로 올려서 화면이 부족한 것을 알리게 한다.
 */
export async function runPipeline(options: {
  topic: string;
  audience: string | null;
  files: FileInput[];
  /** 파일 이름 → 사용자가 입력한 출처 글 (설계서 2장 3번) */
  sources: Record<string, string>;
  modelId: string;
  /** 표지 머리말의 생성일 (ISO 날짜) */
  generatedAt: string;
  /** 화면에서 중단하거나 연결이 끊기면 멈춘다. 멈추면 abortSignal의 이유를 그대로 던진다 */
  abortSignal?: AbortSignal;
  onProgress?: (progress: PipelineProgress) => void;
  /** 설계서 2장: 구조 파악이 끝나면 화면에 구조 미리보기를 보여 준다 */
  onStructure?: (tables: TidyTable[]) => void;
  /** 설계서 2장: 데이터 선택이 끝나면 고른 데이터와 합계 검산 결과를 보여 준다 */
  onSelection?: (selection: Selection, totalChecks: TotalCheck[]) => void;
}): Promise<PipelineResult> {
  const { topic, audience, files, sources, modelId, generatedAt, abortSignal, onProgress, onStructure, onSelection } = options;

  // ① 읽기. 설계서 10장: 출처가 없으면 생성할 수 없다
  onProgress?.({ stage: "read", status: "start" });
  const missing = files.filter((f) => !sources[f.name]?.trim()).map((f) => f.name);
  if (missing.length > 0) throw new InputError(`출처가 입력되지 않은 파일이 있습니다: ${missing.join(", ")}`);
  const raw = readFiles(files);
  onProgress?.({ stage: "read", status: "done" });

  // ② 구조 파악·정리
  abortSignal?.throwIfAborted();
  onProgress?.({ stage: "structure", status: "start" });
  const { tables } = await describeStructure({
    files: raw,
    modelId,
    abortSignal,
    onAttempt: (attempt) => onProgress?.({ stage: "structure", status: "attempt", attempt }),
  });
  onStructure?.(tables);
  onProgress?.({ stage: "structure", status: "done" });

  // ③ 데이터 선택
  abortSignal?.throwIfAborted();
  onProgress?.({ stage: "selection", status: "start" });
  const { selection, totalChecks } = await selectData({
    topic,
    audience,
    tables,
    modelId,
    abortSignal,
    onAttempt: (attempt) => onProgress?.({ stage: "selection", status: "attempt", attempt }),
  });
  onSelection?.(selection, totalChecks);
  onProgress?.({ stage: "selection", status: "done" });

  // ④ 계산
  abortSignal?.throwIfAborted();
  onProgress?.({ stage: "facts", status: "start" });
  const facts = computeFacts(selection, tables);
  onProgress?.({ stage: "facts", status: "done" });

  // ⑤ 구성안 생성 + ⑥ 검증
  abortSignal?.throwIfAborted();
  onProgress?.({ stage: "plan", status: "start" });
  const { input, warnings } = await generatePlan({
    topic,
    audience,
    selection,
    tables,
    facts,
    sources,
    generatedAt,
    modelId,
    abortSignal,
    onAttempt: (attempt) => onProgress?.({ stage: "plan", status: "attempt", attempt }),
  });
  onProgress?.({ stage: "plan", status: "done" });

  // ⑦ 렌더링
  abortSignal?.throwIfAborted();
  onProgress?.({ stage: "render", status: "start" });
  const pptx = await renderPptx(input);
  onProgress?.({ stage: "render", status: "done" });

  return { pptx, warnings, tables, selection, facts, input };
}
