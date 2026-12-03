import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { type Selection, selectionSchema } from "@/lib/selection/schema";
import { SelectionError, selectData } from "@/lib/selection/select-data";

import { FAKE_MODEL, installFakeLlm, lastUserText } from "./helpers/fake-llm";
import { fixtureJson, MINI_TOPIC, miniHouseholdTables } from "./helpers/fixtures";

// 데이터 선택 (설계서 3장 ③, 4.4, 10장): 확인에 걸리면 이유를 붙여 다시 받고, 데이터가 부족하다고 답하면 멈춘다. 가짜 LLM으로 시험한다

const tables = miniHouseholdTables();
const good = (): Selection => selectionSchema.parse(fixtureJson("llm/households-mini-selection.json"));
const run = () => selectData({ topic: MINI_TOPIC, audience: null, tables, modelId: FAKE_MODEL });

describe("selectData", () => {
  test("확인을 통과한 선택과 합계 검산 결과를 돌려준다", async () => {
    const llm = installFakeLlm([{ json: good() }]);
    const { selection, totalChecks, attempts } = await run();
    assert.deepEqual(selection.bundles.map((b) => b.id), ["b1", "b2"]);
    assert.deepEqual(totalChecks.map((t) => t.status), ["notApplicable", "notApplicable"]);
    assert.equal(attempts.length, 1);
    // 설계서 4.4: LLM에 보내는 표에는 숫자 값을 넣지 않는다
    const prompt = lastUserText(llm.calls[0]);
    assert.ok(prompt.includes("서울특별시"));
    for (const value of ["39.9", "1660813", "4159502"]) assert.ok(!prompt.includes(value), `프롬프트에 값 ${value}가 들어감`);
  });

  test("모델이 붙여 온 표 id 접두어는 코드가 떼고 통과시킨다", async () => {
    const s = good();
    s.bundles[1].rows = s.bundles[1].rows.map((r) => `t1.${r}`);
    installFakeLlm([{ json: s }]);
    const { selection, attempts } = await run();
    assert.deepEqual(selection.bundles[1].rows, ["r2", "r7", "r8"]);
    assert.equal(attempts.length, 1);
  });

  test("확인에 걸리면 문제를 알려 주고 다시 받는다", async () => {
    const bad = good();
    bad.bundles[1].rows = ["r2", "r7"];
    const llm = installFakeLlm([{ json: bad }, { json: good() }]);
    const { attempts } = await run();
    assert.equal(attempts.length, 2);
    assert.match(lastUserText(llm.calls[1]), /고른 줄이 2개인데 체크리스트 개수\("서울·부산·대구"\)는 3개입니다/);
  });

  test("주제에 답할 데이터가 없다고 답하면 다시 묻지 않고 부족한 것을 알리며 멈춘다 (설계서 10장)", async () => {
    const unavailable = { ...good(), bundles: [], unavailable: { reason: "2010년 값이 표에 없습니다.", missing: ["2010년 1인 가구 비중"] } };
    const llm = installFakeLlm([{ json: unavailable }]);
    await assert.rejects(run(), (e: unknown) => {
      assert.ok(e instanceof SelectionError);
      assert.match(e.message, /주제에 답할 데이터가 부족해/);
      assert.deepEqual(e.issues, ["2010년 값이 표에 없습니다.", "부족한 것: 2010년 1인 가구 비중"]);
      return true;
    });
    assert.equal(llm.calls.length, 1);
  });

  test("세 번 모두 확인에 걸리면 멈춘다", async () => {
    const bad = good();
    bad.bundles[0].periods = ["2010"];
    installFakeLlm([{ json: bad }, { json: bad }, { json: bad }]);
    await assert.rejects(run(), (e: unknown) => e instanceof SelectionError && e.attempts.length === 3 && /없는 시점: 2010/.test(e.issues.join()));
  });

  test("형식이 틀린 답은 형식 오류로 다시 받는다", async () => {
    const llm = installFakeLlm([{ json: { bundles: "없음" } }, { json: good() }]);
    const { attempts } = await run();
    assert.match(attempts[0].issues.join(), /정해진 JSON 형식에 맞지 않았습니다/);
    assert.equal(llm.calls.length, 2);
  });
});
