import type PptxGenJS from "pptxgenjs";

import type { CoverSlide } from "@/lib/plan/schema";

import { allDatasets, type RenderContext, sourcesOf } from "../context";
import { addRule } from "../frame";
import { boxOptions, fitSize, pageLabel } from "../text";
import { COLORS, CONTENT_W, FONTS } from "../theme";

/**
 * 표지 (기준 PPT 1쪽). 작성 정보·자료 기준일 줄은 정하기 전까지 넣지 않는다 (plan.md 정해야 할 것).
 */
export function renderCover(slide: PptxGenJS.Slide, data: CoverSlide, ctx: RenderContext, coverImagePath: string) {
  const { report } = ctx.input.plan;
  // 설계서 7.2: 질감 이미지는 슬라이드 배경으로 넣어 '배경 서식'에서 바꿀 수 있게 한다
  slide.background = { path: coverImagePath };
  // 기준 PPT의 아래쪽 어두운 그라데이션은 넣지 않는다. 라이브러리가 단색 채우기만 지원해서 반투명 단색으로 대신하면 띠 경계가 보인다

  const date = new Date(`${ctx.input.generatedAt}T00:00:00`);
  slide.addText(`${report.kind} · ${date.getFullYear()}년 ${date.getMonth() + 1}월`, boxOptions(0.61, 0.49, 6, 0.18, {
    fontSize: 8.25,
    color: COLORS.muted,
  }));
  addRule(slide, 0.63, 0.75, 1.46, COLORS.accent);

  // 제목이 두 줄이 되면 위로 늘어나도록 아래쪽에 맞춘다
  slide.addText(report.title, boxOptions(0.55, 2.45, 12.2, 2.3, {
    fontSize: fitSize(report.title, 54, 12.2, 2),
    bold: true,
    color: COLORS.text,
    valign: "bottom",
  }));
  slide.addText(report.subtitle, boxOptions(0.6, 4.86, 12.1, 0.47, {
    fontSize: fitSize(report.subtitle, 21, 12.1, 1),
    color: COLORS.sub,
  }));
  addRule(slide, 0.63, 5.63, CONTENT_W);

  slide.addText(data.keyNumbers.join(" · "), boxOptions(6.2, 6.21, 6.52, 0.23, {
    fontSize: 10.5,
    bold: true,
    color: COLORS.accent,
    align: "right",
  }));
  slide.addText(`자료  ${sourcesOf(allDatasets(ctx)).join(" · ")}`, boxOptions(0.61, 7.1, 10.5, 0.17, {
    fontSize: 7.5,
    color: COLORS.faint,
  }));
  slide.addText(pageLabel(ctx.page, ctx.total), boxOptions(11.93, 7.1, 0.78, 0.17, {
    fontSize: 7.5,
    fontFace: FONTS.number,
    color: COLORS.faint,
    align: "right",
  }));
}
