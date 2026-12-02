import { z } from "zod";

// 설계서 5.2: LLM은 숫자를 {fact:id}로 쓰고, 검증을 통과하면 실제 값으로 바뀐다.
// 이 형식은 숫자가 채워지기 전과 후에 같은 모양을 쓴다. 글 칸은 모두 문자열이다.
const textSchema = z.string().trim().min(1);

/** 보고서 전체 정보. 제목과 부제는 표지와 하단 줄(데이터가 없는 슬라이드)에 쓴다. */
export const reportSchema = z.object({
  /** 보고서 종류. 표지 머리말에 날짜와 함께 쓴다 (예: "통계 브리핑") */
  kind: textSchema,
  title: textSchema,
  subtitle: textSchema,
});

/** 목차 항목. 슬라이드는 section id로 자기가 속한 항목을 가리킨다 (설계서 6.1). */
export const sectionSchema = z.object({
  id: textSchema,
  title: textSchema,
  description: textSchema,
});

// 표지를 뺀 슬라이드의 공통 칸 (설계서 6.2)
const slideBaseSchema = z.object({
  title: textSchema,
  /** 제목 중 강조색으로 칠할 부분. 제목 안에 그대로 들어 있어야 한다 */
  highlight: textSchema.optional(),
  subtitle: textSchema,
  notes: textSchema,
});

const sectionSlideBaseSchema = slideBaseSchema.extend({
  section: textSchema,
});

const commentarySchema = z.object({
  label: textSchema,
  heading: textSchema,
  body: z.array(textSchema).min(1),
});

export const coverSlideSchema = z.object({
  type: z.literal("cover"),
  keyNumbers: z.array(textSchema).min(1).max(3),
  notes: textSchema,
});

export const summarySlideSchema = slideBaseSchema.extend({
  type: z.literal("summary"),
  heading: textSchema,
  metrics: z
    .array(z.object({ value: textSchema, caption: textSchema }))
    .length(3),
  intro: z.array(textSchema).min(1).max(3),
});

export const tocSlideSchema = slideBaseSchema.extend({
  type: z.literal("toc"),
});

export const metricsSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("metrics"),
  cards: z
    .array(z.object({ label: textSchema, value: textSchema, caption: textSchema }))
    .min(2)
    .max(4),
  commentary: commentarySchema,
});

/**
 * 차트 종류. 추이·비교·구성비 fact에 맞는 차트를 고른다.
 * dumbbell = 두 시점 비교(기준 PPT 6쪽), bubble = 버블(7쪽)은 전체 폭형에만 쓴다.
 */
export const chartKindSchema = z.enum(["line", "column", "bar", "doughnut", "dumbbell", "bubble"]);

// 오른쪽 해설형에 쓰는 차트 종류 (두 시점 비교·버블은 넓은 자리가 필요해 뺀다)
const rightChartKindSchema = z.enum(["line", "column", "bar", "doughnut"]);

const chartSpecSchema = z.object({
  kind: chartKindSchema,
  /** 데이터 묶음 id. 차트 값은 숫자 대신 데이터 묶음에서 가져온다 (설계서 6.2) */
  dataset: textSchema,
  /** 강조색으로 칠할 항목 이름 (설계서 7.3) */
  highlight: textSchema.optional(),
});

// 배치는 기준 PPT에서 그 차트가 놓인 모양을 따른다
const rightChartSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("chart"),
  layout: z.literal("right"),
  chart: chartSpecSchema.extend({ kind: rightChartKindSchema }),
  commentary: commentarySchema.extend({ value: textSchema }),
});

const fullChartSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("chart"),
  layout: z.literal("full"),
  chart: chartSpecSchema,
  keyMessage: textSchema,
});

const donutChartSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("chart"),
  layout: z.literal("donut"),
  chart: chartSpecSchema.extend({ kind: z.literal("doughnut") }),
  centerValue: textSchema,
  centerLabel: textSchema,
  listLabel: textSchema,
  keyMessage: textSchema,
});

export const chartSlideSchema = z.discriminatedUnion("layout", [
  rightChartSlideSchema,
  fullChartSlideSchema,
  donutChartSlideSchema,
]);

export const tableSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("table"),
  dataset: textSchema,
  /** 강조할 줄의 항목 이름 */
  highlightRow: textSchema.optional(),
  keyMessage: textSchema,
});

export const insightSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("insight"),
  // 설계서 5.3: 시사점은 '관찰 → 제안'으로 쓴다
  items: z
    .array(z.object({ observation: textSchema, proposal: textSchema }))
    .min(1)
    .max(3),
});

export const slideSchema = z.union([
  coverSlideSchema,
  summarySlideSchema,
  tocSlideSchema,
  metricsSlideSchema,
  chartSlideSchema,
  tableSlideSchema,
  insightSlideSchema,
]);

/** 구성안: 보고서 정보, 목차 항목, 슬라이드 목록 */
export const planSchema = z.object({
  report: reportSchema,
  sections: z.array(sectionSchema).min(1).max(8),
  slides: z.array(slideSchema).min(1),
});

export type Report = z.infer<typeof reportSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type CoverSlide = z.infer<typeof coverSlideSchema>;
export type SummarySlide = z.infer<typeof summarySlideSchema>;
export type TocSlide = z.infer<typeof tocSlideSchema>;
export type MetricsSlide = z.infer<typeof metricsSlideSchema>;
export type ChartKind = z.infer<typeof chartKindSchema>;
export type ChartSlide = z.infer<typeof chartSlideSchema>;
export type TableSlide = z.infer<typeof tableSlideSchema>;
export type InsightSlide = z.infer<typeof insightSlideSchema>;
export type Slide = z.infer<typeof slideSchema>;
export type Plan = z.infer<typeof planSchema>;
