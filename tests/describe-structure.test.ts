import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { APICallError } from "ai";

import { readFiles } from "@/lib/read/read-files";
import { describeStructure, StructureError } from "@/lib/structure/describe-structure";
import type { Structure } from "@/lib/structure/schema";

import { FAKE_MODEL, installFakeLlm, lastUserText } from "./helpers/fake-llm";
import { fixtureFile, fixtureJson, textFile } from "./helpers/fixtures";
import { dataSheet, layout, structure } from "./helpers/structure";

// 구조 파악 (설계서 3장 ②, 4.2, 9장, 10장): 틀린 설명은 피드백해 다시 받고, 계속 틀리거나 파일 쪽 문제면 멈춘다. 가짜 LLM으로 시험한다

const files = readFiles([fixtureFile("data/households-mini.csv")]);
const good = fixtureJson<Structure>("llm/households-mini-structure.json");
/** 값 열 범위를 좁게 답한 설명 (옆 열의 시점을 빠뜨림) */
const narrow = (): Structure => {
  const s = structuredClone(good);
  s.sheets[0].layout!.valueEndCol = 30;
  return s;
};

describe("describeStructure", () => {
  test("맞는 설명이면 한 번에 정리된 표를 돌려준다", async () => {
    const llm = installFakeLlm([{ json: good }]);
    const attempts: number[] = [];
    const result = await describeStructure({ files, modelId: FAKE_MODEL, onAttempt: (a) => attempts.push(a.attempt) });
    assert.equal(result.tables[0].rows.length, 8);
    assert.deepEqual(attempts, [1]);
    assert.equal(result.attempts[0].inputTokens, 100);
    assert.equal(llm.calls.length, 1);
    // 데이터는 선택한 제공사 호출로만 나간다. 구조화 출력을 요청한다
    assert.ok(llm.calls[0].output_config);
  });

  test("틀린 설명은 문제를 알려 주고 다시 받는다", async () => {
    const llm = installFakeLlm([{ json: narrow() }, { json: good }]);
    const result = await describeStructure({ files, modelId: FAKE_MODEL });
    assert.equal(result.attempts.length, 2);
    assert.match(result.attempts[0].issues.join(), /답한 범위 바로 바깥에 데이터가 이어집니다/);
    assert.match(lastUserText(llm.calls[1]), /답한 범위 바로 바깥에 데이터가 이어집니다/);
    assert.equal(llm.calls[1].messages.filter((m) => m.role === "assistant").length, 1);
  });

  test("JSON 형식이 아닌 답은 형식 오류로 다시 받는다", async () => {
    const llm = installFakeLlm([{ text: "구조를 설명하겠습니다" }, { json: good }]);
    const result = await describeStructure({ files, modelId: FAKE_MODEL });
    assert.match(result.attempts[0].issues.join(), /정해진 JSON 형식에 맞지 않았습니다/);
    assert.equal(llm.calls.length, 2);
  });

  test("세 번 모두 틀리면 마지막 설명과 문제를 담아 멈춘다", async () => {
    installFakeLlm([{ json: narrow() }, { json: narrow() }, { json: narrow() }]);
    await assert.rejects(describeStructure({ files, modelId: FAKE_MODEL }), (e: unknown) => {
      assert.ok(e instanceof StructureError);
      assert.match(e.message, /표 구조를 3번 설명받았지만/);
      assert.equal(e.attempts.length, 3);
      assert.ok(e.structure);
      assert.match(e.issues.join(), /바로 바깥/);
      return true;
    });
  });

  test("파일 쪽 문제(앞 기호가 붙은 값)는 다시 묻지 않고 바로 멈춘다", async () => {
    const llm = installFakeLlm([{ json: structure(dataSheet("a.csv", layout())) }]);
    const prefixed = readFiles([textFile("a.csv", "지역,2023,2024\n전국,▲3,5\n")]);
    await assert.rejects(describeStructure({ files: prefixed, modelId: FAKE_MODEL }), (e: unknown) => {
      assert.ok(e instanceof StructureError);
      assert.match(e.message, /파일 내용 때문에 더 진행할 수 없습니다/);
      assert.match(e.issues.join(), /숫자 앞에 글자가 붙은 값 칸/);
      return true;
    });
    assert.equal(llm.calls.length, 1);
  });

  test("키 오류(401)는 다시 묻지 않고 그대로 올린다", async () => {
    const llm = installFakeLlm([{ status: 401 }]);
    await assert.rejects(describeStructure({ files, modelId: FAKE_MODEL }), (e: unknown) => APICallError.isInstance(e) && e.statusCode === 401);
    assert.equal(llm.calls.length, 1);
  });

  test("중단 신호가 오면 LLM을 부르지 않고 멈춘다", async () => {
    const llm = installFakeLlm([{ json: good }]);
    const controller = new AbortController();
    const reason = new Error("사용자 중단");
    controller.abort(reason);
    await assert.rejects(describeStructure({ files, modelId: FAKE_MODEL, abortSignal: controller.signal }), (e: unknown) => e === reason);
    assert.equal(llm.calls.length, 0);
  });
});
