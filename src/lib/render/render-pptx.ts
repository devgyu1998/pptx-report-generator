import path from "node:path";

import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";

import { fixChartXml } from "./chart-xml";
import { applyHancomCompat } from "./compat";
import type { RenderContext } from "./context";
import { type RenderInput, renderInputSchema } from "./input";
import { renderChart } from "./slides/chart";
import { renderCover } from "./slides/cover";
import { renderInsight } from "./slides/insight";
import { renderMetrics } from "./slides/metrics";
import { renderSummary } from "./slides/summary";
import { renderTable } from "./slides/table";
import { renderToc } from "./slides/toc";
import { FONTS } from "./theme";

export interface RenderOptions {
  /** 표지 배경 이미지가 있는 폴더. 기본은 프로젝트의 assets/ */
  assetsDir?: string;
}

/**
 * 숫자가 채워진 구성안과 데이터 묶음으로 편집 가능한 PPTX를 만든다 (처리 흐름 ⑦).
 * 입력은 먼저 형식을 검사하고, 맞지 않으면 오류를 낸다.
 */
export async function renderPptx(rawInput: unknown, options: RenderOptions = {}): Promise<Buffer> {
  const input: RenderInput = renderInputSchema.parse(rawInput);
  const assetsDir = options.assetsDir ?? path.join(process.cwd(), "assets");
  const coverImagePath = path.join(assetsDir, "cover-bg.png");

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = input.plan.report.title;
  pptx.theme = { headFontFace: FONTS.body, bodyFontFace: FONTS.body };

  const total = input.plan.slides.length;
  input.plan.slides.forEach((data, i) => {
    const slide = pptx.addSlide();
    const ctx: RenderContext = { input, page: i + 1, total };
    switch (data.type) {
      case "cover":
        renderCover(slide, data, ctx, coverImagePath);
        break;
      case "summary":
        renderSummary(slide, data, ctx);
        break;
      case "toc":
        renderToc(slide, data, ctx);
        break;
      case "metrics":
        renderMetrics(slide, data, ctx);
        break;
      case "chart":
        renderChart(slide, data, ctx);
        break;
      case "table":
        renderTable(slide, data, ctx);
        break;
      case "insight":
        renderInsight(slide, data, ctx);
        break;
    }
    // 설계서 6.2: 발표자 노트는 표지를 포함한 모든 슬라이드에 넣는다
    slide.addNotes(data.notes);
  });

  const output = await pptx.write({ outputType: "nodebuffer" });
  if (!Buffer.isBuffer(output)) throw new Error("PPTX 파일을 만들지 못했습니다");

  // 라이브러리 옵션으로 정할 수 없는 부분을 파일을 쓴 뒤에 고친다
  const zip = await JSZip.loadAsync(output);
  await fixChartXml(zip);
  await applyHancomCompat(zip);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
