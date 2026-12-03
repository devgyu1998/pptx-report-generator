import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { generatePlan, PlanError } from "@/lib/plan/generate-plan";

import { FAKE_MODEL, installFakeLlm, lastUserText } from "./helpers/fake-llm";
import { miniContext } from "./helpers/fixtures";

// 구성안 생성 (설계서 3장 ⑤⑥, 9장, 10장): Anthropic은 JSON 글로 받아 검사하고, 형식·검증 문제는 피드백해 최대 3번 받는다.
// 끝내 통과하지 못하면 렌더링하지 않는다. 가짜 LLM으로 시험한다

const ctx = miniContext();
const run = () => generatePlan({ ...ctx, audience: null, modelId: FAKE_MODEL });
const good = () => structuredClone(ctx.response);
/** 검증에 걸리는 초안: fact가 아닌 수치 */
const invalid = () => {
  const r = good();
  r.slides[3].chart!.commentary!.body = [{ text: "전국 비중은 36.1%입니다.", facts: ["b1.f3"] }];
  return r;
};

describe("generatePlan", () => {
  test("검증을 통과한 초안을 숫자가 채워진 렌더러 입력으로 돌려준다", async () => {
    const llm = installFakeLlm([{ json: good() }]);
    const { input, attempts, warnings } = await run();
    assert.equal(input.plan.slides.length, 6);
    assert.deepEqual(input.datasets.d5.series[0].values, [39.9, 37.2, 35.5]);
    assert.deepEqual(warnings, []);
    assert.equal(attempts.length, 1);
    // Anthropic에는 구조화 출력 대신 지시문에 스키마를 넣고 JSON 글로 받는다 (문법 크기 한도)
    assert.equal(llm.calls[0].output_config, undefined);
  });

  test("코드 블록 표시가 붙은 JSON도 읽는다", async () => {
    installFakeLlm([{ text: `\`\`\`json\n${JSON.stringify(good())}\n\`\`\`` }]);
    assert.equal((await run()).attempts.length, 1);
  });

  test("검증에 걸린 초안은 문제를 알려 주고 다시 받는다", async () => {
    const llm = installFakeLlm([{ json: invalid() }, { json: good() }]);
    const { attempts } = await run();
    assert.equal(attempts.length, 2);
    assert.match(attempts[0].issues.join(), /fact가 아닌 수치 "36.1"/);
    assert.match(lastUserText(llm.calls[1]), /fact가 아닌 수치 "36.1"/);
  });

  test("JSON이 아닌 답, 스키마를 되풀이한 답, 길이에서 잘린 답, 형식이 틀린 답은 각각 알려 주고 다시 받는다", async () => {
    installFakeLlm([
      { text: "구성안을 만들겠습니다." },
      { json: { $schema: "http://json-schema.org/draft-07/schema#", properties: {} } },
      { text: `{"report": {"kind": "통계`, stopReason: "max_tokens" },
    ]);
    await assert.rejects(run(), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.match(e.attempts[0].issues.join(), /응답이 JSON이 아니었습니다/);
      assert.match(e.attempts[1].issues.join(), /JSON 스키마를 그대로 답했습니다/);
      assert.match(e.attempts[2].issues.join(), /길이 한도에서 잘렸습니다/);
      return true;
    });
    const shape = good() as unknown as { slides: unknown };
    shape.slides = "없음";
    installFakeLlm([{ json: shape }, { json: good() }]);
    const { attempts } = await run();
    assert.match(attempts[0].issues.join(), /형식: slides 칸/);
  });

  test("세 번 모두 검증에 걸리면 렌더링하지 않고 마지막 초안과 문제를 담아 멈춘다 (설계서 10장)", async () => {
    installFakeLlm([{ json: invalid() }, { json: invalid() }, { json: invalid() }]);
    await assert.rejects(run(), (e: unknown) => {
      assert.ok(e instanceof PlanError);
      assert.match(e.message, /구성안을 3번 받았지만 검증을 통과하지 못해 PPT를 만들지 않았습니다/);
      assert.ok(e.draft);
      assert.match(e.issues.join(), /fact가 아닌 수치/);
      return true;
    });
  });

  test("키 오류는 다시 묻지 않고 그대로 올린다", async () => {
    const llm = installFakeLlm([{ status: 401 }]);
    await assert.rejects(run(), (e: unknown) => !(e instanceof PlanError));
    assert.equal(llm.calls.length, 1);
  });
});
