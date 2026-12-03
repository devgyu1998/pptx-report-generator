import type { BundlePreview, ErrorKind, GenerateEvent, TablePreview } from "@/app/api/generate/events";
import type { PipelineStage } from "@/lib/pipeline";
import type { Checklist } from "@/lib/selection/schema";

import { STAGES } from "./format";

export type StepStatus = "todo" | "now" | "done";
export type DoneEvent = Extract<GenerateEvent, { type: "done" }>;

/** 화면이 보여 줄 오류. connection은 스트림이 done·error 없이 끊긴 경우다 (화면 계획 5장) */
export interface RunError {
  kind: ErrorKind | "connection";
  stage: PipelineStage | null;
  message: string;
  issues: string[];
}

/** 생성 한 번의 진행 상황. SSE 이벤트를 받은 만큼 채운다 */
export interface RunState {
  topic: string;
  modelLabel: string;
  fileCount: number;
  startedAt: number;
  /** 끝나거나 멈춘 시각. 경과 시간을 여기서 멈춘다 */
  endedAt: number | null;
  stopped: boolean;
  steps: Record<PipelineStage, StepStatus>;
  /** 단계마다 마지막으로 끝난 LLM 시도 */
  lastAttempt: Partial<Record<PipelineStage, { attempt: number; issueCount: number }>>;
  tables: TablePreview[] | null;
  selection: { bundles: BundlePreview[]; checklist: Checklist } | null;
  error: RunError | null;
  done: DoneEvent | null;
}

export type RunAction =
  | { type: "start"; topic: string; modelLabel: string; fileCount: number; at: number }
  | { type: "event"; event: GenerateEvent; at: number }
  | { type: "stop"; at: number }
  | { type: "fail"; error: RunError; at: number };

export function runReducer(state: RunState | null, action: RunAction): RunState | null {
  if (action.type === "start") {
    return {
      topic: action.topic,
      modelLabel: action.modelLabel,
      fileCount: action.fileCount,
      startedAt: action.at,
      endedAt: null,
      stopped: false,
      steps: Object.fromEntries(STAGES.map((s) => [s, "todo"])) as Record<PipelineStage, StepStatus>,
      lastAttempt: {},
      tables: null,
      selection: null,
      error: null,
      done: null,
    };
  }
  // 이미 끝났거나 멈춘 뒤에 늦게 온 것은 무시한다
  if (!state || state.endedAt !== null) return state;

  if (action.type === "stop") return { ...state, stopped: true, endedAt: action.at };
  if (action.type === "fail") return { ...state, error: action.error, endedAt: action.at };

  const { event } = action;
  switch (event.type) {
    case "progress":
      return { ...state, steps: { ...state.steps, [event.stage]: event.status === "start" ? "now" : "done" } };
    case "attempt":
      return {
        ...state,
        lastAttempt: { ...state.lastAttempt, [event.stage]: { attempt: event.attempt, issueCount: event.issueCount } },
      };
    case "structure":
      return { ...state, tables: event.tables };
    case "selection":
      return { ...state, selection: { bundles: event.bundles, checklist: event.checklist } };
    case "error":
      return {
        ...state,
        error: { kind: event.kind, stage: event.stage, message: event.message, issues: event.issues },
        endedAt: action.at,
      };
    case "done":
      return { ...state, done: event, endedAt: action.at };
  }
}
