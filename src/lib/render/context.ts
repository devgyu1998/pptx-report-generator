import type { Slide } from "@/lib/plan/schema";

import type { Dataset, RenderInput } from "./input";

/** 슬라이드를 그릴 때 필요한 보고서 공통 정보 */
export interface RenderContext {
  input: RenderInput;
  /** 이 슬라이드의 쪽 번호 (1부터) */
  page: number;
  total: number;
}

/** 목차 항목 순서 (1부터). 머리말 "1부 · …"와 목차 로마 숫자에 쓴다 */
export function sectionNumber(ctx: RenderContext, sectionId: string): number {
  return ctx.input.plan.sections.findIndex((s) => s.id === sectionId) + 1;
}

/** 머리말 구분 이름: 요약·목차는 고정, 나머지는 목차 항목 (예: "1부 · 전국 추이") */
export function headerLabel(ctx: RenderContext, slide: Slide): string {
  if (slide.type === "summary") return "요약";
  if (slide.type === "toc") return "목차";
  if (!("section" in slide)) return "";
  const section = ctx.input.plan.sections.find((s) => s.id === slide.section);
  return `${sectionNumber(ctx, slide.section)}부 · ${section?.title ?? ""}`;
}

/** 데이터가 없는 슬라이드의 하단 줄: 보고서 제목 · 보고서 종류 (기준 PPT 2·3쪽) */
export function reportFooter(ctx: RenderContext): string {
  const { title, kind } = ctx.input.plan.report;
  return `${title} · ${kind}`;
}

/** 출처 목록 (중복 제거, 입력 순서 유지) */
export function sourcesOf(datasets: Dataset[]): string[] {
  return [...new Set(datasets.map((d) => d.source))];
}

/** 데이터 슬라이드의 하단 줄: 출처 (설계서 6.1) */
export function sourceFooter(datasets: Dataset[]): string {
  return `출처: ${sourcesOf(datasets).join(" · ")}`;
}

export function allDatasets(ctx: RenderContext): Dataset[] {
  return Object.values(ctx.input.datasets);
}

export function datasetOf(ctx: RenderContext, id: string): Dataset {
  const dataset = ctx.input.datasets[id];
  // 입력 검사(renderInputSchema)에서 이미 확인했으므로 여기서 없으면 코드 오류다
  if (!dataset) throw new Error(`데이터 묶음 "${id}"이 없습니다`);
  return dataset;
}
