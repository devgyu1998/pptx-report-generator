import type { FactDisplay } from "./schema";

// 설계서 5.1: fact마다 표기 값을 코드가 정한다 (슬라이드용, 발표자 노트용).

/** 증감률·비중은 소수 첫째 자리까지 쓴다 */
export const RATE_DECIMALS = 1;

/**
 * 단위 글자로 차이의 단위를 정한다. 출처별 규칙이 아니라 단위를 적는 일반적인 방식만 본다.
 * percent = "%"로 시작 (예: "%", "% of internal resources") → 차이는 %p
 * index = 기준 시점을 100으로 둔 지수 (예: "2020=100") → 차이는 포인트
 * plain = 그 밖 (가구, 명, 백만달러 등) → 차이도 같은 단위
 */
export type UnitKind = "percent" | "index" | "plain";

export function unitKind(unit: string): UnitKind {
  const text = unit.trim();
  if (text.startsWith("%")) return "percent";
  if (/=\s*100\b/.test(text)) return "index";
  return "plain";
}

/**
 * 원본 칸 글자에 보이는 소수 자릿수 (예: "36.1" → 1, "1,744,070" → 0).
 * 지수 표기는 지수까지 반영한다 (예: "1e-3" → 3, "1.25E+2" → 0).
 * CSV에 지수로 적혀 있거나, XLSX의 아주 작은 수를 글자로 바꾸면 "1e-7"처럼 되기 때문이다.
 * 지수를 빼고 세면 0.001 같은 값의 차이를 정수로 반올림해 0으로 만든다
 */
export function rawDecimals(raw: string): number {
  const text = raw.trim().replace(/,/g, "");
  const match = text.match(/^[-+]?\d*(?:\.(\d*))?(?:[eE]([-+]?\d+))?/);
  const fraction = match?.[1]?.length ?? 0;
  const exponent = match?.[2] ? Number(match[2]) : 0;
  return Math.max(0, fraction - exponent);
}

/**
 * 자릿수에 맞춰 반올림한다. 원본 자릿수가 d인 두 값의 차이·합은 정확히 소수 d자리이므로,
 * 이 반올림은 값을 바꾸지 않고 계산 오차만 지운다 (예: 28.6 − 27.9 = 0.7000000000000028 → 0.7)
 */
export function roundTo(value: number, digits: number): number {
  const f = 10 ** digits;
  const rounded = Math.round(value * f) / f;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * 원본 자릿수로 지울 수 없는 계산 값(증감률, 합친 비율 등)을 비교할 때 계산 오차만 지운다.
 * 순위와 공동 순위는 표시용 반올림 전 값으로 정해야 하므로, 표시 자릿수가 아니라 유효 숫자 12자리로 맞춘다
 */
export function cleanFloat(value: number): number {
  const cleaned = Number(value.toPrecision(12));
  return Object.is(cleaned, -0) ? 0 : cleaned;
}

/** 천 단위 쉼표와 고정 소수 자릿수 */
export function formatNumber(value: number, digits: number): string {
  const fixed = roundTo(value, digits).toFixed(digits);
  const [int, frac] = fixed.split(".");
  const sign = int.startsWith("-") ? "-" : "";
  const grouped = int.replace("-", "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${grouped}${frac ? `.${frac}` : ""}`;
}

/** 숫자 뒤에 단위를 붙인다. 영문 단위는 띄어 쓴다 (예: "12.3 billion cubic meters") */
function withUnit(number: string, unit: string): string {
  if (!unit) return number;
  return /^[A-Za-z]/.test(unit) ? `${number} ${unit}` : `${number}${unit}`;
}

/** 관측값·기준값의 단위 표기. 백분율은 "%"만, 지수는 기준 표기("2020=100")를 붙이지 않는다 (기준은 부제의 단위로 보여 준다) */
function valueUnit(unit: string): string {
  const kind = unitKind(unit);
  if (kind === "percent") return "%";
  if (kind === "index") return "";
  return unit.trim();
}

function signOf(value: number): string {
  return value > 0 ? "+" : value < 0 ? "-" : "";
}

/** 관측값·기준값·합계 표기 (예: "36.1%", "1,880,776.9백만달러") */
export function displayValue(value: number, digits: number, unit: string): FactDisplay {
  const text = withUnit(formatNumber(value, digits), valueUnit(unit));
  return { slide: text, notes: text, signed: text };
}

/**
 * 변화량·차이 표기. 크기만 쓰고 방향은 fact의 direction으로 둔다.
 * 백분율의 차이는 %p(노트는 %포인트), 지수의 차이는 포인트, 그 밖은 원래 단위다.
 * 격차처럼 방향이 없는 차이는 signed에도 부호를 붙이지 않는다 (directed = false)
 */
export function displayDiff(value: number, digits: number, unit: string, directed = true): FactDisplay {
  const size = formatNumber(Math.abs(value), digits);
  const kind = unitKind(unit);
  const slideUnit = kind === "percent" ? "%p" : kind === "index" ? "포인트" : unit.trim();
  const notesUnit = kind === "percent" ? "%포인트" : slideUnit;
  return {
    slide: withUnit(size, slideUnit),
    notes: withUnit(size, notesUnit),
    signed: `${directed ? signOf(value) : ""}${withUnit(size, slideUnit)}`,
  };
}

/** 증감률 표기: 단위는 항상 %, 소수 첫째 자리. 크기만 쓰고 방향은 direction으로 둔다 */
export function displayRate(value: number): FactDisplay {
  const size = `${formatNumber(Math.abs(value), RATE_DECIMALS)}%`;
  return { slide: size, notes: size, signed: `${signOf(value)}${size}` };
}

/** 비중 표기: %, 소수 첫째 자리 */
export function displayShare(value: number): FactDisplay {
  const text = `${formatNumber(value, RATE_DECIMALS)}%`;
  return { slide: text, notes: text, signed: text };
}

/** 순위 표기 (예: "1위", "공동 6위") */
export function displayRank(rank: number, tied: boolean): FactDisplay {
  const text = `${tied ? "공동 " : ""}${rank}위`;
  return { slide: text, notes: text, signed: text };
}

/** 개수 표기. 세는 말(곳, 개국 등)은 분류에 따라 달라 구성안 문장에서 붙인다 */
export function displayCount(count: number): FactDisplay {
  const text = String(count);
  return { slide: text, notes: text, signed: text };
}
