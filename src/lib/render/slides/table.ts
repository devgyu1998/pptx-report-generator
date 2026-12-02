import type PptxGenJS from "pptxgenjs";

import type { TableSlide } from "@/lib/plan/schema";

import { formatValue } from "../chart";
import { datasetOf, headerLabel, type RenderContext, sourceFooter } from "../context";
import { addFrame } from "../frame";
import { COLORS, CONTENT_W, FONTS } from "../theme";
import { addKeyMessage } from "./commentary";

/**
 * 표 + 핵심 메시지. 기준 PPT에는 없어서 같은 색·글꼴로 만든다 (설계서 6.1).
 * 셀 단위로 고칠 수 있는 PPT 표로 넣는다 (설계서 7.1).
 */
export function renderTable(slide: PptxGenJS.Slide, data: TableSlide, ctx: RenderContext) {
  const dataset = datasetOf(ctx, data.dataset);
  addFrame(slide, {
    headerLabel: headerLabel(ctx, data),
    title: data.title,
    highlight: data.highlight,
    subtitle: data.subtitle,
    unit: dataset.unit,
    footer: sourceFooter([dataset]),
    page: ctx.page,
    total: ctx.total,
  });

  const border = (color: string): PptxGenJS.BorderProps => ({ type: "solid", color, pt: 0.75 });
  const none: PptxGenJS.BorderProps = { type: "none" };
  const cellBase: PptxGenJS.TableCellProps = {
    fontFace: FONTS.body,
    fontSize: 10.5,
    color: COLORS.sub,
    valign: "middle",
    margin: [0, 0.08, 0, 0.08],
    border: [none, none, border(COLORS.line), none],
  };

  const header: PptxGenJS.TableRow = [
    { text: dataset.item, options: { ...cellBase, bold: true, fontSize: 9.75, color: COLORS.muted, fill: { color: COLORS.card } } },
    ...dataset.series.map((s) => ({
      text: s.name,
      options: { ...cellBase, bold: true, fontSize: 9.75, color: COLORS.muted, align: "right" as const, fill: { color: COLORS.card } },
    })),
  ];
  const rows: PptxGenJS.TableRow[] = dataset.categories.map((category, r) => {
    const highlighted = category === data.highlightRow;
    const color = highlighted ? COLORS.accent : COLORS.sub;
    return [
      { text: category, options: { ...cellBase, color: highlighted ? COLORS.text : COLORS.sub, bold: highlighted } },
      ...dataset.series.map((s) => ({
        text: formatValue(s.values[r], dataset.decimals),
        options: { ...cellBase, color, bold: highlighted, fontFace: FONTS.number, align: "right" as const },
      })),
    ];
  });

  // 본문 영역(1.98~6.4) 안에 모든 줄이 들어가도록 줄 높이를 정한다
  const rowH = Math.min(0.36, 4.4 / (rows.length + 1));
  const firstColW = Math.min(4, CONTENT_W * 0.35);
  const otherW = (CONTENT_W - firstColW) / Math.max(1, dataset.series.length);
  slide.addTable([header, ...rows], {
    x: 0.63,
    y: 1.98,
    w: CONTENT_W,
    colW: [firstColW, ...dataset.series.map(() => otherW)],
    rowH,
    fontSize: rowH < 0.26 ? 9 : 10.5,
  });

  addKeyMessage(slide, data.keyMessage);
}
