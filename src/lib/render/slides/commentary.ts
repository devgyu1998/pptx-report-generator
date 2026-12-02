import type PptxGenJS from "pptxgenjs";

import { addRule } from "../frame";
import { boxOptions, fitSize, numberFontRuns, splitNumbers } from "../text";
import { COLORS, FONTS } from "../theme";

export interface CommentaryBox {
  x: number;
  y: number;
  w: number;
  /** 본문이 끝날 수 있는 아래 한계 */
  bottom: number;
}

// 연도 같은 이름표는 칠하지 않고, 단위나 부호가 붙은 수치만 강조한다
function isMeasure(token: string): boolean {
  return /(%p|%|배)$|^[+\-−]/.test(token);
}

/**
 * 문장을 강조할 수치와 나머지로 나눈다. 강조하지 않는 숫자("1위")는 앞뒤 글자와 한 덩어리로 둔다.
 * 글자 묶음을 잘게 나누면 PowerPoint가 줄바꿈할 때 글자를 겹쳐 그리는 일이 있어서다.
 */
function measureParts(text: string): { text: string; strong: boolean }[] {
  const merged: { text: string; strong: boolean }[] = [];
  for (const part of splitNumbers(text)) {
    const strong = part.isNumber && isMeasure(part.text);
    const prev = merged.at(-1);
    if (prev && !prev.strong && !strong) prev.text += part.text;
    else merged.push({ text: part.text, strong });
  }
  return merged;
}

/** 본문 문장: 수치는 강조색 굵게 (기준 PPT 4·5쪽 해설) */
export function bodyRuns(lines: string[], sizePt: number): PptxGenJS.TextProps[] {
  return lines.flatMap((line, li) => {
    const parts = measureParts(line);
    return parts.map(({ text, strong }, pi) => ({
      text,
      options: {
        fontSize: sizePt,
        color: strong ? COLORS.accent : COLORS.sub,
        bold: strong,
        breakLine: pi === parts.length - 1 && li < lines.length - 1,
      },
    }));
  });
}

/**
 * 해설 묶음: 작은 이름(강조색) + 짧은 선 + 소제목 + 본문 (기준 PPT 4쪽 "편집부 해설", 5쪽 "투자 전망").
 * value가 있으면 이름 아래에 큰 수치를 넣는다.
 */
export function addCommentary(
  slide: PptxGenJS.Slide,
  box: CommentaryBox,
  c: { label: string; heading: string; body: string[]; value?: string },
) {
  let y = box.y;
  slide.addText(c.label, boxOptions(box.x, y, box.w, 0.18, { fontSize: 8.25, color: COLORS.accent }));
  y += 0.23;

  if (c.value) {
    slide.addText(
      numberFontRuns(c.value, { fontSize: fitSize(c.value, 48, box.w, 1), bold: true, color: COLORS.accent }),
      boxOptions(box.x - 0.05, y - 0.07, box.w, 0.95),
    );
    y += 1.0;
    addRule(slide, box.x + 0.01, y, 2.5);
    y += 0.24;
  } else {
    addRule(slide, box.x + 0.01, y, 1.25, COLORS.accent);
    y += 0.3;
  }

  const headingSize = c.value ? 13.5 : 16.5;
  const headingLines = c.value ? 1 : 2;
  const headingFit = fitSize(c.heading, headingSize, box.w, headingLines);
  const headingH = c.value ? 0.32 : 0.75;
  slide.addText(c.heading, boxOptions(box.x, y, box.w, headingH, {
    fontSize: headingFit,
    bold: true,
    color: COLORS.text,
    lineSpacingMultiple: 1.1,
  }));
  y += headingH + (c.value ? 0.15 : 0.3);

  const bodyH = box.bottom - y;
  const maxLines = Math.floor(bodyH / 0.25);
  const bodySize = fitSize(c.body, 10.5, box.w, maxLines);
  slide.addText(bodyRuns(c.body, bodySize), boxOptions(box.x, y, box.w, bodyH, {
    lineSpacingMultiple: 1.3,
    paraSpaceAfter: 6,
  }));
}

/**
 * 핵심 메시지 한 줄 (기준 PPT 6쪽 아래): 구분선 + "핵심 메시지" 이름 + 문장.
 */
export function addKeyMessage(slide: PptxGenJS.Slide, message: string, x = 0.61, w = 12.1, y = 6.56) {
  addRule(slide, x + 0.02, y, w - 0.02);
  slide.addText("핵심 메시지", boxOptions(x, y + 0.22, 1.3, 0.18, { fontSize: 8.25, color: COLORS.accent }));
  const textW = w - 1.4;
  slide.addText(
    measureParts(message).map(({ text, strong }) => {
      return {
        text,
        options: {
          color: strong ? COLORS.accent : COLORS.text,
          bold: strong,
          fontFace: strong ? FONTS.number : FONTS.body,
        },
      };
    }),
    boxOptions(x + 1.4, y + 0.16, textW, 0.3, { fontSize: fitSize(message, 13.5, textW, 1) }),
  );
}
