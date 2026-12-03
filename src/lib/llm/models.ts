import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

/** LLM 제공사. 설계서 9장: OpenAI, Anthropic 중 키가 등록된 회사만 쓴다. */
export type ProviderId = "anthropic" | "openai";

/** 고를 수 있는 모델 하나 */
export interface ModelOption {
  /** 제공사 API의 모델 ID. 목록 안에서 겹치지 않는다 */
  id: string;
  provider: ProviderId;
  /** 화면에 보이는 이름 */
  label: string;
}

// AI SDK 기본 제공사 객체가 읽는 환경 변수 이름 (각 @ai-sdk 패키지 문서의 apiKey 항목)
const PROVIDER_ENV_KEYS: Record<ProviderId, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
};

/**
 * 모델 목록 (설계서 9장: 설정 파일에 직접 정한다).
 * 회사마다 네 개씩, 비싼 모델부터 둔다. 가격은 2026-12-03 공식 가격표 기준이다.
 * 모델을 바꿀 때는 이 목록과 DEFAULT_MODEL_IDS만 고친다.
 */
export const MODELS: readonly ModelOption[] = [
  // Anthropic: $8/$40, $4/$20, $2/$10, $0.10/$0.50 (100만 토큰당 입력/출력)
  { id: "claude-fable-5-2", provider: "anthropic", label: "Claude Fable 5.2" },
  { id: "claude-opus-5-5", provider: "anthropic", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", provider: "anthropic", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", provider: "anthropic", label: "Claude Haiku 5.5" },
  // OpenAI: $8/$40, $2/$10, $1/$5, $0.10/$0.50
  { id: "gpt-6.2-astra", provider: "openai", label: "GPT-6.2 Astra" },
  { id: "gpt-6.2-sol", provider: "openai", label: "GPT-6.2 Sol" },
  { id: "gpt-6.1-terra", provider: "openai", label: "GPT-6.1 Terra" },
  { id: "gpt-6-luna", provider: "openai", label: "GPT-6 Luna" },
];

/**
 * 화면에서 처음 골라 둘 모델의 우선순위. 키가 있는 것 중 앞의 것을 고른다.
 * 여러 번 부르는 흐름이라 비용과 시간을 보고 중간 가격 모델을 기본으로 둔다.
 */
export const DEFAULT_MODEL_IDS: readonly string[] = ["claude-sonnet-5-5", "gpt-6.2-sol"];

type Env = Record<string, string | undefined>;

/** 제공사의 API 키가 환경 변수에 있는지 본다. 키가 맞는지는 호출해 봐야 안다. */
export function hasProviderKey(provider: ProviderId, env: Env = process.env): boolean {
  return Boolean(env[PROVIDER_ENV_KEYS[provider]]?.trim());
}

/** 키가 등록된 회사의 모델만 돌려준다 (설계서 2장 1번: 모델 선택). */
export function getAvailableModels(env: Env = process.env): ModelOption[] {
  return MODELS.filter((m) => hasProviderKey(m.provider, env));
}

/**
 * 화면에서 처음 골라 둘 모델. DEFAULT_MODEL_IDS 중 목록에 있는 첫 번째이고(Anthropic 키가 있으면 Claude Sonnet 5.5),
 * 하나도 없으면 목록의 첫 번째다. 고를 모델이 없으면 null
 */
export function getDefaultModelId(models: readonly Pick<ModelOption, "id">[]): string | null {
  const preferred = DEFAULT_MODEL_IDS.find((id) => models.some((m) => m.id === id));
  return preferred ?? models[0]?.id ?? null;
}

/** 목록에 있는 모델 ID로 AI SDK 모델을 만든다. 목록에 없거나 키가 없으면 오류를 낸다. */
export function getLanguageModel(id: string, env: Env = process.env): LanguageModel {
  const option = MODELS.find((m) => m.id === id);
  if (!option) {
    throw new Error(`목록에 없는 모델입니다: ${id}`);
  }
  if (!hasProviderKey(option.provider, env)) {
    throw new Error(`${option.label}을(를) 쓰려면 ${PROVIDER_ENV_KEYS[option.provider]}가 필요합니다`);
  }
  switch (option.provider) {
    case "anthropic":
      return anthropic(option.id);
    case "openai":
      return openai(option.id);
  }
}
