import { z } from "zod";

import { planSchema } from "@/lib/plan/schema";

/**
 * 데이터 묶음: 차트와 표에 들어가는 값.
 * 1단계에서는 손으로 쓰고, 3단계부터는 데이터 선택(③) 결과로 코드가 만든다.
 */
export const datasetSchema = z
  .object({
    item: z.string().trim().min(1),
    /** 부제 끝에 붙는 단위 (설계서 6.2) */
    unit: z.string().trim().min(1),
    /** 하단 출처 (설계서 6.1) */
    source: z.string().trim().min(1),
    /** 값 표시 자릿수 (차트 값 레이블, 표) */
    decimals: z.number().int().min(0).max(4),
    categories: z.array(z.string().trim().min(1)).min(1),
    series: z
      .array(
        z.object({
          name: z.string().trim().min(1),
          values: z.array(z.number()),
          /** 시리즈마다 단위가 다를 때(버블의 가로·세로·크기) 쓴다. 없으면 데이터 묶음 단위를 쓴다 */
          unit: z.string().trim().min(1).optional(),
        }),
      )
      .min(1),
  })
  .refine(
    (d) => d.series.every((s) => s.values.length === d.categories.length),
    { message: "시리즈 값 개수가 항목 개수와 같아야 합니다" },
  );

/** 렌더러 입력: 숫자가 채워진 구성안 + 데이터 묶음 + 생성일 */
export const renderInputSchema = z
  .object({
    plan: planSchema,
    datasets: z.record(z.string(), datasetSchema),
    /** 표지 머리말에 쓰는 생성일 (ISO 날짜) */
    generatedAt: z.iso.date(),
  })
  .superRefine((input, ctx) => {
    const { plan, datasets } = input;
    const sectionIds = new Set(plan.sections.map((s) => s.id));
    plan.slides.forEach((slide, i) => {
      if ("section" in slide && !sectionIds.has(slide.section)) {
        ctx.addIssue({ code: "custom", message: `${i + 1}번째 슬라이드: 없는 목차 항목 "${slide.section}"` });
      }
      if ("highlight" in slide && slide.highlight && !slide.title.includes(slide.highlight)) {
        ctx.addIssue({ code: "custom", message: `${i + 1}번째 슬라이드: 강조할 부분이 제목에 없음` });
      }
      const datasetId = slide.type === "chart" ? slide.chart.dataset : slide.type === "table" ? slide.dataset : null;
      if (datasetId && !datasets[datasetId]) {
        ctx.addIssue({ code: "custom", message: `${i + 1}번째 슬라이드: 없는 데이터 묶음 "${datasetId}"` });
      }
      // 차트 모양마다 필요한 시리즈 수: 두 시점 비교는 2개(시작·끝), 버블은 3개(가로·세로·크기), 도넛은 1개
      if (slide.type === "chart" && datasets[slide.chart.dataset]) {
        const need = { dumbbell: 2, bubble: 3, doughnut: 1 } as const;
        const kind = slide.chart.kind;
        const count = datasets[slide.chart.dataset].series.length;
        if (kind in need && count !== need[kind as keyof typeof need]) {
          ctx.addIssue({
            code: "custom",
            message: `${i + 1}번째 슬라이드: ${kind} 차트는 시리즈가 ${need[kind as keyof typeof need]}개여야 함 (지금 ${count}개)`,
          });
        }
      }
    });
  });

export type Dataset = z.infer<typeof datasetSchema>;
export type RenderInput = z.infer<typeof renderInputSchema>;
