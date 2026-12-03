import type { PipelineStage } from "@/lib/pipeline";

// 화면 여러 곳에서 같은 모양으로 보여 줄 글을 만든다

export const STAGES: readonly PipelineStage[] = ["read", "structure", "selection", "facts", "plan", "render"];

export const STAGE_LABELS: Record<PipelineStage, string> = {
  read: "파일 읽기",
  structure: "구조 파악",
  selection: "데이터 선택",
  facts: "계산",
  plan: "구성안 작성·검증",
  render: "PPTX 만들기",
};

/** LLM을 부르는 단계. 이 단계만 몇 번째 시도인지 보여 준다 */
export const LLM_STAGES: ReadonlySet<PipelineStage> = new Set(["structure", "selection", "plan"]);

export function formatBytes(bytes: number): string {
  // 빈 파일이 아니면 1KB보다 작아도 0KB로 보이지 않게 올린다
  if (bytes === 0) return "0KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10}MB`;
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes}분 ${seconds}초` : `${seconds}초`;
}

/**
 * 시점 목록을 "처음~끝 (N개)"로 줄인다. 시점 이름은 원본 그대로 쓴다 (화면 계획 8장).
 * 시점이 없는 표는 [""]이므로 null을 돌려 화면에서 숨긴다
 */
export function formatPeriods(periods: readonly string[]): string | null {
  const named = periods.filter((p) => p !== "");
  if (named.length === 0) return null;
  if (named.length === 1) return named[0];
  return `${named[0]}~${named[named.length - 1]} (${named.length}개)`;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
}
