// fact는 코드가 고른 데이터 묶음으로 계산한 핵심 수치다 (설계서 5.1).
// 구성안(⑤)은 숫자 대신 fact id를 쓰고, 검증을 통과하면 display 값으로 바뀐다 (설계서 5.2).
// fact는 코드 안에서만 만들어지므로 zod 스키마 없이 타입으로 둔다.

/**
 * fact 종류.
 * - value: 고른 줄의 관측값 하나
 * - baseline: 기준값 (합계 줄의 값, 또는 합계 줄이 없는 전체 비교에서 고른 줄을 합친 값)
 * - change / changeRate: 두 시점 사이 변화량과 증감률 (전체 기간, 연속한 두 시점)
 * - maxRise / maxFall: 연속 구간 중 가장 크게 오른·내린 구간
 * - trend: 연속 구간의 상승·하락·보합 개수
 * - rank: 한 시점에서 줄의 순위 / top·bottom: 1위·최하위 / topGap: 1위와 그다음 순위의 차이 / range: 1위와 최하위의 격차
 * - baselineDiff: 줄 값 − 기준값 / aboveBaseline·belowBaseline·equalBaseline: 기준값보다 높은·낮은·같은 줄 수
 * - changeRank / changeRateRank: 여러 줄 × 여러 시점에서 줄별 전체 기간 변화량·증감률 순위
 * - sum / share / combinedRatio: 데이터 선택에서 요청한 추가 계산
 */
export type FactKind =
  | "value"
  | "baseline"
  | "change"
  | "changeRate"
  | "maxRise"
  | "maxFall"
  | "trend"
  | "rank"
  | "top"
  | "bottom"
  | "topGap"
  | "range"
  | "baselineDiff"
  | "aboveBaseline"
  | "belowBaseline"
  | "equalBaseline"
  | "changeRank"
  | "changeRateRank"
  | "sum"
  | "share"
  | "combinedRatio";

/** fact의 근거가 된 값 칸 하나. 경로는 원본 그대로 둬서, 보고서에서 줄여 쓴 이름이 어느 줄인지 추적할 수 있게 한다 */
export interface FactRef {
  row: string;
  path: string[];
  item: string;
  /** 시점이 없는 표는 "" */
  period: string;
}

/** 표기 값. 변화·차이는 크기만 쓰고 방향은 direction으로 따로 둔다 (예: "8.9%p" + up → "8.9%p 상승") */
export interface FactDisplay {
  /** 슬라이드용 (예: "8.9%p") */
  slide: string;
  /** 발표자 노트용 (예: "8.9%포인트") */
  notes: string;
  /** 부호를 붙인 슬라이드용 (예: "+8.9%p"). 표·카드처럼 방향 낱말 없이 수치만 쓸 때 쓴다 */
  signed: string;
}

export type Direction = "up" | "down" | "flat";

/** 핵심 수치 하나 */
export interface Fact {
  /** 묶음 안 번호 (예: "b2.f12"). 구성안은 {fact:b2.f12}로 쓴다 */
  id: string;
  bundle: string;
  kind: FactKind;
  /** 무엇의 값인지 사람이 읽는 설명. 구성안 LLM에 fact 목록으로 보낸다 */
  label: string;
  refs: FactRef[];
  /** 계산 값. 계산할 수 없으면 null이고 이유는 note에 둔다 */
  value: number | null;
  /** 계산할 수 없으면 null */
  display: FactDisplay | null;
  /** 변화·차이의 방향 (끝값 − 시작값, 줄 값 − 기준값의 부호) */
  direction?: Direction;
  /** 음수와 양수가 바뀐 변화. 0이 끼면 전환으로 보지 않는다 */
  signChange?: "toPositive" | "toNegative";
  /** 두 시점 (change, changeRate, maxRise, maxFall). 같은 크기의 구간이 여럿이면 모두 */
  spans?: { from: string; to: string }[];
  /** 순위 (rank, changeRank, changeRateRank) */
  rank?: { rank: number; tied: boolean; of: number };
  /** 추세 구간 수 (trend) */
  segments?: { up: number; down: number; flat: number };
  /** 기준값을 어디서 얻었는지 (baseline) */
  baselineSource?: "totalRow" | "combined";
  /** 계산하지 못한 이유나 덧붙일 내용 */
  note: string | null;
}

/** 묶음별 계산 결과 */
export interface FactSet {
  facts: Fact[];
  /** 묶음마다 기준값을 만들지 못했거나 계산을 건너뛴 이유 (화면 "고른 데이터"에 함께 보여 준다) */
  notes: { bundle: string; note: string }[];
}
