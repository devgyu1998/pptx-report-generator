import type { Draft, DraftSlide, Sentence } from "@/lib/plan/draft-schema";
import { verifyDraft } from "@/lib/validation/verify-draft";

import { miniContext } from "./fixtures";

export type MiniContext = ReturnType<typeof miniContext>;

/** 손으로 쓴 정상 초안을 고쳐서 검증한다. ctx를 고치면 주제·선택·fact도 바꿀 수 있다 */
export async function verifyMutated(mutate: (draft: Draft, ctx: MiniContext) => void, ctx: MiniContext = miniContext()) {
  const draft = structuredClone(ctx.draft);
  mutate(draft, ctx);
  return verifyDraft({ ...ctx, draft });
}

/** n번째 슬라이드(1부터)를 그 종류로 꺼낸다 */
export function slide<T extends DraftSlide["type"]>(draft: Draft, page: number, type: T): Extract<DraftSlide, { type: T }> {
  const s = draft.slides[page - 1];
  if (s.type !== type) throw new Error(`${page}번째 슬라이드는 ${s.type}`);
  return s as Extract<DraftSlide, { type: T }>;
}

export const sentence = (text: string, ...facts: string[]): Sentence => ({ text, facts });

/** mini 초안의 4번째 슬라이드(전국 추이, 오른쪽 해설) 해설 첫 문장을 바꾼다 */
export function setTrendBody(draft: Draft, s: Sentence) {
  const chart = slide(draft, 4, "chart");
  if (chart.layout !== "right") throw new Error("4번째 슬라이드는 오른쪽 해설형이어야 함");
  chart.commentary.body = [s];
}
