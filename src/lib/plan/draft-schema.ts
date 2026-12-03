import { z } from "zod";

import { chartKindSchema, sectionSchema } from "./schema";

// 구성안 초안: LLM이 답하는 형식 (설계서 3장 ⑤).
// 렌더러 구성안(schema.ts)과 같은 슬라이드 종류·칸을 쓰되, 두 가지가 다르다.
// 1) 주장을 담는 글 칸은 문장마다 근거 fact를 함께 받는다 (설계서 5.3: 근거는 문장 단위)
// 2) 차트·표는 숫자 대신 데이터 묶음 + 항목 + 줄 ID로 지정하고, 값은 코드가 채운다 (설계서 6.2)
// 렌더러 형식은 바꾸지 않고, 채우기(validation/fill-plan.ts)가 렌더러 형식으로 바꾼다.
// 선택 칸은 null 대신 빈 글자("")·빈 목록으로 받는다. Anthropic 구조화 출력은 null·유니온 칸을 16개까지만 받는데,
// 슬라이드 종류마다 강조·차트 칸이 있어 null로 두면 이 한도를 넘는다.

const textSchema = z.string().trim().min(1);
/** 없으면 빈 글자 */
const optionalTextSchema = z.string().trim();

/**
 * 문장 하나와 그 근거. 숫자는 text 안에 {fact:id}(부호가 필요하면 {fact:id:signed})로만 쓴다 (설계서 5.2).
 * 연결 문장처럼 근거가 필요 없으면 facts는 빈 목록이다.
 */
export const sentenceSchema = z.object({
  text: textSchema,
  facts: z.array(z.string()),
});

// 발표자 노트는 여러 문장이라 문장 목록으로 받는다 (설계서 6.2: 노트도 본문과 같은 근거 규칙)
const notesSchema = z.array(sentenceSchema).min(1);

const draftReportSchema = z.object({
  /** 보고서 종류. 이름표라 근거가 필요 없다 (예: "통계 브리핑") */
  kind: textSchema,
  title: sentenceSchema,
  subtitle: sentenceSchema,
});

const slideBaseSchema = z.object({
  title: sentenceSchema,
  /** 제목 중 강조색으로 칠할 부분. 채운 제목 안에 그대로 있어야 한다. {fact:id}를 써도 된다. 없으면 빈 글자 */
  highlight: optionalTextSchema,
  /** 무엇을 보여 주는지 설명하는 이름표 (예: "전국 일반가구 중 1인 가구 비중") */
  subtitle: textSchema,
  notes: notesSchema,
});

const sectionSlideBaseSchema = slideBaseSchema.extend({
  /** 목차 항목 id */
  section: textSchema,
});

const commentarySchema = z.object({
  label: textSchema,
  heading: sentenceSchema,
  body: z.array(sentenceSchema).min(1),
});

/** 차트 지정: 묶음 + 항목. 값·이름·단위·출처는 코드가 채운다 */
const chartSpecSchema = z.object({
  kind: chartKindSchema,
  /** 데이터 묶음 id */
  bundle: textSchema,
  /** 그릴 항목 name. 버블이면 빈 글자 */
  item: optionalTextSchema,
  /** 버블만: 가로·세로·크기에 쓸 항목 name 3개를 이 순서로. 그 밖에는 빈 목록 */
  bubbleItems: z.array(textSchema),
  /** 강조할 줄 id (예: "r2"). 없으면 빈 글자. 두 시점 묶은 막대에는 쓰지 않는다 */
  highlightRow: optionalTextSchema,
});

const rightChartKindSchema = z.enum(["line", "column", "bar", "doughnut"]);

const coverSlideSchema = z.object({
  type: z.literal("cover"),
  keyNumbers: z.array(sentenceSchema).min(1).max(3),
  notes: notesSchema,
});

const summarySlideSchema = slideBaseSchema.extend({
  type: z.literal("summary"),
  heading: sentenceSchema,
  metrics: z.array(z.object({ value: sentenceSchema, caption: textSchema })).length(3),
  intro: z.array(sentenceSchema).min(1).max(3),
});

const tocSlideSchema = slideBaseSchema.extend({
  type: z.literal("toc"),
});

const metricsSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("metrics"),
  cards: z.array(z.object({ label: textSchema, value: sentenceSchema, caption: textSchema })).min(2).max(4),
  commentary: commentarySchema,
});

const rightChartSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("chart"),
  layout: z.literal("right"),
  chart: chartSpecSchema.extend({ kind: rightChartKindSchema }),
  commentary: commentarySchema.extend({ value: sentenceSchema }),
});

const fullChartSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("chart"),
  layout: z.literal("full"),
  chart: chartSpecSchema,
  keyMessage: sentenceSchema,
});

const donutChartSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("chart"),
  layout: z.literal("donut"),
  chart: chartSpecSchema.extend({ kind: z.literal("doughnut") }),
  centerValue: sentenceSchema,
  centerLabel: textSchema,
  listLabel: textSchema,
  keyMessage: sentenceSchema,
});

const tableSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("table"),
  table: z.object({
    bundle: textSchema,
    /** 표도 항목 하나다. 표 렌더러는 단위를 위쪽에 한 번만 쓴다 */
    item: textSchema,
    /** 왼쪽 위 칸(첫 열 머리글). 첫 열에 실제로 들어가는 것 (예: "시도", "연도") */
    header: textSchema,
    /** 강조할 줄 id. 없으면 빈 글자 */
    highlightRow: optionalTextSchema,
  }),
  keyMessage: sentenceSchema,
});

const insightSlideSchema = sectionSlideBaseSchema.extend({
  type: z.literal("insight"),
  // 설계서 5.3: 시사점은 '관찰 → 제안'으로 쓴다
  items: z.array(z.object({ observation: sentenceSchema, proposal: sentenceSchema })).min(1).max(3),
});

export const draftSlideSchema = z.union([
  coverSlideSchema,
  summarySlideSchema,
  tocSlideSchema,
  metricsSlideSchema,
  rightChartSlideSchema,
  fullChartSlideSchema,
  donutChartSlideSchema,
  tableSlideSchema,
  insightSlideSchema,
]);

/** 구성안 초안 */
export const draftSchema = z.object({
  report: draftReportSchema,
  sections: z.array(sectionSchema).min(1).max(8),
  slides: z.array(draftSlideSchema).min(1),
  /**
   * 차트·표에 쓰는 줄 이름. 원본 경로(예: "서울특별시 > 소계 > 소계")의 끝을 그대로 쓰면 "소계"가 찍히므로 LLM이 정한다.
   * 이름은 원본 경로의 마디 하나이거나 여러 마디를 이은 것이어야 한다
   */
  rowLabels: z.array(z.object({ bundle: textSchema, row: textSchema, label: textSchema })),
  /** 체크리스트 질문마다 답한 슬라이드 번호(표지가 1번)와 답이 되는 fact (설계서 5.4) */
  answers: z.array(z.object({ question: textSchema, slide: z.number().int().min(1), facts: z.array(z.string()) })),
});

export type Sentence = z.infer<typeof sentenceSchema>;
export type DraftSlide = z.infer<typeof draftSlideSchema>;
export type Draft = z.infer<typeof draftSchema>;
export type DraftChartSpec = z.infer<typeof chartSpecSchema>;

// ── LLM 응답 형식 ──
// 위의 슬라이드 9종 유니온을 그대로 구조화 출력에 쓰면 Anthropic이 "문법이 너무 크다"며 거절하고(객체 58개),
// OpenAI는 첫 갈래(cover)로 몰아 쓰는 일이 있었다. 그래서 LLM에는 공통 칸 + 종류별 블록 하나(나머지는 null) 형식으로 받고,
// 코드가 위 초안 형식으로 바꾼다(fromDraftResponse). null 칸은 10개로 Anthropic 한도(16개) 안이다.

const responseHeaderSchema = z.object({
  title: sentenceSchema,
  /** 제목 중 강조색으로 칠할 부분. 없으면 빈 글자 */
  highlight: optionalTextSchema,
  subtitle: textSchema,
});

const responseSlideSchema = z.object({
  type: z.enum(["cover", "summary", "toc", "metrics", "chart", "table", "insight"]),
  /** 내용 슬라이드의 목차 항목 id. 표지·요약·목차는 빈 글자 */
  section: optionalTextSchema,
  /** 제목·강조·부제. 표지만 null */
  header: responseHeaderSchema.nullable(),
  notes: notesSchema,
  // 아래 블록은 type과 같은 이름 하나만 채우고 나머지는 null
  cover: z.object({ keyNumbers: coverSlideSchema.shape.keyNumbers }).nullable(),
  summary: summarySlideSchema.pick({ heading: true, metrics: true, intro: true }).nullable(),
  metrics: metricsSlideSchema.pick({ cards: true, commentary: true }).nullable(),
  chart: z
    .object({
      layout: z.enum(["right", "full", "donut"]),
      spec: chartSpecSchema,
      /** layout "right"만. 그 밖에는 null */
      commentary: rightChartSlideSchema.shape.commentary.nullable(),
      /** layout "full"·"donut"만. "right"면 null */
      keyMessage: sentenceSchema.nullable(),
      /** layout "donut"만. 그 밖에는 null */
      donut: donutChartSlideSchema.pick({ centerValue: true, centerLabel: true, listLabel: true }).nullable(),
    })
    .nullable(),
  table: z.object({ spec: tableSlideSchema.shape.table, keyMessage: sentenceSchema }).nullable(),
  insight: insightSlideSchema.pick({ items: true }).nullable(),
});

/** 구성안 LLM이 답하는 형식. fromDraftResponse로 초안 형식으로 바꿔 쓴다 */
export const draftResponseSchema = draftSchema.extend({ slides: z.array(responseSlideSchema).min(1) });

export type DraftResponse = z.infer<typeof draftResponseSchema>;
type ResponseSlide = z.infer<typeof responseSlideSchema>;

/**
 * LLM 응답을 초안 형식으로 바꾼다. type에 맞는 블록이 없거나 칸이 빠졌으면 문제로 돌려줘서 재시도하게 한다 (설계서 10장).
 * 문제가 하나라도 있으면 draft는 null이다
 */
export function fromDraftResponse(response: DraftResponse): { draft: Draft | null; issues: string[] } {
  const issues: string[] = [];
  const slides: DraftSlide[] = [];
  response.slides.forEach((s, i) => {
    const at = `${i + 1}번째 슬라이드(${s.type})`;
    const candidate = toCandidate(s);
    if (typeof candidate === "string") {
      issues.push(`${at}: ${candidate}`);
      return;
    }
    const parsed = draftSlideSchema.safeParse(candidate);
    if (parsed.success) slides.push(parsed.data);
    else issues.push(`${at}: 칸이 형식에 맞지 않음 (${parsed.error.issues.map((e) => e.path.join(".") || "슬라이드").join(", ")})`);
  });
  if (issues.length > 0) return { draft: null, issues };
  return { draft: { ...response, slides }, issues };
}

function toCandidate(s: ResponseSlide): Record<string, unknown> | string {
  const needs = (block: unknown, name: string) => (block === null ? `type이 ${s.type}이면 ${name} 블록을 채워야 함` : null);
  if (s.type === "cover") return needs(s.cover, "cover") ?? { type: "cover", keyNumbers: s.cover!.keyNumbers, notes: s.notes };
  if (!s.header) return "표지가 아니면 header(제목·강조·부제)를 채워야 함";
  const base = { ...s.header, notes: s.notes };
  const section = s.section ? { section: s.section } : {};
  switch (s.type) {
    case "summary":
      return needs(s.summary, "summary") ?? { type: "summary", ...base, ...s.summary };
    case "toc":
      return { type: "toc", ...base };
    case "metrics":
      return needs(s.metrics, "metrics") ?? { type: "metrics", ...base, ...section, ...s.metrics };
    case "table":
      return needs(s.table, "table") ?? { type: "table", ...base, ...section, table: s.table!.spec, keyMessage: s.table!.keyMessage };
    case "insight":
      return needs(s.insight, "insight") ?? { type: "insight", ...base, ...section, ...s.insight };
    case "chart": {
      const c = s.chart;
      if (!c) return "type이 chart이면 chart 블록을 채워야 함";
      const head = { type: "chart", layout: c.layout, ...base, ...section, chart: c.spec };
      if (c.layout === "right") return c.commentary ? { ...head, commentary: c.commentary } : "layout이 right이면 commentary를 채워야 함";
      if (!c.keyMessage) return `layout이 ${c.layout}이면 keyMessage를 채워야 함`;
      if (c.layout === "full") return { ...head, keyMessage: c.keyMessage };
      return c.donut ? { ...head, ...c.donut, keyMessage: c.keyMessage } : "layout이 donut이면 donut 블록(centerValue, centerLabel, listLabel)을 채워야 함";
    }
  }
}
