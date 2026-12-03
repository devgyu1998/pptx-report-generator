import type PptxGenJS from "pptxgenjs";

import { COLORS, FONTS } from "./theme";

type Run = PptxGenJS.TextProps;

// 글자 폭을 em 단위로 어림한다. 글꼴 파일을 읽지 않으므로 넉넉하게 잡는다.
function charEm(ch: string): number {
  if (/[ᄀ-ᇿ㄰-㆏가-힯一-鿿]/.test(ch)) return 0.95;
  if (ch === " ") return 0.28;
  if (/[A-Z%@#&]/.test(ch)) return 0.68;
  if (/[a-z0-9$]/.test(ch)) return 0.56;
  return 0.36;
}

/** 글자 크기(pt)에서 한 줄 폭(인치)을 어림한다 */
export function estimateWidth(text: string, sizePt: number): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return (em * sizePt) / 72;
}

/** 박스 폭에서 몇 줄이 되는지 어림한다 */
export function estimateLines(text: string, sizePt: number, boxW: number): number {
  return text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(estimateWidth(line, sizePt) / boxW)), 0);
}

// 한 단계 줄여도 넘치는 글을 알릴 곳. renderPptx가 슬라이드를 그리는 동안(동기 구간)만 잠깐 설정한다
let overflowSink: ((text: string) => void) | null = null;

/** 한 단계 줄여도 넘치는 글을 받을 함수를 설정한다. renderPptx만 쓴다 */
export function setOverflowSink(sink: ((text: string) => void) | null): void {
  overflowSink = sink;
}

/**
 * 설계서 10장: 글자가 박스를 넘치면 렌더링에서는 글자 크기만 한 단계 줄인다.
 * 글자 수 제한은 검증(⑥)에서 확인하므로 여기서는 한 단계만 줄이고, 그래도 넘치면 알린다.
 */
export function fitSize(texts: string | string[], sizePt: number, boxW: number, maxLines: number): number {
  const list = Array.isArray(texts) ? texts : [texts];
  const linesAt = (size: number) => list.reduce((sum, t) => sum + estimateLines(t, size, boxW), 0);
  if (linesAt(sizePt) <= maxLines) return sizePt;
  const smaller = Math.round(sizePt * 0.85 * 4) / 4;
  if (overflowSink && linesAt(smaller) > maxLines) for (const t of list) overflowSink(t);
  return smaller;
}

// 숫자 덩어리: 부호, 통화 기호, 자릿수 쉼표, 소수점, 단위 기호까지 한 덩어리로 본다
const NUMBER_TOKEN = /[+\-−]?[$₩]?\d[\d,]*(?:\.\d+)?(?:%p|%|배)?/g;

/** 문자열을 숫자 덩어리와 나머지로 나눈다 */
export function splitNumbers(text: string): { text: string; isNumber: boolean }[] {
  const parts: { text: string; isNumber: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(NUMBER_TOKEN)) {
    const start = m.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start), isNumber: false });
    parts.push({ text: m[0], isNumber: true });
    last = start + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), isNumber: false });
  return parts;
}

/**
 * 제목 글자: 강조할 부분만 강조색으로 칠하고, 그 안의 숫자는 Cambria로 쓴다 (설계서 6.2, 7.4).
 */
export function titleRuns(title: string, highlight: string | undefined, sizePt: number): Run[] {
  const base: PptxGenJS.TextPropsOptions = { fontFace: FONTS.body, fontSize: sizePt, bold: true, color: COLORS.text };
  const at = highlight ? title.indexOf(highlight) : -1;
  if (!highlight || at < 0) return [{ text: title, options: base }];
  const runs: Run[] = [];
  if (at > 0) runs.push({ text: title.slice(0, at), options: base });
  for (const part of splitNumbers(highlight)) {
    runs.push({
      text: part.text,
      options: { ...base, color: COLORS.accent, fontFace: part.isNumber ? FONTS.number : FONTS.body },
    });
  }
  const rest = title.slice(at + highlight.length);
  if (rest) runs.push({ text: rest, options: base });
  return runs;
}

/**
 * 숫자는 Cambria, 나머지 글자는 본문 글꼴로 쓴다 (설계서 7.4).
 * Cambria에 한글이 없어서 "10곳"을 통째로 Cambria로 쓰면 "곳"이 다른 글꼴로 바뀐다.
 */
export function numberFontRuns(text: string, options: PptxGenJS.TextPropsOptions): Run[] {
  return splitNumbers(text).map((part) => ({
    text: part.text,
    options: { ...options, fontFace: part.isNumber ? FONTS.number : FONTS.body },
  }));
}

/**
 * 큰 숫자: 숫자 부분은 크게, 뒤에 붙은 단위는 작게 쓴다 (설계서 7.4 "흰색 큰 숫자 + 작은 회색 단위").
 * 예: "36.1%" → "36.1"(크게) + "%"(작게)
 */
export function bigNumberRuns(
  value: string,
  numberSize: number,
  unitSize: number,
  numberColor: string = COLORS.text,
): Run[] {
  const m = value.match(/^([+\-−]?[$₩]?\d[\d,]*(?:\.\d+)?)(.*)$/);
  const numberOpts = { fontFace: FONTS.number, fontSize: numberSize, bold: true, color: numberColor };
  if (!m) return [{ text: value, options: { ...numberOpts, fontFace: FONTS.body } }];
  const runs: Run[] = [{ text: m[1], options: numberOpts }];
  if (m[2]) {
    runs.push({
      text: m[2],
      options: {
        fontFace: /\d/.test(m[2]) || /^[%a-zA-Z]/.test(m[2]) ? FONTS.number : FONTS.body,
        fontSize: unitSize,
        bold: true,
        color: COLORS.sub,
      },
    });
  }
  return runs;
}

/** 쪽 번호 표기: "02 / 06" */
export function pageLabel(page: number, total: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(page)} / ${pad(total)}`;
}

/** 텍스트 상자 기본 옵션: 기준 PPT처럼 안쪽 여백 0, 위쪽 정렬 */
export function boxOptions(
  x: number,
  y: number,
  w: number,
  h: number,
  extra: PptxGenJS.TextPropsOptions = {},
): PptxGenJS.TextPropsOptions {
  return { x, y, w, h, margin: 0, valign: "top", fontFace: FONTS.body, lang: "ko-KR", ...extra };
}
