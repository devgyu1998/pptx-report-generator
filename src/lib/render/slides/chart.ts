import type PptxGenJS from "pptxgenjs";

import type { ChartSlide } from "@/lib/plan/schema";

import { addBubbleChart, addDatasetChart, addDumbbellChart, formatValue } from "../chart";
import { datasetOf, headerLabel, type RenderContext, sourceFooter } from "../context";
import { addFrame, addRule } from "../frame";
import { bigNumberRuns, boxOptions, fitSize } from "../text";
import { CHART_GRAYS, COLORS, FONTS } from "../theme";
import { addCommentary, addKeyMessage } from "./commentary";

/**
 * 차트 슬라이드 (기준 PPT 5~8쪽). 배치 3가지:
 * right = 오른쪽 해설형(5쪽), full = 전체 폭형(6·7쪽), donut = 도넛 + 항목 목록형(8쪽).
 * 두 시점 비교와 버블은 전체 폭형에만 쓴다.
 */
export function renderChart(slide: PptxGenJS.Slide, data: ChartSlide, ctx: RenderContext) {
  const dataset = datasetOf(ctx, data.chart.dataset);
  const bubble = data.chart.kind === "bubble";
  addFrame(slide, {
    headerLabel: headerLabel(ctx, data),
    title: data.title,
    highlight: data.highlight,
    subtitle: data.subtitle,
    // 버블은 가로·세로 지표의 단위가 달라서 축 이름에 단위를 쓴다
    unit: bubble ? undefined : dataset.unit,
    footer: sourceFooter([dataset]),
    page: ctx.page,
    total: ctx.total,
  });

  if (data.layout === "right") {
    addDatasetChart(slide, data.chart.kind, dataset, data.chart.highlight, { x: 0.55, y: 1.95, w: 8.6, h: 4.95 });
    addRule(slide, 9.38, 1.98, 0.01, COLORS.line, 4.27);
    addCommentary(slide, { x: 9.57, y: 2.19, w: 3.15, bottom: 6.75 }, data.commentary);
    return;
  }

  if (data.layout === "full") {
    const kind = data.chart.kind;
    // 두 시점 비교는 차트 위에 범례를 따로 그려서 차트를 조금 내린다
    const box = { x: 0.55, y: 2.0, w: 12.2, h: 4.45 };
    if (kind === "bubble") addBubbleChart(slide, dataset, data.chart.highlight, box);
    else if (kind === "dumbbell") addDumbbellChart(slide, dataset, data.chart.highlight, box);
    else addDatasetChart(slide, kind, dataset, data.chart.highlight, { x: 0.55, y: 1.9, w: 12.2, h: 4.55 });
    addKeyMessage(slide, data.keyMessage);
    return;
  }

  // 도넛: 왼쪽 차트 + 가운데 값, 오른쪽 항목 목록
  addDatasetChart(slide, "doughnut", dataset, data.chart.highlight, { x: 1.2, y: 2.05, w: 4.9, h: 4.35 });
  slide.addText(bigNumberRuns(data.centerValue, 27, 14), boxOptions(2.4, 3.7, 2.5, 0.55, { align: "center" }));
  slide.addText(data.centerLabel, boxOptions(2.4, 4.25, 2.5, 0.2, {
    fontSize: 9,
    color: COLORS.muted,
    align: "center",
  }));

  addRule(slide, 6.88, 2.08, 0.01, COLORS.line, 4.0);
  slide.addText(data.listLabel, boxOptions(7.28, 2.19, 3, 0.18, { fontSize: 8.25, color: COLORS.accent }));

  // 목록은 데이터 묶음의 첫 시리즈 값과 구성비를 보여 준다. 구성비는 표시용으로 여기서 계산한다
  const values = dataset.series[0].values;
  const total = values.reduce((a, b) => a + b, 0);
  // 설계서 10장: 요청한 비교 대상은 줄이지 않으므로 항목을 모두 싣고 줄 높이를 줄인다
  const rowH = Math.min(0.84, 3.25 / values.length);
  let grayIndex = 0;
  dataset.categories.forEach((name, i) => {
    const y = 2.6 + i * rowH;
    const color = name === data.chart.highlight ? COLORS.accent : CHART_GRAYS[grayIndex++ % CHART_GRAYS.length];
    addRule(slide, 7.29, y, 0.06, color, 0.42);
    slide.addText(name, boxOptions(7.5, y + 0.12, 3.4, 0.27, {
      fontSize: fitSize(name, 12, 3.4, 1),
      bold: true,
      color: COLORS.text,
    }));
    slide.addText(formatValue(values[i], dataset.decimals), boxOptions(10.6, y + 0.03, 1.7, 0.37, {
      fontSize: 16.5,
      fontFace: FONTS.number,
      bold: true,
      color,
      align: "right",
    }));
    const share = total > 0 ? `${formatValue((values[i] / total) * 100, 1)}%` : "";
    slide.addText(share, boxOptions(10.6, y + 0.36, 1.7, 0.18, {
      fontSize: 8.25,
      color: COLORS.muted,
      align: "right",
    }));
    addRule(slide, 7.29, y + rowH - 0.13, 5.0);
  });

  addKeyMessage(slide, data.keyMessage, 7.28, 5.45, 6.0);
}
