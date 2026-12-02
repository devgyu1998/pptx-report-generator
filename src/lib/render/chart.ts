import type PptxGenJS from "pptxgenjs";

import type { Dataset } from "./input";
import { boxOptions, fitSize } from "./text";
import { CHART_GRAYS, COLORS, FONTS } from "./theme";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 값 표시 형식: 데이터 묶음의 자릿수를 따른다 */
export function numberFormat(decimals: number): string {
  return decimals > 0 ? `#,##0.${"0".repeat(decimals)}` : "#,##0";
}

/** 값을 데이터 묶음 자릿수로 표기한다 (차트 밖 목록·표에서 쓴다) */
export function formatValue(value: number, decimals: number): string {
  return value.toLocaleString("ko-KR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** 시리즈 축 형식: 값에 실제로 있는 소수 자릿수만 쓴다 (버블처럼 가로·세로 지표가 다를 때) */
function seriesFormat(values: number[], maxDecimals: number): string {
  const decimals = Math.min(
    maxDecimals,
    Math.max(0, ...values.map((v) => (String(v).split(".")[1] ?? "").length)),
  );
  return numberFormat(decimals);
}

/** 시리즈 단위: 시리즈에 따로 없으면 데이터 묶음 단위를 쓴다 */
function seriesTitle(dataset: Dataset, index: number): string {
  const s = dataset.series[index];
  return `${s.name} (${s.unit ?? dataset.unit})`;
}

// 모든 차트에 같이 쓰는 글자·축 모양 (설계서 7.3, 7.4)
function commonOptions(box: Box, format: string): PptxGenJS.IChartOpts {
  return {
    ...box,
    lang: "ko-KR",
    chartArea: { fill: { color: COLORS.background } },
    plotArea: { fill: { color: COLORS.background } },
    showLegend: false,
    showValue: true,
    dataLabelFormatCode: format,
    dataLabelColor: COLORS.sub,
    dataLabelFontFace: FONTS.number,
    dataLabelFontSize: 9,
    catAxisLabelColor: COLORS.muted,
    catAxisLabelFontFace: FONTS.body,
    catAxisLabelFontSize: 9,
    catAxisLineColor: COLORS.faint,
    catAxisMajorTickMark: "none",
    valAxisLabelColor: COLORS.faint,
    valAxisLabelFontFace: FONTS.number,
    valAxisLabelFontSize: 8.25,
    valAxisLabelFormatCode: format,
    valAxisLineShow: false,
    valAxisMajorTickMark: "none",
    valGridLine: { color: COLORS.line, size: 0.5 },
  };
}

/**
 * 항목별 색: 강조 항목 하나만 강조색, 나머지는 회색 계열 (설계서 7.3).
 * 강조 항목이 없으면 모두 같은 회색이다.
 */
function pointColors(categories: string[], highlight: string | undefined, gray: string): string[] {
  return categories.map((c) => (c === highlight ? COLORS.accent : gray));
}

/**
 * 꺾은선·세로 막대·가로 막대·도넛을 데이터 묶음으로 넣는다.
 * 값은 차트에 내장되어 '데이터 편집'으로 바꿀 수 있다 (설계서 1장 원칙 1).
 */
export function addDatasetChart(
  slide: PptxGenJS.Slide,
  kind: "line" | "column" | "bar" | "doughnut",
  dataset: Dataset,
  highlight: string | undefined,
  box: Box,
) {
  const format = numberFormat(dataset.decimals);
  const multiSeries = dataset.series.length > 1;

  // 가로 막대는 첫 항목이 아래에 그려지므로, 위에서부터 읽히도록 순서를 뒤집는다
  const reverse = kind === "bar";
  const categories = reverse ? [...dataset.categories].reverse() : dataset.categories;
  const data = dataset.series.map((s) => ({
    name: s.name,
    labels: categories,
    values: reverse ? [...s.values].reverse() : s.values,
  }));

  const common: PptxGenJS.IChartOpts = {
    ...commonOptions(box, format),
    showLegend: multiSeries,
    legendPos: "t",
    legendColor: COLORS.sub,
    legendFontFace: FONTS.body,
    legendFontSize: 9,
  };

  if (kind === "line") {
    const colors = dataset.series.map((s, i) =>
      !multiSeries || s.name === highlight ? COLORS.accent : CHART_GRAYS[i % CHART_GRAYS.length],
    );
    slide.addChart("line", data, {
      ...common,
      chartColors: colors,
      lineSize: 2.5,
      lineDataSymbol: "circle",
      lineDataSymbolSize: 7,
      dataLabelPosition: "t",
    });
    return;
  }

  if (kind === "column" || kind === "bar") {
    const colors = multiSeries
      ? dataset.series.map((s, i) => (s.name === highlight ? COLORS.accent : CHART_GRAYS[i % CHART_GRAYS.length]))
      : pointColors(categories, highlight, CHART_GRAYS[1]);
    slide.addChart("bar", data, {
      ...common,
      barDir: kind === "bar" ? "bar" : "col",
      barGapWidthPct: kind === "bar" ? 45 : 70,
      chartColors: colors,
      dataLabelPosition: "outEnd",
      // 막대 길이로 비교하므로 0에서 시작한다
      valAxisMinVal: 0,
      valAxisHidden: kind === "bar",
      valGridLine: kind === "bar" ? { style: "none" } : common.valGridLine,
    });
    return;
  }

  // 도넛: 강조 항목은 강조색, 나머지는 회색 계열을 차례로 쓴다
  let grayIndex = 0;
  const colors = categories.map((c) =>
    c === highlight ? COLORS.accent : CHART_GRAYS[grayIndex++ % CHART_GRAYS.length],
  );
  slide.addChart("doughnut", data.slice(0, 1), {
    ...common,
    chartColors: colors,
    holeSize: 62,
    showValue: false,
    showLegend: false,
    dataBorder: { pt: 1.5, color: COLORS.background },
  });
}

// 두 시점 비교의 그림 영역 (차트 상자 안 비율). 줄 이름 텍스트 상자를 줄 위치에 맞추려고 고정한다
const DUMBBELL_PLOT = { x: 0.15, y: 0.1, w: 0.83, h: 0.78 };

/**
 * 두 시점 비교 (기준 PPT 6쪽): 항목마다 시작 점과 끝 점을 선으로 잇는다.
 * 분산형 차트로 만들어 '데이터 편집'이 된다. 항목 하나가 시리즈 하나이고, 세로 위치는 줄 순서다.
 * 시작 점은 회색, 끝 점은 강조색으로 칠하는 일은 파일을 쓴 뒤 chart-xml.ts가 한다.
 */
export function addDumbbellChart(slide: PptxGenJS.Slide, dataset: Dataset, highlight: string | undefined, box: Box) {
  const format = numberFormat(dataset.decimals);
  const [start, end] = dataset.series;
  const n = dataset.categories.length;

  // 가로축 값: 항목마다 [시작, 끝]을 차례로 둔다. 각 시리즈는 자기 두 자리에만 세로 위치를 갖는다
  const xValues = dataset.categories.flatMap((_, i) => [start.values[i], end.values[i]]);
  const rows = dataset.categories.map((name, i) => {
    const values: (number | null)[] = new Array(n * 2).fill(null);
    values[i * 2] = n - i;
    values[i * 2 + 1] = n - i;
    const labels: string[] = new Array(n * 2).fill("");
    labels[i * 2] = formatValue(start.values[i], dataset.decimals);
    labels[i * 2 + 1] = formatValue(end.values[i], dataset.decimals);
    return { name, values, labels: [labels] };
  });

  slide.addChart("scatter", [{ name: "X", values: xValues }, ...rows] as PptxGenJS.OptsChartData[], {
    ...commonOptions(box, format),
    layout: DUMBBELL_PLOT,
    chartColors: dataset.categories.map(() => COLORS.sub),
    lineSize: 1.5,
    lineDataSymbol: "circle",
    lineDataSymbolSize: n > 8 ? 7 : 10,
    displayBlanksAs: "gap",
    showValue: false,
    showLabel: true,
    dataLabelFormatScatter: "custom",
    dataLabelPosition: "t",
    dataLabelFontSize: n > 8 ? 8 : 9,
    // 가로축(값): 기준 PPT처럼 0에서 시작하고 세로 점선 눈금을 둔다
    // 가로축 숫자 형식은 라이브러리가 원본 형식으로 고정해서, chart-xml.ts가 값 자릿수에 맞춘다
    catAxisMinVal: 0,
    catAxisLabelFontFace: FONTS.number,
    catAxisLabelColor: COLORS.faint,
    catAxisLabelFontSize: 8.25,
    catGridLine: { color: COLORS.line, size: 0.5, style: "dash" },
    // 세로축(줄 순서)은 숨긴다. 항목 이름은 왼쪽 텍스트 상자로 쓴다
    valAxisMinVal: 0.5,
    valAxisMaxVal: n + 0.5,
    valAxisHidden: true,
    valGridLine: { style: "none" },
  });

  // 항목 이름: 그림 영역의 줄 위치에 맞춘다
  const plotTop = box.y + box.h * DUMBBELL_PLOT.y;
  const plotH = box.h * DUMBBELL_PLOT.h;
  const labelW = box.w * DUMBBELL_PLOT.x - 0.15;
  const rowH = plotH / n;
  dataset.categories.forEach((name, i) => {
    const center = plotTop + rowH * (i + 0.5);
    const strong = name === highlight;
    slide.addText(name, boxOptions(box.x, center - 0.13, labelW, 0.26, {
      fontSize: fitSize(name, n > 8 ? 9.75 : 12, labelW, 1),
      bold: true,
      color: strong ? COLORS.accent : COLORS.text,
      align: "right",
      valign: "middle",
    }));
  });

  // 범례: 시작 점(회색)과 끝 점(강조색)의 시점 이름 (기준 PPT 6쪽 위쪽)
  const legendY = box.y - 0.05;
  [
    { name: start.name, color: CHART_GRAYS[1] },
    { name: end.name, color: COLORS.accent },
  ].forEach((item, i) => {
    const x = box.x + box.w * DUMBBELL_PLOT.x + i * 1.6;
    slide.addShape("ellipse", { x, y: legendY + 0.05, w: 0.1, h: 0.1, fill: { color: item.color }, line: { type: "none" } });
    slide.addText(item.name, boxOptions(x + 0.16, legendY, 1.4, 0.2, { fontSize: 8.25, color: COLORS.sub }));
  });
}

/**
 * 버블 (기준 PPT 7쪽): 가로·세로 두 지표와 원 크기로 항목을 비교한다.
 * 시리즈 3개를 [가로, 세로, 크기]로 쓴다. 항목 하나가 시리즈 하나라 항목마다 색과 이름표를 단다.
 */
export function addBubbleChart(slide: PptxGenJS.Slide, dataset: Dataset, highlight: string | undefined, box: Box) {
  const [xs, ys, sizes] = dataset.series;
  const n = dataset.categories.length;
  const items = dataset.categories.map((name, i) => {
    const values: (number | null)[] = new Array(n).fill(null);
    const size: (number | null)[] = new Array(n).fill(null);
    values[i] = ys.values[i];
    size[i] = sizes.values[i];
    return { name, values, sizes: size };
  });
  const colors = dataset.categories.map((c) => (c === highlight ? COLORS.accent : CHART_GRAYS[0]));

  slide.addChart("bubble", [{ name: "X", values: xs.values }, ...items] as PptxGenJS.OptsChartData[], {
    ...commonOptions(box, numberFormat(dataset.decimals)),
    chartColors: colors,
    chartColorsOpacity: 25,
    lineSize: 1.5,
    showValue: false,
    showSerName: true,
    dataLabelPosition: "ctr",
    dataLabelColor: COLORS.text,
    dataLabelFontFace: FONTS.body,
    dataLabelFontSize: n > 8 ? 7.5 : 9,
    displayBlanksAs: "gap",
    // 가로축 숫자 형식은 chart-xml.ts가 값 자릿수에 맞춘다. 크기 비교라 두 축 모두 0에서 시작한다
    catAxisMinVal: 0,
    valAxisMinVal: 0,
    valAxisLabelFormatCode: seriesFormat(ys.values, dataset.decimals),
    catAxisLabelFontFace: FONTS.number,
    catAxisLabelColor: COLORS.faint,
    catAxisLabelFontSize: 8.25,
    catGridLine: { color: COLORS.line, size: 0.5, style: "dash" },
    valGridLine: { color: COLORS.line, size: 0.5, style: "dash" },
    showCatAxisTitle: true,
    catAxisTitle: `${seriesTitle(dataset, 0)} →`,
    catAxisTitleColor: COLORS.muted,
    catAxisTitleFontFace: FONTS.body,
    catAxisTitleFontSize: 9,
    showValAxisTitle: true,
    valAxisTitle: `${seriesTitle(dataset, 1)} →`,
    valAxisTitleColor: COLORS.muted,
    valAxisTitleFontFace: FONTS.body,
    valAxisTitleFontSize: 9,
  });
}
