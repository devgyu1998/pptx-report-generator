import type PptxGenJS from "pptxgenjs";

import { COLORS, FONTS, FRAME, RULE } from "./theme";
import { boxOptions, fitSize, pageLabel, titleRuns } from "./text";

/** 가는 선. 기준 PPT처럼 얇은 사각형으로 그린다 */
export function addRule(slide: PptxGenJS.Slide, x: number, y: number, w: number, color: string = COLORS.line, h: number = RULE) {
  slide.addShape("rect", { x, y, w, h, fill: { color }, line: { type: "none" } });
}

export interface FrameOptions {
  /** 머리말 구분 이름 (예: "요약", "1부 · 전국 추이") */
  headerLabel: string;
  title: string;
  highlight?: string;
  subtitle: string;
  /** 데이터 슬라이드면 부제 끝에 붙는 단위 (설계서 6.2) */
  unit?: string;
  /** 하단 왼쪽: 데이터 슬라이드는 출처, 데이터가 없는 슬라이드는 보고서 제목 (설계서 6.1) */
  footer: string;
  page: number;
  total: number;
  /** 제목 크기. 목차는 33pt, 나머지는 21pt (설계서 7.4) */
  titleSize?: number;
}

/** 표지를 뺀 슬라이드의 공통 틀 (설계서 7.5) */
export function addFrame(slide: PptxGenJS.Slide, opts: FrameOptions) {
  slide.background = { color: COLORS.background };
  const { header, headerRule, title, subtitle, bottomRule, footer, page } = FRAME;
  const pageNo = String(opts.page).padStart(2, "0");

  slide.addText(`${opts.headerLabel} · ${pageNo}`, boxOptions(header.x, header.y, header.w, header.h, {
    fontSize: header.size,
    color: COLORS.muted,
  }));
  addRule(slide, headerRule.x, headerRule.y, headerRule.w, COLORS.accent);

  // 목차처럼 큰 제목은 기준 PPT 3쪽 위치를 쓴다
  const large = (opts.titleSize ?? title.size) > title.size;
  const titleSize = fitSize(opts.title, opts.titleSize ?? title.size, title.w, 1);
  const titleY = large ? 0.96 : title.y;
  const titleH = large ? 0.73 : title.h;
  slide.addText(titleRuns(opts.title, opts.highlight, titleSize), boxOptions(title.x, titleY, title.w, titleH));

  const subtitleText = opts.unit ? `${opts.subtitle} (단위: ${opts.unit})` : opts.subtitle;
  const subtitleY = large ? 1.56 : subtitle.y;
  slide.addText(subtitleText, boxOptions(subtitle.x, subtitleY, subtitle.w, subtitle.h, {
    fontSize: fitSize(subtitleText, subtitle.size, subtitle.w, 1),
    color: COLORS.muted,
  }));

  addRule(slide, bottomRule.x, bottomRule.y, bottomRule.w);
  slide.addText(opts.footer, boxOptions(footer.x, footer.y, footer.w, footer.h, {
    fontSize: footer.size,
    color: COLORS.faint,
  }));
  slide.addText(pageLabel(opts.page, opts.total), boxOptions(page.x, page.y, page.w, page.h, {
    fontSize: page.size,
    fontFace: FONTS.number,
    color: COLORS.faint,
    align: "right",
  }));
}
