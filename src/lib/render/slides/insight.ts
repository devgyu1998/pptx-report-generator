import type PptxGenJS from "pptxgenjs";

import type { InsightSlide } from "@/lib/plan/schema";

import { allDatasets, headerLabel, type RenderContext, sourceFooter } from "../context";
import { addFrame, addRule } from "../frame";
import { boxOptions, fitSize } from "../text";
import { COLORS, CONTENT_W } from "../theme";
import { bodyRuns } from "./commentary";

/**
 * 시사점: 관찰 → 제안 (설계서 5.3). 기준 PPT에는 없어서 해설·강조 박스 스타일을 응용한다 (설계서 6.1).
 */
export function renderInsight(slide: PptxGenJS.Slide, data: InsightSlide, ctx: RenderContext) {
  addFrame(slide, {
    headerLabel: headerLabel(ctx, data),
    title: data.title,
    highlight: data.highlight,
    subtitle: data.subtitle,
    footer: sourceFooter(allDatasets(ctx)),
    page: ctx.page,
    total: ctx.total,
  });

  const gap = 0.2;
  const top = 1.98;
  const available = 6.85 - top;
  const n = data.items.length;
  const cardH = Math.min(2.2, (available - gap * (n - 1)) / n);
  const x = 0.63;
  const colW = 5.25;
  const leftX = x + 0.35;
  const arrowX = leftX + colW + 0.1;
  const rightX = arrowX + 0.6;

  data.items.forEach((item, i) => {
    const y = top + i * (cardH + gap);
    slide.addShape("rect", {
      x,
      y,
      w: CONTENT_W,
      h: cardH,
      fill: { color: COLORS.card },
      line: { color: COLORS.line, width: 0.75 },
    });
    addRule(slide, x, y, 0.02, COLORS.accent, cardH);

    const textH = cardH - 0.7;
    const maxLines = Math.max(1, Math.floor(textH / 0.27));
    slide.addText("관찰", boxOptions(leftX, y + 0.25, 2, 0.18, { fontSize: 8.25, color: COLORS.accent }));
    slide.addText(bodyRuns([item.observation], fitSize(item.observation, 12, colW, maxLines)), boxOptions(leftX, y + 0.52, colW, textH, {
      lineSpacingMultiple: 1.25,
    }));

    slide.addText("→", boxOptions(arrowX, y + cardH / 2 - 0.2, 0.4, 0.4, {
      fontSize: 18,
      color: COLORS.muted,
      align: "center",
    }));

    slide.addText("제안", boxOptions(rightX, y + 0.25, 2, 0.18, { fontSize: 8.25, color: COLORS.accent2 }));
    slide.addText(item.proposal, boxOptions(rightX, y + 0.52, colW, textH, {
      fontSize: fitSize(item.proposal, 12, colW, maxLines),
      color: COLORS.text,
      bold: true,
      lineSpacingMultiple: 1.25,
    }));
  });
}
