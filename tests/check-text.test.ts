import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { sentence, setTrendBody, slide, verifyMutated } from "./helpers/draft";
import { miniContext } from "./helpers/fixtures";

// 최종 문장 검사 (⑥-2, 채운 뒤): 숫자 규칙, 주제 속 숫자, 증감 방향, 줄 이름, 강조, 반복 차트, 글자 넘침, 원인 단정 (설계서 5.2·5.3·6.3·10장, 11.1 숫자)

const issuesOf = async (...args: Parameters<typeof verifyMutated>) => (await verifyMutated(...args)).issues.join("\n");

/** 주제에 비교 기준 숫자(40%)가 든 문맥 */
function thresholdContext() {
  const ctx = miniContext();
  ctx.topic = `${ctx.topic} 1인 가구 비중이 40%를 넘은 시도가 있나요?`;
  return ctx;
}

describe("숫자 규칙 (설계서 5.2, 11.1)", () => {
  test("fact가 아닌 수치는 실패한다", async () => {
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("2024년 전국 비중은 36.1%입니다.", "b1.f3"))), /fact가 아닌 수치 "36.1"/);
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("{fact:b1.f3}로 1.6%p 올랐습니다.", "b1.f3"))), /fact가 아닌 수치 "1.6"/);
  });

  test("이름표 숫자는 통과한다: 시점, 이름 속 숫자, 분류 개수", async () => {
    assert.equal(await issuesOf((d) => setTrendBody(d, sentence("2022년부터 2024년까지 1인 가구 비중은 {fact:b1.f4} 올랐습니다.", "b1.f4"))), "");
    assert.equal(await issuesOf((d) => setTrendBody(d, sentence("3곳 중 서울특별시가 {fact:b2.f4}입니다.", "b2.f4"))), "");
  });

  test("이름 속 숫자도 뒤 글자가 다르면 fact가 아니다 ('1인'은 되고 '1위'는 안 됨)", async () => {
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("서울특별시가 1위입니다.", "b2.f4"))), /fact가 아닌 수치 "1"/);
  });

  test("주제 속 숫자를 관측값처럼 쓰면 실패한다", async () => {
    const issues = await issuesOf((d) => setTrendBody(d, sentence("서울특별시 비중은 40%였습니다.", "b2.f1")), thresholdContext());
    assert.match(issues, /주제 속 숫자 40를 관측값처럼 씀/);
  });

  test("주제 숫자를 비교 기준으로 쓰면 같은 문장의 실제 값으로 참·거짓을 본다", async () => {
    const ctx = thresholdContext();
    assert.equal(await issuesOf((d) => setTrendBody(d, sentence("서울특별시 {fact:b2.f1}은 40%를 넘지 않았습니다.", "b2.f1")), ctx), "");
    assert.match(
      await issuesOf((d) => setTrendBody(d, sentence("서울특별시 {fact:b2.f1}은 40%를 넘었습니다.", "b2.f1")), ctx),
      /실제 값 "39.9%"으로 보면 기준 "40"과의 비교가 맞지 않음/,
    );
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("40%를 넘은 곳은 없습니다.")), ctx), /비교 기준 40를 쓸 때는 같은 문장에 실제 값 fact를 둔다/);
  });
});

describe("증감 방향과 줄 이름", () => {
  test("오른 값을 하락으로 쓰면 실패한다", async () => {
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("전국 비중은 {fact:b1.f4} 하락했습니다.", "b1.f4"))), /오른 값인데 하락·감소로 씀/);
  });

  test("문장에 나온 줄 이름은 그 문장 fact의 근거 줄이어야 한다", async () => {
    assert.match(await issuesOf((d) => setTrendBody(d, sentence("부산광역시 비중은 {fact:b2.f1}입니다.", "b2.f1"))), /"부산광역시"은 이 문장 근거 fact의 줄이 아님/);
  });
});

describe("강조·반복·글자 폭·원인 단정", () => {
  test("채운 제목 안에 없는 강조 글자는 실패한다", async () => {
    assert.match(await issuesOf((d) => (slide(d, 4, "chart").highlight = "없는 글")), /강조 "없는 글"가 채운 제목 .*에 없음/);
  });

  test("같은 데이터를 차트 종류만 바꿔 다시 그리면 실패하고, 주제가 두 종류를 모두 요청했으면 허용한다", async () => {
    const addBar = (d: Parameters<Parameters<typeof verifyMutated>[0]>[0]) => {
      const copy = structuredClone(slide(d, 5, "chart"));
      copy.chart.kind = "bar";
      copy.title = sentence("가로 막대로 본 {fact:b2.f4}", "b2.f4");
      d.slides.splice(5, 0, copy);
    };
    const ctx = miniContext();
    ctx.selection.checklist.slideCount = 7;
    assert.match(await issuesOf(addBar, ctx), /6번째 슬라이드: 5번째 슬라이드와 같은 데이터.*차트 종류만 바꿔 다시 그림/);
    ctx.selection.checklist.charts[1].kind = "column";
    ctx.selection.checklist.charts.push({ bundle: "b2", kind: "bar", text: "가로 막대로도" });
    assert.equal(await issuesOf(addBar, ctx), "");
  });

  test("칸을 넘치는 긴 글은 실패하고, 줄이라고 알린다 (설계서 10장)", async () => {
    const long = "전국과 세 시도의 1인 가구 비중 변화를 한눈에 비교할 수 있도록 정리한 아주 길고 긴 제목입니다".repeat(2);
    assert.match(await issuesOf((d) => (slide(d, 4, "chart").title = sentence(`${long} {fact:b1.f4}`, "b1.f4"))), /4번째 슬라이드 제목: 글이 길어 칸을 넘침. 더 짧게 쓴다/);
  });

  test("fact 하나만 든 칸이 넘치면 줄이라고 하지 않고 짧은 fact를 쓰라고 알린다", async () => {
    const ctx = miniContext();
    const fact = ctx.facts.facts.find((f) => f.id === "b1.f3")!;
    fact.display = { slide: "36.1퍼센트(일반가구 대비 1인 가구)", notes: "36.1%", signed: "36.1%" };
    assert.match(await issuesOf(() => {}, ctx), /4번째 슬라이드 해설 값: 글이 길어 칸을 넘침. fact 표기 값\(단위 포함\)이 이 칸보다 길다/);
  });

  test("원인을 단정하는 표현은 실패가 아니라 경고다 (설계서 5.3)", async () => {
    const v = await verifyMutated((d) => setTrendBody(d, sentence("고령화 때문에 {fact:b1.f4} 올랐습니다.", "b1.f4")));
    assert.deepEqual(v.issues, []);
    assert.ok(v.input);
    assert.match(v.warnings.join(), /원인을 단정하는 표현이 있음/);
  });
});
