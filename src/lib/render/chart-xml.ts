import type JSZip from "jszip";

import { CHART_GRAYS, COLORS, FONTS } from "./theme";

// PptxGenJS 4.0.1이 쓰는 차트 XML 가운데, 라이브러리 옵션으로 정할 수 없는 부분을 파일을 쓴 뒤에 고친다.

// 값이 없는 점을 PptxGenJS는 빈 값(<c:v></c:v>)으로 쓴다. 숫자 칸에 빈 값은 규격에 맞지 않으므로 점을 빼서 '빈 칸'으로 둔다.
const EMPTY_POINT = /<c:pt idx="\d+"><c:v><\/c:v><\/c:pt>/g;
// 값이 없는 점에 붙은 빈 이름표도 뺀다
const EMPTY_LABEL = /<c:dLbl>(?:(?!<\/c:dLbl>)[\s\S])*?<a:t><\/a:t>(?:(?!<\/c:dLbl>)[\s\S])*?<\/c:dLbl>/g;

/** 점 하나의 표식 색 (분산형 시리즈 안 <c:dPt>) */
function markerPoint(idx: number, color: string, size: number): string {
  return (
    `<c:dPt><c:idx val="${idx}"/><c:marker><c:symbol val="circle"/><c:size val="${size}"/>` +
    `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>` +
    `</c:marker><c:bubble3D val="0"/></c:dPt>`
  );
}

// 값 이름표 글자: 라이브러리의 개별 이름표는 글자 색·크기 옵션을 쓰지 않아 검은색으로 나온다
function labelRunProps(sizePt: number): string {
  return (
    `<a:rPr lang="ko-KR" sz="${Math.round(sizePt * 100)}" dirty="0">` +
    `<a:solidFill><a:srgbClr val="${COLORS.sub}"/></a:solidFill>` +
    `<a:latin typeface="${FONTS.number}"/><a:ea typeface="${FONTS.number}"/></a:rPr>`
  );
}

// 시리즈 단위 이름표 표시 설정. 라이브러리는 개별 이름표만 쓰고 이 설정을 빼는데,
// 한쇼는 이 설정이 없으면 개별 이름표를 그리지 않는다 (한쇼 2024에서 확인)
const SERIES_LABEL_FLAGS =
  '<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/>' +
  '<c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>';

/** 시리즈 안 개별 이름표(<c:dLbl>)의 위치와 글자 모양을 바꾸고, 값 표시를 켠다 */
function styleLabel(ser: string, idx: number, pos: "l" | "r", sizePt: number): string {
  return ser.replace(
    new RegExp(`<c:dLbl>\\s*<c:idx val="${idx}"/>[\\s\\S]*?</c:dLbl>`),
    (lbl) =>
      lbl
        .replace(/<a:rPr lang="[^"]*" dirty="0"\/>/, labelRunProps(sizePt))
        .replace(/<c:dLblPos val="[^"]*"\/>/, `<c:dLblPos val="${pos}"/>`)
        .replace('<c:showVal val="0"/>', '<c:showVal val="1"/>'),
  );
}

/**
 * 두 시점 비교(분산형으로 만든 6쪽 차트): 각 시리즈의 시작 점은 회색, 끝 점은 강조색으로 칠하고,
 * 시작 값은 점 왼쪽, 끝 값은 점 오른쪽에 둔다 (줄이 많아도 위아래 줄과 겹치지 않게).
 * 이 프로젝트에서 분산형 차트는 두 시점 비교에만 쓴다 (chart.ts addDumbbellChart).
 */
function styleDumbbell(xml: string): string {
  if (!xml.includes("<c:scatterChart>")) return xml;
  const labelSize = Number(xml.match(/<c:dLbls>[\s\S]*?<a:defRPr[^>]*sz="(\d+)"/)?.[1] ?? 900) / 100;
  return xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
    const yVal = ser.match(/<c:yVal>[\s\S]*?<\/c:yVal>/)?.[0] ?? "";
    const idxs = [...yVal.matchAll(/<c:pt idx="(\d+)">/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    if (idxs.length !== 2) return ser;
    const size = Number(ser.match(/<c:marker>[\s\S]*?<c:size val="(\d+)"\/>/)?.[1] ?? 9);
    const points = markerPoint(idxs[0], CHART_GRAYS[1], size) + markerPoint(idxs[1], COLORS.accent, size);
    let out = ser.replace("</c:marker>", `</c:marker>${points}`);
    out = styleLabel(out, idxs[0], "l", labelSize);
    out = styleLabel(out, idxs[1], "r", labelSize);
    return out.replace(/(<\/c:dLbl>)(\s*)(<\/c:dLbls>)/, `$1$2${SERIES_LABEL_FLAGS}$3`);
  });
}

/**
 * 분산형·버블의 가로축 숫자 형식: 라이브러리가 원본 형식(General)을 따르게 고정해서
 * 쉼표 없이 나온다. 가로축 값의 소수 자릿수에 맞춘 형식으로 바꾼다.
 */
function formatXAxis(xml: string): string {
  if (!xml.includes("<c:scatterChart>") && !xml.includes("<c:bubbleChart>")) return xml;
  const xVal = xml.match(/<c:xVal>[\s\S]*?<\/c:xVal>/)?.[0] ?? "";
  const decimals = Math.min(
    4,
    Math.max(0, ...[...xVal.matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((m) => (m[1].split(".")[1] ?? "").length)),
  );
  const format = decimals > 0 ? `#,##0.${"0".repeat(decimals)}` : "#,##0";
  return xml.replace(/<c:numFmt formatCode="[^"]*" sourceLinked="1"\/>/, `<c:numFmt formatCode="${format}" sourceLinked="0"/>`);
}

/** 차트 XML 보정: 빈 점 빼기, 두 시점 비교의 점 색·이름표, 분산형·버블 가로축 형식 */
export async function fixChartXml(zip: JSZip) {
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    const fixed = formatXAxis(styleDumbbell(xml.replace(EMPTY_POINT, "").replace(EMPTY_LABEL, "")));
    if (fixed !== xml) zip.file(name, fixed);
  }
}
