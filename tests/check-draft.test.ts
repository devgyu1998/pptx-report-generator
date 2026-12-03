import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { computeFacts } from "@/lib/facts/compute-facts";
import { checkDraft } from "@/lib/validation/check-draft";
import { verifyDraft } from "@/lib/validation/verify-draft";

import { sentence, setTrendBody, slide, verifyMutated } from "./helpers/draft";
import { miniContext } from "./helpers/fixtures";

// 초안 검사 (⑥-1, 채우기 전): 참조·근거·형식·순서·요청 조건·반복 (설계서 5.3·5.4·6.1·10장, 11.1 근거·요청 조건)

const issuesOf = async (...args: Parameters<typeof verifyMutated>) => (await verifyMutated(...args)).issues.join("\n");

test("손으로 쓴 정상 초안은 통과하고 렌더러 입력이 나온다", async () => {
  const ctx = miniContext();
  assert.deepEqual(checkDraft(ctx), []);
  const v = await verifyDraft(ctx);
  assert.deepEqual(v.issues, []);
  assert.ok(v.input);
});

describe("근거 (설계서 5.3, 11.1)", () => {
  test("근거 없는 관찰은 실패한다", async () => {
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("비중이 해마다 높아졌습니다."))), /근거 fact가 없음/);
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("서울특별시가 가장 높습니다."))), /근거 fact가 없음/);
  });

  test("진행 순서만 안내하는 연결 문장은 근거 없이 통과한다", async () => {
    assert.equal(await issuesOf((d) => setTrendBody(d, sentence("다음으로 세 시도를 비교합니다."))), "");
  });

  test("'매년 상승'은 모든 연속 구간이 상승인 추세 fact가 있어야 한다", async () => {
    // 변화량 fact만으로는 중간 구간을 알 수 없다
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("{fact:b1.f4} 매년 상승했습니다.", "b1.f4"))), /"매년·꾸준히" 상승은 모든 연속 구간이 상승인 추세 fact/);
    assert.equal(await issuesOf((d) => setTrendBody(d, sentence("{fact:b1.f4} 매년 상승했습니다.", "b1.f4", "b1.f10"))), "");
  });

  test("중간에 한 번 떨어진 데이터로 '매년 상승'이라고 쓰면 실패한다", async () => {
    const ctx = miniContext();
    // 전국 2023년 값을 2024년보다 높게 바꿔 2022→2023 상승, 2023→2024 하락으로 만든다
    const national = ctx.tables[0].rows.find((r) => r.id === "r1")!;
    national.values["1인가구비율"]["2023"] = { ...national.values["1인가구비율"]["2023"], value: 37.0, raw: "37.0" };
    ctx.facts = computeFacts(ctx.selection, ctx.tables);
    assert.deepEqual(ctx.facts.facts.find((f) => f.id === "b1.f10")?.segments, { up: 1, down: 1, flat: 0 });
    const issues = await issuesOf((d) => setTrendBody(d, sentence("{fact:b1.f4} 매년 상승했습니다.", "b1.f4", "b1.f10")), ctx);
    assert.match(issues, /모든 연속 구간이 상승인 추세 fact/);
  });

  test("'꾸준히 하락'도 같은 규칙이다", async () => {
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("{fact:b1.f10}, 꾸준히 감소했습니다.", "b1.f10"))), /"매년·꾸준히" 하락/);
  });
});

describe("fact 참조", () => {
  test("없는 fact는 쓸 수 없다 (채울 수도 없어 채우기 문제도 함께 알린다)", async () => {
    const v = await verifyMutated((d) => setTrendBody(d, sentence("{fact:b9.f1}입니다.", "b9.f1")));
    assert.equal(v.input, null);
    assert.match(v.issues.join(), /없는 fact "b9.f1"/);
  });

  test("문장에 쓴 fact는 그 문장의 facts에 있어야 한다", async () => {
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("{fact:b1.f3}입니다.", "b1.f1"))), /\{fact:b1.f3\}가 그 문장의 facts에 없음/);
  });

  test("계산하지 못한 fact는 숫자로 쓸 수 없다", async () => {
    const ctx = miniContext();
    const rate = ctx.facts.facts.find((f) => f.id === "b1.f5")!;
    rate.value = null;
    rate.display = null;
    rate.note = "시작값이 0이라 증감률을 계산할 수 없음.";
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("증감률은 {fact:b1.f5}입니다.", "b1.f5")), ctx), /계산하지 못한 fact "b1.f5"/);
  });

  test("이름표 칸(부제·캡션)에는 {fact:id}를 쓸 수 없다", async () => {
    assert.match(await issuesOf((d) => (slide(d, 4, "chart").subtitle = "전국 {fact:b1.f3}")), /이름표 칸에는 \{fact:id\}를 쓸 수 없음/);
  });

  test("제목 강조에 쓴 fact는 제목의 근거에 있어야 한다", async () => {
    assert.match(await issuesOf((d) => (slide(d, 2, "summary").highlight = "{fact:b1.f3}")), /제목 강조: 제목 facts에 없는 fact/);
  });
});

describe("줄 이름 (rowLabels)", () => {
  test("원본 경로의 마디가 아닌 이름은 쓸 수 없다", async () => {
    assert.match(await issuesOf((d) => (d.rowLabels[1].label = "서울")), /"서울"은 줄 r2의 원본 경로 "서울특별시 > 소계 > 소계"의 마디가 아님/);
  });

  test("차트 줄마다 이름이 있어야 하고 겹치지 않아야 한다", async () => {
    assert.match(await issuesOf((d) => d.rowLabels.pop()), /줄 r8에 표시 이름\(rowLabels\)이 없음/);
    assert.match(await issuesOf((d) => (d.rowLabels[3].label = "부산광역시")), /줄 이름이 겹침 \(부산광역시\)/);
  });

  test("없는 묶음·줄을 가리킬 수 없다", async () => {
    const issues = await issuesOf((d) => d.rowLabels.push({ bundle: "b9", row: "r1", label: "전국" }, { bundle: "b2", row: "r3", label: "종로구" }));
    assert.match(issues, /줄 이름: 없는 묶음 "b9"/);
    assert.match(issues, /줄 이름: 묶음 "b2"에 없는 줄 "r3"/);
  });
});

describe("차트·표 (설계서 6.3)", () => {
  test("묶음 모양에 맞지 않는 차트 종류", async () => {
    // 여러 줄 × 한 시점은 세로·가로 막대·도넛만
    assert.match(await issuesOf((d) => (slide(d, 5, "chart").chart.kind = "line")), /3줄 × 1시점 묶음에는 column·bar·doughnut 차트만 쓸 수 있음 \(지금 line\)/);
  });

  test("도넛은 더할 수 있는 항목의 전체 비교만 (비율·일부 비교는 안 됨)", async () => {
    assert.match(await issuesOf((d) => (slide(d, 5, "chart").chart.kind = "doughnut")), /도넛은 더할 수 있는 항목이고 전체를 고른\(all\) 비교일 때만/);
  });

  test("없는 묶음·항목, 묶음에 없는 강조 줄", async () => {
    assert.match(await issuesOf((d) => (slide(d, 5, "chart").chart.bundle = "b9")), /없는 데이터 묶음 "b9"/);
    assert.match(await issuesOf((d) => (slide(d, 5, "chart").chart.item = "1인가구")), /묶음 "b2"에 없는 항목 "1인가구"/);
    assert.match(await issuesOf((d) => (slide(d, 5, "chart").chart.highlightRow = "r1")), /강조할 줄 "r1"이 묶음에 없음/);
  });

  test("버블은 항목 3개가 필요하다", async () => {
    assert.match(await issuesOf((d) => (slide(d, 5, "chart").chart.bubbleItems = ["1인가구비율"])), /버블 항목\(bubbleItems\)은 가로·세로·크기 3개/);
  });

  test("같은 묶음·종류·항목의 차트를 다시 쓰면 내용 반복이다", async () => {
    const issues = await issuesOf((d) => {
      const copy = structuredClone(slide(d, 5, "chart"));
      copy.title = sentence("다시 그린 {fact:b2.f4}", "b2.f4");
      d.slides.splice(5, 0, copy);
    });
    assert.match(issues, /6번째 슬라이드: 같은 묶음·종류·항목의 차트를 다시 씀 \(내용 반복\)/);
  });
});

describe("슬라이드 순서와 목차 (설계서 6.1)", () => {
  test("표지는 첫 슬라이드 하나, 목차는 꼭 하나, 요약이 있으면 표지 → 요약 → 목차", async () => {
    assert.match(await issuesOf((d) => d.slides.splice(2, 1)), /목차 슬라이드는 하나만 둔다/);
    assert.match(await issuesOf((d) => ([d.slides[1], d.slides[2]] = [d.slides[2], d.slides[1]])), /슬라이드 순서는 cover → summary → toc/);
    assert.match(await issuesOf((d) => d.slides.push(structuredClone(d.slides[0]))), /표지는 첫 슬라이드 하나만/);
  });

  test("없는 목차 항목을 가리키거나 슬라이드가 없는 목차 항목", async () => {
    assert.match(await issuesOf((d) => (slide(d, 6, "insight").section = "s9")), /없는 목차 항목 "s9"/);
    assert.match(await issuesOf((d) => d.sections.push({ id: "s4", title: "부록", description: "더 보기" })), /목차 항목 "s4"에 해당하는 슬라이드가 없음/);
  });

  test("같은 제목의 슬라이드는 내용 반복이다", async () => {
    assert.match(await issuesOf((d) => (slide(d, 6, "insight").title = sentence("목차"))), /같은 제목의 슬라이드가 있음/);
  });
});

describe("요청 조건 (설계서 5.4, 11.1)", () => {
  test("요청한 차트가 없으면 실패한다", async () => {
    assert.match(await issuesOf((d) => d.slides.splice(4, 1)), /요청한 차트가 없음: "세 시도 비교를 차트로" \(묶음 b2\)/);
  });

  test("주제가 차트 종류를 지정했으면 그 종류여야 한다 ('막대'는 세로·가로 모두 통과)", async () => {
    const ctx = miniContext();
    ctx.selection.checklist.charts[1].kind = "bar";
    assert.match(await issuesOf(() => {}, ctx), /요청한 차트 종류가 아님: "세 시도 비교를 차트로" \(묶음 b2은 bar로 그린다\)/);
    ctx.selection.checklist.charts[1].kind = "anyBar";
    assert.equal(await issuesOf(() => {}, ctx), "");
  });

  test("질문마다 답한 슬라이드와 그 슬라이드 본문에 쓴 fact가 있어야 한다", async () => {
    assert.match(await issuesOf((d) => d.answers.pop()), /질문에 답한 위치\(answers\)가 없음/);
    assert.match(await issuesOf((d) => (d.answers[1].slide = 9)), /답 위치 9번 슬라이드가 없음/);
    assert.match(await issuesOf((d) => (d.answers[1].facts = [])), /답이 되는 fact가 없음/);
    assert.match(await issuesOf((d) => (d.answers[1].facts = ["b2.f10"])), /답 fact b2.f10가 5번 슬라이드 본문에 쓰이지 않음/);
  });

  test("시사점 개수와 장수가 주제와 같아야 한다", async () => {
    assert.match(
      await issuesOf((d) => slide(d, 6, "insight").items.push({ observation: sentence("부산광역시 {fact:b2.f2}", "b2.f2"), proposal: sentence("부산광역시도 검토합니다.") })),
      /시사점은 1개여야 함 \(지금 2개\)/,
    );
    const ctx = miniContext();
    ctx.selection.checklist.slideCount = 7;
    assert.match(await issuesOf(() => {}, ctx), /장수는 표지 포함 7장이어야 함 \(지금 6장\)/);
  });

  test("주제에 장수가 없으면 표지 포함 6장 이상", async () => {
    const ctx = miniContext();
    ctx.selection.checklist.slideCount = null;
    assert.equal(await issuesOf(() => {}, ctx), "");
    assert.match(await issuesOf((d) => d.slides.splice(1, 1), ctx), /6장 이상으로 만든다 \(지금 5장\)/);
  });
});
