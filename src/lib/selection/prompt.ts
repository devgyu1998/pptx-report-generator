import type { TableItem, TidyRow, TidyTable, TidyValue } from "@/lib/structure/schema";

/** 데이터 선택 LLM에 주는 지시문 (설계서 4.4, 5.4) */
export const SELECTION_INSTRUCTIONS = `당신은 보고서에 쓸 데이터를 고르는 역할입니다.
사용자의 주제와 정리된 표를 보고, 주제에 답하는 데 필요한 줄·항목·시점을 정해진 JSON으로 답합니다.
숫자를 옮겨 적거나 계산하지 마세요. 줄 id, 항목 name, 시점 이름으로 가리키기만 합니다. 확인과 계산은 코드가 합니다.

## 입력 형식
- 표마다 표 id(t1 등), 분류 이름, 시점 목록, 항목(단위, 집계 방식)이 먼저 나오고, 그 아래 줄마다 "표id.줄id 분류 경로 | 빈 칸 정보"가 나옵니다.
- 숫자 값은 보내지 않습니다. 줄은 분류 경로의 뜻으로 고릅니다.
- 빈 칸 정보: 값이 없는 칸만 "항목: 시점 범위(원본 기호)"로 적습니다 (예: "1인가구: 2015~2022(-)"). 적히지 않은 항목·시점은 값이 있습니다.
  "모든 값 있음"은 그 줄의 모든 항목·시점에 값이 있다는 뜻이고, "모두 빔"은 그 항목(또는 줄 전체)에 값이 하나도 없다는 뜻입니다.
- 줄 뒤의 [단위 …]는 그 줄의 단위입니다. 항목 단위가 "줄마다 다름"이면 이 단위를 봅니다.

## 체크리스트 (checklist)
주제 원문에서 요청 조건을 뽑습니다. 주제에 적혀 있지 않은 조건은 만들지 않습니다.
- periods: 주제에 적힌 기간을 그 묶음에 들어갈 시점 이름(표의 시점 목록에 있는 글자 그대로)으로 적습니다. 표에 있어도 주제 기간 밖의 시점은 넣지 않습니다.
- items: 주제가 요구하는 항목을 그 묶음의 항목 name으로 적습니다.
- scopes: 주제에 적힌 범위(지역 등)를 글로 적습니다.
- counts: 주제에 개수가 적혀 있으면(예: "17개 시도") 그 묶음에 들어갈 줄 수를 적습니다.
- charts: 주제가 요청한 차트를 그 차트에 쓸 묶음과 함께 적습니다. kind는 주제가 차트 종류를 지정했을 때만 적고, 지정하지 않았으면 null입니다.
  - line: 선 차트 / anyBar: 방향을 말하지 않은 막대 차트 / column: 세로 막대 / bar: 가로 막대 / doughnut: 도넛·원 / dumbbell: 두 시점 비교 점 차트 / bubble: 버블
- questions: 주제가 답을 요구하는 질문을 적습니다.
- insightCount, slideCount: 주제에 시사점 개수, 장수(표지 포함)가 적혀 있으면 그 수, 없으면 null.
- text에는 그 조건의 근거가 된 주제 원문 부분을 적습니다.
- bundle에는 그 조건을 적용할 묶음 id를 적습니다.

## 데이터 묶음 (bundles)
용도마다 묶음 하나를 만듭니다 (예: 전국 연도별 추이, 시도별 비교).
- 묶음 하나는 표 하나에서만 고릅니다. table에 그 표 id를 적습니다.
- rows: 비교·추이에 쓸 줄 id. 표 id는 table에 적었으므로 줄 id만 적습니다(예: "t1.r5"가 아니라 "r5"). 비교 대상은 열 위치나 분류 단계가 아니라 주제의 뜻으로 고릅니다.
  같은 열에 의미가 다른 단계가 섞여 있을 수 있습니다(예: 통합된 지역 아래에 이전 지역이 따로 있음).
- 순위·1위·최댓값·차이는 코드가 계산합니다. 주제가 "가장 높은 곳"을 물어도 비교 대상 전체를 고릅니다.
- 같은 줄을 두 번 넣거나, 상위 줄과 그 하위 줄을 함께 넣지 않습니다.
- 한 묶음의 줄은 단위가 같아야 합니다. 줄 단위가 다른 줄(예: 기준 시점이 다른 지수)은 같은 묶음에 넣지 않습니다.
- items, periods: 그 묶음에 쓸 항목 name과 시점 이름. 고른 줄의 그 항목·시점 값이 모두 있어야 합니다.
- coverage: 여러 줄을 고른 묶음에서, 주제가 요구한 비교 범위를 적습니다. 고른 줄이 아니라 주제 문장을 보고 정합니다.
  - all: 주제가 어떤 전체를 빠짐없이 비교하라고 함 (예: "17개 시도별 비교" → 시도 전체)
  - subset: 주제가 이름을 들어 일부만 비교하라고 함 (예: "서울과 부산", "한국·일본·미국")
  - 줄이 하나뿐인 묶음은 null
- totalRow: coverage가 all이면, 고른 줄들을 모두 합친 범위의 줄(예: 17개 시도를 고르면 전국)이 표에 있을 때 반드시 그 줄 id를 적습니다. subset이거나 줄이 하나면 null.
  합계 줄은 비교 대상이 아니라 확인용이므로 rows에 넣지 않습니다. 코드가 고른 줄의 합과 합계 줄을 맞춰 보고, 빠지거나 겹친 줄을 찾습니다.
- totalMissingReason: coverage가 all인데 표에 그런 합계 줄이 없어 totalRow를 null로 두면 그 이유. 그 밖에는 null.
- reason: 이 줄들을 고른 이유. 화면에 그대로 보이므로 줄 id(r5 등) 대신 줄 이름으로 씁니다.

## 추가 계산 (extraCalculations)
주제에 답하려면 표에 없는 값이 필요할 때만 적습니다. 계산은 코드가 합니다.
- sum(고른 줄의 합계), share(합계에서 각 줄의 비중): 더할 수 있는 항목(additive)에만.
- combinedRatio(분자 합 ÷ 분모 합으로 다시 계산한 비율): 분자·분모 비율 항목(ratio)에만.
- 그 밖의 항목(other)은 합치지 않습니다.

## 만들 수 없을 때 (unavailable)
- 표에 주제에 답할 데이터가 없으면(기간·항목·범위가 없거나 값이 비어 있음) unavailable에 이유와 부족한 것을 적습니다.
- 주제가 전체값(기준값)과의 비교를 요구하는데, 합계 줄이 없고 항목이 분자·분모 없는 비율이면 기준값을 만들 수 없으므로 unavailable로 답합니다.
- 만들 수 있으면 unavailable은 null입니다.`;

/** 주제·옵션과 정리된 표를 LLM에 보낼 글로 바꾼다 (설계서 4.4: 정리된 표의 모든 줄, 줄마다 번호, 항목 메모. 숫자 값은 빼고 빈 칸 정보만) */
export function buildSelectionPrompt(options: { topic: string; audience: string | null; tables: TidyTable[] }): string {
  const { topic, audience, tables } = options;
  return [
    `## 주제\n${topic}`,
    `## 대상 독자\n${audience ?? "(지정 안 함)"}`,
    `## 정리된 표\n\n${tables.map(describeTable).join("\n\n")}`,
  ].join("\n\n");
}

function describeTable(table: TidyTable): string {
  const lines = [
    `### 표 ${table.id} (원본: ${table.sources.map((s) => `${s.file} / ${s.sheet}`).join(", ")})`,
    `분류: ${table.categoryNames.length > 0 ? table.categoryNames.join(" > ") : "(없음)"}`,
    `시점: ${table.periods.join(", ") || "(없음)"} (주기 ${table.frequency})`,
    "항목:",
    ...table.items.map((item) => `- ${describeItem(item)}`),
    "줄:",
    ...table.rows.map((row) => describeRow(table, row)),
  ];
  return lines.join("\n");
}

function describeItem(item: TableItem): string {
  const unit = item.unit ?? "줄마다 다름(줄의 [단위] 참고)";
  const aggregation =
    item.aggregation === "additive"
      ? "더할 수 있음(additive)"
      : item.aggregation === "ratio"
        ? `분자·분모 비율(ratio) = ${item.numerator} ÷ ${item.denominator} × ${item.multiplier ?? 1}`
        : "합치지 않음(other)";
  return `${item.name} (원본: ${item.label.trim()}) | 단위 ${unit} | ${aggregation}`;
}

/**
 * 줄 하나를 "분류 경로 | 빈 칸 정보"로 쓴다.
 * 숫자 값은 보내지 않는다. 줄은 뜻으로 고르고 비교·검산은 코드가 원본 값으로 하므로 LLM에 값이 필요 없고,
 * 값을 빼면 입력이 크게 줄어든다 (예시 1에서 줄 부분이 약 11만 자 → 1만 자).
 * 값이 빈 칸은 알려야 값이 있는 줄을 고를 수 있으므로, 이어진 시점 범위와 원본 기호로 줄여 적는다
 */
function describeRow(table: TidyTable, row: TidyRow): string {
  const path = row.path.length > 0 ? row.path.join(" > ") : "(분류 없음)";
  const unit = row.unit ? ` [단위 ${row.unit}]` : "";
  const gaps = table.items.map((item) => ({ name: item.name, ranges: missingRanges(table.periods, row.values[item.name] ?? {}) }));
  const withGaps = gaps.filter((g) => g.ranges.length > 0);
  let status: string;
  if (withGaps.length === 0) {
    status = "모든 값 있음";
  } else if (withGaps.length === gaps.length && gaps.every((g) => g.ranges.length === 1 && g.ranges[0].whole) && new Set(gaps.map((g) => g.ranges[0].symbol)).size === 1) {
    status = `모든 항목 모두 빔(${gaps[0].ranges[0].symbol})`;
  } else {
    status = withGaps
      .map((g) => `${g.name}: ${g.ranges.map((r) => (r.whole ? `모두 빔(${r.symbol})` : `${r.label}(${r.symbol})`)).join(", ")}`)
      .join(" | ");
  }
  return `${table.id}.${row.id} ${path}${unit} | ${status}`;
}

/** 값이 빈 시점을, 이어지고 기호가 같은 것끼리 묶는다 (예: 2015~2022(-)) */
function missingRanges(
  periods: string[],
  byPeriod: Record<string, TidyValue>,
): { label: string; symbol: string; whole: boolean }[] {
  const ranges: { from: number; to: number; symbol: string }[] = [];
  periods.forEach((period, i) => {
    const v = byPeriod[period];
    if (v && v.value !== null) return;
    const symbol = v ? v.raw.trim() || "빈칸" : "칸 없음";
    const last = ranges.at(-1);
    if (last && last.to === i - 1 && last.symbol === symbol) last.to = i;
    else ranges.push({ from: i, to: i, symbol });
  });
  return ranges.map((r) => ({
    label: r.from === r.to ? periods[r.from] || "값" : `${periods[r.from]}~${periods[r.to]}`,
    symbol: r.symbol,
    whole: r.from === 0 && r.to === periods.length - 1,
  }));
}

/** 확인에 걸렸을 때 다시 보내는 글 (설계서 4.4: 맞지 않으면 이유를 붙여 다시 받는다) */
export function buildSelectionFeedback(issues: string[]): string {
  return `위 데이터 선택을 코드가 확인했더니 다음 문제가 있었습니다.\n${issues
    .map((issue) => `- ${issue}`)
    .join("\n")}\n\n문제를 고친 데이터 선택 전체를 다시 답하세요.`;
}
