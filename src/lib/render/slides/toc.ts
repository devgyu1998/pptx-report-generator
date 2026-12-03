import type PptxGenJS from "pptxgenjs";

import type { TocSlide } from "@/lib/plan/schema";

import { headerLabel, type RenderContext, reportFooter } from "../context";
import { addFrame, addRule } from "../frame";
import { boxOptions, fitSize } from "../text";
import { COLORS, FONTS } from "../theme";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

/** 쪽 범위 표기: "04쪽", "04–05쪽" */
function pageRange(pages: number[]): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (pages.length === 0) return "";
  const first = Math.min(...pages);
  const last = Math.max(...pages);
  return first === last ? `${pad(first)}쪽` : `${pad(first)}–${pad(last)}쪽`;
}

/**
 * 목차 (기준 PPT 3쪽): 로마 숫자 + 항목 제목 + 한 줄 설명 + 쪽 번호, 2열.
 * 항목과 쪽 번호는 구성안의 실제 슬라이드에서 만든다 (설계서 6.1).
 */
export function renderToc(slide: PptxGenJS.Slide, data: TocSlide, ctx: RenderContext) {
  addFrame(slide, {
    headerLabel: headerLabel(ctx, data),
    title: data.title,
    highlight: data.highlight,
    subtitle: data.subtitle,
    footer: reportFooter(ctx),
    page: ctx.page,
    total: ctx.total,
    titleSize: 33,
  });

  const { sections, slides } = ctx.input.plan;
  const leftCount = Math.ceil(sections.length / 2);
  const rowStep = sections.length > 6 ? 0.98 : 1.04;

  sections.forEach((section, i) => {
    const left = i < leftCount;
    const row = left ? i : i - leftCount;
    const x = left ? 0.57 : 6.83;
    const y = 2.08 + row * rowStep;
    const pages = slides.flatMap((s, idx) => ("section" in s && s.section === section.id ? [idx + 1] : []));

    // 설계서 7.3: 목차의 로마 숫자는 앞쪽 빨강, 뒤쪽 주황
    slide.addText(ROMAN[i], boxOptions(x, y, 0.8, 0.8, {
      fontSize: 36,
      fontFace: FONTS.number,
      bold: true,
      color: left ? COLORS.accent : COLORS.accent2,
    }));
    slide.addText(section.title, boxOptions(x + 0.66, y + 0.14, 3.6, 0.37, {
      fontSize: fitSize(section.title, 16.5, 3.6, 1),
      bold: true,
      color: COLORS.text,
    }));
    slide.addText(section.description, boxOptions(x + 0.67, y + 0.49, 4.5, 0.22, {
      fontSize: fitSize(section.description, 9.75, 4.5, 1),
      color: COLORS.muted,
    }));
    slide.addText(pageRange(pages), boxOptions(x + 3.84, y + 0.3, 1.44, 0.22, {
      fontSize: 9.75,
      color: COLORS.sub,
      align: "right",
    }));
    addRule(slide, x + 0.06, y + 0.84, 5.21);
  });
}
