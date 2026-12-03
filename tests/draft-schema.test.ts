import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { type DraftResponse, draftResponseSchema, fromDraftResponse } from "@/lib/plan/draft-schema";

import { fixtureJson } from "./helpers/fixtures";

// LLM 응답 형식(공통 칸 + 종류별 블록 하나) → 초안 형식. 블록이 빠지면 재시도할 문제로 돌려준다 (설계서 10장)

const base = (): DraftResponse => draftResponseSchema.parse(fixtureJson("llm/households-mini-draft.json"));

describe("fromDraftResponse", () => {
  test("정상 응답은 슬라이드 종류별 초안으로 바뀐다", () => {
    const { draft, issues } = fromDraftResponse(base());
    assert.deepEqual(issues, []);
    assert.deepEqual(draft?.slides.map((s) => s.type), ["cover", "summary", "toc", "chart", "chart", "insight"]);
    const chart = draft!.slides[3];
    assert.ok(chart.type === "chart" && chart.layout === "right" && chart.section === "s1");
  });

  test("type에 맞는 블록이 없거나 header가 없으면 문제로 돌려주고 초안을 만들지 않는다", () => {
    const r = base();
    r.slides[0].cover = null;
    r.slides[1].header = null;
    r.slides[5].insight = null;
    const { draft, issues } = fromDraftResponse(r);
    assert.equal(draft, null);
    assert.deepEqual(issues, [
      "1번째 슬라이드(cover): type이 cover이면 cover 블록을 채워야 함",
      "2번째 슬라이드(summary): 표지가 아니면 header(제목·강조·부제)를 채워야 함",
      "6번째 슬라이드(insight): type이 insight이면 insight 블록을 채워야 함",
    ]);
  });

  test("차트 배치마다 필요한 칸이 없으면 알린다", () => {
    const r = base();
    r.slides[3].chart!.commentary = null;
    r.slides[4].chart!.keyMessage = null;
    assert.deepEqual(fromDraftResponse(r).issues, [
      "4번째 슬라이드(chart): layout이 right이면 commentary를 채워야 함",
      "5번째 슬라이드(chart): layout이 full이면 keyMessage를 채워야 함",
    ]);
    const donut = base();
    donut.slides[4].chart!.layout = "donut";
    donut.slides[4].chart!.spec.kind = "doughnut";
    assert.match(fromDraftResponse(donut).issues.join(), /layout이 donut이면 donut 블록/);
  });

  test("오른쪽 해설형에 쓸 수 없는 차트 종류는 형식 오류다", () => {
    const r = base();
    r.slides[3].chart!.spec.kind = "bubble";
    const { draft, issues } = fromDraftResponse(r);
    assert.equal(draft, null);
    // 슬라이드 9종 유니온이라 zod가 칸 위치를 주지 않아 "(슬라이드)"로만 알린다 (test-plan.md 5장 발견 2)
    assert.match(issues.join(), /4번째 슬라이드\(chart\): 칸이 형식에 맞지 않음/);
  });

  test("응답 형식 자체가 틀리면 zod가 막는다 (요약 핵심 수치는 3개)", () => {
    const raw = fixtureJson<{ slides: { summary: { metrics: unknown[] } | null }[] }>("llm/households-mini-draft.json");
    raw.slides[1].summary!.metrics.pop();
    assert.equal(draftResponseSchema.safeParse(raw).success, false);
  });
});
