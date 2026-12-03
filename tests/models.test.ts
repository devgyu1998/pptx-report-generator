import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { getAvailableModels, getDefaultModelId, getLanguageModel, hasProviderKey, MODELS } from "@/lib/llm/models";

// 설계서 9장·2장 1번: 키가 등록된 회사의 모델만 고를 수 있다. 회사는 OpenAI와 Anthropic 두 곳이고 기본 모델은 Claude Sonnet 5.5다

const labelsOf = (provider: string) =>
  MODELS.filter((m) => m.provider === provider)
    .map((m) => m.label)
    .sort();

describe("모델 목록", () => {
  test("OpenAI 4개, Anthropic 4개만 있고 id는 겹치지 않는다", () => {
    assert.equal(new Set(MODELS.map((m) => m.id)).size, MODELS.length);
    assert.deepEqual([...new Set(MODELS.map((m) => m.provider))].sort(), ["anthropic", "openai"]);
    assert.deepEqual(labelsOf("openai"), ["GPT-6 Luna", "GPT-6.1 Terra", "GPT-6.2 Astra", "GPT-6.2 Sol"]);
    assert.deepEqual(labelsOf("anthropic"), ["Claude Fable 5.2", "Claude Haiku 5.5", "Claude Opus 5.5", "Claude Sonnet 5.5"]);
  });

  test("키가 있는 회사의 모델만 돌려준다. 공백뿐인 키는 없는 것으로 본다", () => {
    assert.deepEqual(getAvailableModels({}), []);
    assert.ok(getAvailableModels({ OPENAI_API_KEY: "k" }).every((m) => m.provider === "openai"));
    assert.equal(hasProviderKey("anthropic", { ANTHROPIC_API_KEY: "  " }), false);
    assert.equal(getAvailableModels({ ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "k" }).length, 8);
    // Gemini는 쓰지 않으므로 Google 키만 있으면 고를 모델이 없다
    assert.deepEqual(getAvailableModels({ GOOGLE_GENERATIVE_AI_API_KEY: "k" }), []);
  });

  test("기본 모델은 Claude Sonnet 5.5, 고를 모델이 없으면 null", () => {
    const sonnet = MODELS.find((m) => m.label === "Claude Sonnet 5.5")!.id;
    assert.equal(getDefaultModelId(getAvailableModels({ ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "k" })), sonnet);
    assert.equal(getDefaultModelId(getAvailableModels({ ANTHROPIC_API_KEY: "k" })), sonnet);
    assert.equal(getDefaultModelId([]), null);
  });

  test("목록에 없거나 키가 없는 모델은 만들지 않는다", () => {
    assert.throws(() => getLanguageModel("gpt-0", { OPENAI_API_KEY: "k" }), /목록에 없는 모델입니다: gpt-0/);
    assert.throws(() => getLanguageModel("claude-sonnet-5-5", {}), /ANTHROPIC_API_KEY가 필요합니다/);
    assert.ok(getLanguageModel("claude-sonnet-5-5", { ANTHROPIC_API_KEY: "k" }));
  });
});
