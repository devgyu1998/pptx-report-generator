import assert from "node:assert/strict";

import JSZip from "jszip";
import * as XLSX from "xlsx";

// 만든 PPTX를 열어 차트(XML·내장 엑셀)와 글을 꺼낸다. 렌더러 테스트와 실제 LLM 테스트가 함께 쓴다

export interface ChartPart {
  slide: number;
  xml: string;
  /** 내장 엑셀 첫 시트의 행들 */
  sheet: unknown[][];
}

/** PPTX를 열어 슬라이드 수, 슬라이드별 차트, 그림 파일 목록을 돌려준다. 차트마다 내장 엑셀이 연결돼 있어야 한다 */
export async function openPptx(pptx: Buffer) {
  const zip = await JSZip.loadAsync(pptx);
  const read = (name: string) => zip.file(name)!.async("string");
  const slideCount = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length;
  const charts: ChartPart[] = [];
  for (let i = 1; i <= slideCount; i += 1) {
    const rels = await read(`ppt/slides/_rels/slide${i}.xml.rels`);
    for (const m of rels.matchAll(/Target="\.\.\/charts\/(chart\d+\.xml)"/g)) {
      const xml = await read(`ppt/charts/${m[1]}`);
      const chartRels = await read(`ppt/charts/_rels/${m[1]}.rels`);
      const embedded = chartRels.match(/Target="\.\.\/embeddings\/([^"]+\.xlsx)"/);
      assert.ok(embedded, `${m[1]}에 내장 엑셀이 연결되어 있어야 함`);
      const wb = XLSX.read(await zip.file(`ppt/embeddings/${embedded[1]}`)!.async("uint8array"));
      charts.push({ slide: i, xml, sheet: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }) });
    }
  }
  return { zip, read, slideCount, charts, media: Object.keys(zip.files).filter((n) => n.startsWith("ppt/media/") && !n.endsWith("/")) };
}

/** 차트 XML의 숫자 캐시 값 (데이터 편집 전 화면에 그려지는 값) */
export function cachedValues(xml: string): number[] {
  return [...xml.matchAll(/<c:(?:val|yVal|xVal|bubbleSize)>[\s\S]*?<\/c:(?:val|yVal|xVal|bubbleSize)>/g)].flatMap((m) =>
    [...m[0].matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((v) => Number(v[1])),
  );
}

/** 내장 엑셀의 숫자 칸 값 */
export function embeddedNumbers(chart: ChartPart): number[] {
  return chart.sheet.flat().filter((v): v is number => typeof v === "number");
}

/** 슬라이드 XML의 글(a:t)을 이어 붙인다 */
export function slideText(xml: string): string {
  return [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" ");
}
