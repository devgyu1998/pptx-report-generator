import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { RenderInput } from "@/lib/render/input";
import { renderPptx } from "@/lib/render/render-pptx";
import { verifyDraft } from "@/lib/validation/verify-draft";

import { fixtureJson, miniContext } from "./helpers/fixtures";
import { cachedValues, embeddedNumbers, openPptx } from "./helpers/pptx";

// 설계서 11.1(편집 가능성)·1장 원칙 1: 차트는 PPT 차트이고 내장 데이터가 원본과 같으며, 표는 셀 단위 PPT 표다.
// 차트·도식을 그림으로 넣지 않는다

const open = async (input: RenderInput) => openPptx(await renderPptx(input));

const inputs: [string, () => Promise<RenderInput>][] = [
  ["슬라이드 7종이 모두 든 입력 (1단계 fixture)", async () => fixtureJson<RenderInput>("all-layouts/input.json")],
  ["예시 1 입력 (1단계 fixture)", async () => fixtureJson<RenderInput>("example-1/input.json")],
  [
    "mini 데이터로 검증·채우기를 거친 입력",
    async () => {
      const v = await verifyDraft(miniContext());
      assert.deepEqual(v.issues, []);
      return v.input!;
    },
  ],
];

for (const [name, load] of inputs) {
  describe(`편집 가능성: ${name}`, () => {
    test("차트는 PPT 차트이고, 차트마다 내장 엑셀의 값이 입력 값과 같다", async () => {
      const input = await load();
      const { charts } = await open(input);
      const chartSlides = input.plan.slides.flatMap((s, i) => (s.type === "chart" ? [{ page: i + 1, dataset: input.datasets[s.chart.dataset], kind: s.chart.kind }] : []));
      assert.equal(charts.length, chartSlides.length);
      for (const { page, dataset, kind } of chartSlides) {
        const chart = charts.find((c) => c.slide === page);
        assert.ok(chart, `${page}번째 슬라이드에 차트가 있어야 함`);
        assert.match(chart.xml, /<c:(lineChart|barChart|doughnutChart|scatterChart|bubbleChart)>/);
        const expected = dataset.series.flatMap((s) => s.values).sort((a, b) => a - b);
        const embedded = embeddedNumbers(chart);
        if (kind === "bubble" || kind === "dumbbell") {
          // 분산형(버블·두 시점 비교)은 값 옆에 그리는 위치 값(항목 순번 등)이 함께 들어간다. 입력 값이 모두 들어 있는지 본다
          assert.match(chart.xml, kind === "bubble" ? /<c:bubbleChart>/ : /<c:scatterChart>/);
          for (const v of expected) {
            assert.ok(embedded.includes(v), `내장 엑셀에 ${v}가 있어야 함`);
            assert.ok(cachedValues(chart.xml).includes(v), `차트에 ${v}가 그려져야 함`);
          }
          for (const c of dataset.categories) assert.ok(chart.sheet[0].includes(c), `내장 엑셀에 "${c}"가 있어야 함`);
        } else {
          assert.deepEqual(chart.sheet[0].slice(1), dataset.series.map((s) => s.name), "첫 행은 시리즈 이름");
          assert.deepEqual(chart.sheet.slice(1).map((r) => r[0]), dataset.categories, "첫 열은 항목 이름");
          dataset.series.forEach((s, j) => assert.deepEqual(chart.sheet.slice(1).map((r) => r[j + 1]), s.values, `시리즈 ${s.name}`));
          assert.deepEqual(cachedValues(chart.xml).sort((a, b) => a - b), expected, "차트에 그려지는 값도 같아야 함");
        }
      }
    });

    test("차트·표를 그림으로 넣지 않는다 (그림은 표지 배경 하나)", async () => {
      const { media, read, slideCount } = await open(await load());
      assert.ok(media.length <= 1, `그림 파일: ${media.join(", ")}`);
      for (let i = 2; i <= slideCount; i += 1) assert.doesNotMatch(await read(`ppt/slides/slide${i}.xml`), /<p:pic>/, `${i}번째 슬라이드에 그림이 있음`);
    });

    test("표는 셀 단위 PPT 표이고, 칸마다 글이 따로 들어 있다", async () => {
      const input = await load();
      const { read } = await open(input);
      const tableSlides = input.plan.slides.flatMap((s, i) => (s.type === "table" ? [{ page: i + 1, dataset: input.datasets[s.dataset] }] : []));
      for (const { page, dataset } of tableSlides) {
        const xml = await read(`ppt/slides/slide${page}.xml`);
        assert.match(xml, /<a:tbl>/);
        const rows = xml.match(/<a:tr /g) ?? [];
        assert.ok(rows.length >= dataset.categories.length, "항목마다 행이 있어야 함");
        for (const category of dataset.categories) assert.ok(xml.includes(`>${category}<`), `표에 "${category}" 칸이 있어야 함`);
      }
    });

    test("모든 슬라이드에 발표자 노트가 있고 글은 편집 가능한 글 상자다", async () => {
      const input = await load();
      const { read, slideCount, zip } = await open(input);
      assert.equal(slideCount, input.plan.slides.length);
      for (let i = 1; i <= slideCount; i += 1) {
        assert.ok(zip.file(`ppt/notesSlides/notesSlide${i}.xml`), `${i}번째 슬라이드 노트`);
        assert.match(await read(`ppt/slides/slide${i}.xml`), /<a:t>[^<]+<\/a:t>/);
      }
    });
  });
}

describe("렌더러 입력 오류", () => {
  test("형식이 틀린 입력은 만들지 않고 오류를 낸다", async () => {
    const input = fixtureJson<RenderInput>("example-1/input.json");
    await assert.rejects(renderPptx({ ...input, generatedAt: "어제" }), (e: unknown) => e instanceof Error && e.name === "ZodError");
    const broken = structuredClone(input);
    const chart = broken.plan.slides.find((s) => s.type === "chart")!;
    if (chart.type === "chart") chart.chart.dataset = "없는묶음";
    await assert.rejects(renderPptx(broken), /없는 데이터 묶음/);
  });

  test("시리즈 값 개수가 항목 수와 다르면 오류를 낸다", async () => {
    const input = structuredClone(fixtureJson<RenderInput>("example-1/input.json"));
    const first = Object.values(input.datasets)[0];
    first.series[0].values = first.series[0].values.slice(1);
    await assert.rejects(renderPptx(input), /시리즈 값 개수/);
  });
});
