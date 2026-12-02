import type PptxGenJS from "pptxgenjs";

import type { SummarySlide } from "@/lib/plan/schema";

import { allDatasets, headerLabel, type RenderContext, sourceFooter } from "../context";
import { addFrame, addRule } from "../frame";
import { boxOptions, fitSize, numberFontRuns } from "../text";
import { COLORS, CONTENT_W, FONTS } from "../theme";

/** 요약: 핵심 수치 3개 + 도입 문단 (기준 PPT 2쪽) */
export function renderSummary(slide: PptxGenJS.Slide, data: SummarySlide, ctx: RenderContext) {
  addFrame(slide, {
    headerLabel: headerLabel(ctx, data),
    title: data.title,
    highlight: data.highlight,
    subtitle: data.subtitle,
    footer: sourceFooter(allDatasets(ctx)),
    page: ctx.page,
    total: ctx.total,
  });

  // 기준 PPT의 큰 따옴표 장식
  slide.addText("“", boxOptions(0.5, 1.75, 1.2, 1.4, {
    fontSize: 90,
    fontFace: FONTS.number,
    color: COLORS.accent,
  }));
  slide.addText(data.heading, boxOptions(1.64, 2.23, 11.0, 0.5, {
    fontSize: fitSize(data.heading, 22.5, 11.0, 1),
    bold: true,
    color: COLORS.text,
  }));

  const xs = [0.61, 4.67, 8.74];
  data.metrics.forEach((metric, i) => {
    const x = xs[i];
    slide.addText(
      numberFontRuns(metric.value, { fontSize: fitSize(metric.value, 48, 3.9, 1), bold: true, color: COLORS.accent }),
      boxOptions(x - 0.05, 2.98, 3.9, 0.85),
    );
    slide.addText(metric.caption, boxOptions(x, 3.83, 3.8, 0.23, {
      fontSize: fitSize(metric.caption, 10.5, 3.8, 1),
      color: COLORS.muted,
    }));
    addRule(slide, x + 0.02, 4.22, 3.33);
  });

  const introSize = fitSize(data.intro, 12, CONTENT_W, 5);
  slide.addText(
    data.intro.map((line) => ({ text: line, options: { breakLine: true } })),
    boxOptions(0.61, 4.75, CONTENT_W, 1.9, {
      fontSize: introSize,
      color: COLORS.sub,
      lineSpacingMultiple: 1.25,
      paraSpaceAfter: 2,
    }),
  );
}
