import type PptxGenJS from "pptxgenjs";

import type { MetricsSlide } from "@/lib/plan/schema";

import { allDatasets, headerLabel, type RenderContext, sourceFooter } from "../context";
import { addFrame, addRule } from "../frame";
import { bigNumberRuns, boxOptions, estimateWidth, fitSize } from "../text";
import { COLORS } from "../theme";
import { addCommentary } from "./commentary";

// 기준 PPT 4쪽 카드 위치 (2 × 2)
const CARD_W = 2.92;
const CARD_H = 2.29;
const CARD_POS = [
  { x: 0.63, y: 1.98 },
  { x: 3.75, y: 1.98 },
  { x: 0.63, y: 4.48 },
  { x: 3.75, y: 4.48 },
];

/** 수치 카드 2~4개 + 해설 (기준 PPT 4쪽) */
export function renderMetrics(slide: PptxGenJS.Slide, data: MetricsSlide, ctx: RenderContext) {
  addFrame(slide, {
    headerLabel: headerLabel(ctx, data),
    title: data.title,
    highlight: data.highlight,
    subtitle: data.subtitle,
    footer: sourceFooter(allDatasets(ctx)),
    page: ctx.page,
    total: ctx.total,
  });

  data.cards.forEach((card, i) => {
    const { x, y } = CARD_POS[i];
    slide.addShape("roundRect", {
      x,
      y,
      w: CARD_W,
      h: CARD_H,
      rectRadius: 0.06,
      fill: { color: COLORS.card },
      line: { color: COLORS.line, width: 0.75 },
    });
    // 카드 왼쪽 위 짧은 세로선: 윗줄 빨강, 아랫줄 주황
    addRule(slide, x, y, 0.02, i < 2 ? COLORS.accent : COLORS.accent2, 1.04);
    slide.addText(card.label, boxOptions(x + 0.23, y + 0.27, CARD_W - 0.4, 0.22, {
      fontSize: fitSize(card.label, 9.75, CARD_W - 0.4, 1),
      color: COLORS.muted,
    }));
    // 큰 숫자가 카드 폭을 넘으면 한 단계 줄인다
    const numberSize = estimateWidth(card.value, 54) > CARD_W - 0.3 ? 44 : 54;
    slide.addText(bigNumberRuns(card.value, numberSize, 24), boxOptions(x + 0.13, y + 0.72, CARD_W - 0.2, 0.95));
    slide.addText(card.caption, boxOptions(x + 0.19, y + 1.65, CARD_W - 0.35, 0.45, {
      fontSize: fitSize(card.caption, 9.75, CARD_W - 0.35, 2),
      color: COLORS.sub,
    }));
  });

  addRule(slide, 7.08, 1.98, 0.01, COLORS.line, 4.79);
  addCommentary(slide, { x: 7.28, y: 2.19, w: 5.4, bottom: 6.75 }, data.commentary);
}
