import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { openai } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

/** LLM 제공사. 설계서 9장: OpenAI, Anthropic, Google 중 키가 등록된 회사만 쓴다. */
export type ProviderId = "anthropic" | "openai" | "google";

/** 가격 등급. 화면에서 비용을 보고 고를 수 있게 함께 보여 준다. */
export type ModelTier = "high" | "mid" | "low";

/** 고를 수 있는 모델 하나 */
export interface ModelOption {
  /** 제공사 API의 모델 ID. 목록 안에서 겹치지 않는다 */
  id: string;
  provider: ProviderId;
  /** 화면에 보이는 이름 */
  label: string;
  tier: ModelTier;
}

// AI SDK 기본 제공사 객체가 읽는 환경 변수 이름 (각 @ai-sdk 패키지 문서의 apiKey 항목)
const PROVIDER_ENV_KEYS: Record<ProviderId, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
};

/**
 * 모델 목록 (설계서 9장: 설정 파일에 직접 정한다).
 * 회사마다 비싼 모델·중간 모델·싼 모델을 하나씩 둔다. 가격은 2026-12-02 공식 가격표 기준이다.
 * 모델을 바꿀 때는 이 목록만 고친다.
 */
export const MODELS: readonly ModelOption[] = [
  // Anthropic: $8/$40, $2/$10, $0.10/$0.50 (100만 토큰당 입력/출력)
  { id: "claude-fable-5-2", provider: "anthropic", label: "Claude Fable 5.2", tier: "high" },
  { id: "claude-sonnet-5-5", provider: "anthropic", label: "Claude Sonnet 5.5", tier: "mid" },
  { id: "claude-haiku-5-5", provider: "anthropic", label: "Claude Haiku 5.5", tier: "low" },
  // OpenAI: $8/$40, $2/$10, $0.10/$0.50
  { id: "gpt-6.2-astra", provider: "openai", label: "GPT-6.2 Astra", tier: "high" },
  { id: "gpt-6.2-sol", provider: "openai", label: "GPT-6.2 Sol", tier: "mid" },
  { id: "gpt-6-luna", provider: "openai", label: "GPT-6 Luna", tier: "low" },
  // Google: $4/$20, $1.5/$7.5, $0.25/$1.50
  // gemini-3.1-flash-lite는 SDK 타입 목록에 없지만 공식 모델 페이지의 ID다 (2027-05-07 종료 예정)
  { id: "gemini-4-carbon", provider: "google", label: "Gemini 4 Carbon", tier: "high" },
  { id: "gemini-4-hydrogen", provider: "google", label: "Gemini 4 Hydrogen", tier: "mid" },
  { id: "gemini-3.1-flash-lite", provider: "google", label: "Gemini 3.1 Flash-Lite", tier: "low" },
];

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
 * 화면에서 처음 골라 둘 모델. 키가 있는 중간 가격 모델 중 첫 번째이고(Anthropic 키가 있으면 Claude Sonnet 5.5),
 * 중간 가격 모델이 없으면 목록의 첫 번째다. 고를 모델이 없으면 null
 */
export function getDefaultModelId(models: readonly Pick<ModelOption, "id" | "tier">[]): string | null {
  return (models.find((m) => m.tier === "mid") ?? models[0])?.id ?? null;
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
    case "google":
      return google(option.id);
  }
}
