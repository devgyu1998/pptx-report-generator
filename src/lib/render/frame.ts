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

const UNIT_IN_PARENS = /\(\s*단위\s*[:：][^)]*\)/g;
// 앞에 다른 글자가 붙은 "집계단위:" 같은 말은 단위 표기가 아니다
const UNIT_LABEL = String.raw`(?<![\p{L}\p{N}])단위\s*[:：]\s*`;
// 데이터 단위와 다른 단위 표기는 다음 구분 기호까지를 단위로 보고, 뒤의 기간·설명은 남긴다
const UNIT_BARE = new RegExp(`${UNIT_LABEL}[^,·|/()]*`, "gu");
const REPEATED_SEPARATORS = /\s*([,·|/])(?:\s*[,·|/])+\s*/g;
// 앞쪽의 "-"는 숫자 앞이면 음수 부호(예: "-5~0°C")라 남긴다. 끝의 "-"는 부호일 수 없으므로 지운다
const EDGE_SEPARATORS = /^(?:[\s,·|/:]|-(?![\d.]))+|[\s,·|/:-]+$/g;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 데이터 슬라이드(차트·표) 부제에 데이터 묶음 단위를 정확히 한 번 붙인다 (설계서 6.2).
 * 구성안 부제에 단위가 이미 적혀 있으면 두 번 나오거나 다른 단위가 남으므로, 괄호가 있든 없든 지우고 다시 붙인다.
 * 단위를 넘기지 않는 슬라이드(요약·목차·버블 차트 등)는 부제를 그대로 둔다
 */
export function subtitleWithUnit(subtitle: string, unit: string | undefined): string {
  if (!unit) return subtitle;
  // 데이터 단위가 그대로 적힌 표기를 먼저 통째로 지운다. 단위 안의 "/"(예: 원/달러)에서 잘리지 않게 하려는 것
  const exactUnit = new RegExp(`${UNIT_LABEL}${escapeRegExp(unit)}(?![\\p{L}\\p{N}])`, "gu");
  const rest = subtitle
    .replace(UNIT_IN_PARENS, " ")
    .replace(exactUnit, " ")
    .replace(UNIT_BARE, " ")
    .replace(/\s{2,}/g, " ")
    // 가운데 단위를 지우면 "명목 GDP · · 시장환율"처럼 구분 기호가 겹친다
    .replace(REPEATED_SEPARATORS, " $1 ")
    .replace(EDGE_SEPARATORS, "");
  return rest ? `${rest} (단위: ${unit})` : `단위: ${unit}`;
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

  const subtitleText = subtitleWithUnit(opts.subtitle, opts.unit);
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
