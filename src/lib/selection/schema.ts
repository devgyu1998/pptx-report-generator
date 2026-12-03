import { z } from "zod";

// 데이터 선택은 LLM이 정해진 JSON으로 답한다 (설계서 4.4, 9장).
// LLM은 정리된 표에서 쓸 줄·항목·시점을 고르기만 하고, 숫자는 옮겨 적지 않는다. 확인과 계산은 코드가 한다.
// 구조 설명과 같은 이유로 선택 칸은 생략(optional) 대신 null을 쓴다.

/**
 * 주제가 지정한 차트 종류. "막대"처럼 방향을 말하지 않으면 anyBar(세로·가로 모두 통과),
 * "세로 막대"·"가로 막대"처럼 방향을 말하면 column·bar다
 */
export const requestedChartKindSchema = z.enum(["line", "anyBar", "column", "bar", "doughnut", "dumbbell", "bubble"]);

/**
 * 체크리스트: 주제 원문에서 뽑은 요청 조건 (설계서 5.4).
 * 데이터 선택 직후(기간·항목·개수)와 구성안 검증(차트·질문·시사점·장수)에서 같은 체크리스트를 확인한다.
 * 묶음에 걸리는 조건은 어느 묶음에 적용하는지 bundle에 묶음 id를 적는다.
 */
export const checklistSchema = z.object({
  /** 기간: 그 묶음에 들어가야 할 시점 이름들 (정리된 표의 시점 이름 그대로) */
  periods: z.array(z.object({ bundle: z.string(), periods: z.array(z.string()).min(1), text: z.string() })),
  /** 항목: 그 묶음에 들어가야 할 항목 name들 */
  items: z.array(z.object({ bundle: z.string(), items: z.array(z.string()).min(1), text: z.string() })),
  /** 범위 (지역 등): 주제에 적힌 범위. 개수가 있으면 counts에도 적는다 */
  scopes: z.array(z.object({ bundle: z.string(), text: z.string() })),
  /** 개수: 그 묶음에 들어가야 할 줄 수 */
  counts: z.array(z.object({ bundle: z.string(), count: z.number().int().min(1), text: z.string() })),
  /** 요청한 차트. kind는 주제가 종류를 지정했을 때만 적는다 (설계서 6.3) */
  charts: z.array(z.object({ bundle: z.string(), kind: requestedChartKindSchema.nullable(), text: z.string() })),
  /** 답해야 할 질문 */
  questions: z.array(z.string()),
  /** 시사점 개수. 주제에 없으면 null */
  insightCount: z.number().int().min(1).nullable(),
  /** 장수(표지 포함). 주제에 없으면 null */
  slideCount: z.number().int().min(1).nullable(),
});

/** 데이터 묶음: 용도 하나에 쓸 줄·항목·시점. 묶음 하나는 정리된 표 하나에서 고른다 (설계서 4.4) */
export const bundleSchema = z.object({
  /** 묶음 id (예: "b1") */
  id: z.string(),
  /** 용도 (예: "전국 연도별 추이") */
  purpose: z.string(),
  /** 정리된 표 id (예: "t1") */
  table: z.string(),
  /** 고른 줄 id들 (예: "r5"). 합계 확인용 줄은 넣지 않는다 */
  rows: z.array(z.string()).min(1),
  /** 항목 name들 */
  items: z.array(z.string()).min(1),
  /** 시점 이름들. 시점이 없는 표는 [""] */
  periods: z.array(z.string()).min(1),
  /**
   * 주제가 요구한 비교 범위. 줄이 하나면 null.
   * all = 주제가 어떤 전체를 빠짐없이 비교하라고 함(예: 17개 시도), subset = 주제가 이름을 들어 일부만 비교하라고 함(예: 서울과 부산).
   * 고른 줄이 아니라 주제를 보고 답하게 해서, 줄을 잘못 골라도 범위 답이 따라 바뀌지 않게 한다
   */
  coverage: z.enum(["all", "subset"]).nullable(),
  /** coverage가 all일 때 고른 줄들의 합계가 적힌 줄 id (예: 전국). subset이거나 줄이 하나면 null */
  totalRow: z.string().nullable(),
  /** coverage가 all인데 표에 합계 줄이 없어 totalRow가 null이면 그 이유. 그 밖에는 null */
  totalMissingReason: z.string().nullable(),
  /** 고른 이유 */
  reason: z.string(),
});

/**
 * 필요한 추가 계산 (설계서 5.1). 3-3에서는 종류와 대상만 정하고, 계산은 fact 계산(④)에서 한다.
 * sum = 고른 줄의 합계, share = 합계에서 각 줄이 차지하는 비중, combinedRatio = 분자 합 ÷ 분모 합으로 다시 계산한 비율
 */
export const extraCalculationSchema = z.object({
  bundle: z.string(),
  item: z.string(),
  kind: z.enum(["sum", "share", "combinedRatio"]),
  reason: z.string(),
});

/** 데이터 선택 결과. 만들 수 없으면 unavailable에 이유와 부족한 것을 적는다 (설계서 4.4, 10장) */
export const selectionSchema = z.object({
  checklist: checklistSchema,
  bundles: z.array(bundleSchema),
  extraCalculations: z.array(extraCalculationSchema),
  unavailable: z.object({ reason: z.string(), missing: z.array(z.string()) }).nullable(),
});

export type Checklist = z.infer<typeof checklistSchema>;
export type Bundle = z.infer<typeof bundleSchema>;
export type ExtraCalculation = z.infer<typeof extraCalculationSchema>;
export type Selection = z.infer<typeof selectionSchema>;
