import type { Fact, FactSet } from "@/lib/facts/schema";
import type { Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

/** 구성안 LLM에 주는 지시문 (설계서 5.2, 5.3, 5.4, 6장) */
export const PLAN_INSTRUCTIONS = `당신은 통계 보고서 PPT의 구성안을 쓰는 역할입니다.
주제, 체크리스트, 고른 데이터 묶음, 코드가 계산한 핵심 수치(fact)를 보고 슬라이드 구성과 문장을 정해진 JSON으로 답합니다.
숫자는 코드가 채웁니다. 당신은 숫자를 직접 쓰지 않고 fact id로 가리킵니다.

## 숫자 규칙 (가장 중요)
- 문장 속 숫자는 모두 {fact:id}로 씁니다. 코드가 표기 값(예: 36.1%, 8.9%p, 1위, 10)으로 바꿉니다. 부호가 필요하면 {fact:id:signed} (예: +8.9%p).
- 순위("1위"), 개수("10곳"의 10), 차이, 비중도 fact입니다. "1위", "2위"를 직접 쓰지 말고 순위 fact를 쓰거나 이름으로 말합니다.
- 직접 써도 되는 숫자: 연도·시점 이름(2015년, 2020→2021년), 분류·항목 이름 속 숫자(1인 가구), 분류 개수(17개 시도).
- 주제에 나온 기준 숫자(예: "40%를 넘었나?")는 비교 기준으로만 씁니다. 같은 문장에 실제 값 fact를 두고 "{fact:id}로 40%를 넘지 않았다"처럼 씁니다. "40%였다"처럼 관측값으로 쓰면 안 됩니다.
- fact 표기 값을 보고 숫자를 옮겨 적으면 안 됩니다. 반드시 {fact:id}로 씁니다.

## 문장과 근거 (설계서 5.3)
- 주장을 담는 글 칸은 { "text": 문장, "facts": [근거 fact id] }입니다. 한 칸에는 한 문장을 씁니다.
- text에 쓴 {fact:id}는 모두 facts에도 넣습니다.
- 숫자가 없어도 수치·순위·추세·비교를 말하면 근거 fact를 답니다. 예: "가장 높다" → 1위 fact, "매년 상승" → 모든 구간 상승인 추세 fact.
- "매년·꾸준히·한 해도 빠지지 않고 상승"은 추세 fact가 "N구간 모두 상승"일 때만 씁니다.
- 추세 fact(표기 예: "9구간 모두 상승")는 facts에 근거로 달고, 문장은 "매년 올랐습니다"처럼 자연스럽게 씁니다. 그 표기를 {fact:id}로 문장에 넣으면 "상승 상승했습니다"처럼 말이 겹칩니다.
- "매년 같았다", "줄곧 1위"처럼 여러 시점을 묶는 말은 모든 시점의 근거 fact를 달 수 있을 때만 씁니다. 아니면 근거가 확인된 시점으로 한정해 씁니다.
- 연결 문장("이어서 지역별로 살펴보겠습니다")은 facts를 빈 목록으로 둡니다.
- 목차·진행 안내 문장(발표자 노트 포함)은 순서만 씁니다. 예: "먼저 나라별 값을 보고, 이어서 결과를 정리합니다". 격차·최고·가장 같은 비교 낱말을 넣으면 주장으로 읽혀 근거를 요구받습니다.
- 증가·감소 방향은 fact의 방향(up/down)과 맞게 씁니다.
- 데이터로 확인할 수 없는 원인·수요·효과·전망을 쓰지 않습니다. "~때문에", "~영향으로"처럼 단정하지 않고, "가능성이 있다"를 붙여 덧붙이지도 않습니다.
- 차이가 작으면 작다고 쓰고 과장하지 않습니다.
- 문장에 지역 같은 줄 이름을 쓸 때는 rowLabels의 이름을 그대로 쓰고, 그 줄이 근거 fact의 "줄"에 있어야 합니다.

## 구성 (설계서 6장)
- 순서: 표지(cover) → 요약(summary, 선택) → 목차(toc, 필수) → 내용 슬라이드.
- 장수: 체크리스트 slideCount가 있으면 정확히 그 장수, 없으면 표지 포함 6장. 목차도 장수에 들어갑니다.
- sections: 목차 항목. 내용 슬라이드는 section에 항목 id를 적고, 모든 항목에 슬라이드가 하나 이상 있어야 합니다. description은 근거가 필요 없는 안내 문장입니다.
- 이름표 칸(subtitle, label, caption, centerLabel, listLabel, kind, 목차 항목)은 글자만 씁니다. {fact:id}를 쓰지 않습니다.
- 차트·표 슬라이드의 subtitle에는 단위를 쓰지 않습니다. 코드가 데이터 단위를 "(단위: …)"로 붙입니다.
- 모든 글은 한국어로 씁니다. report.kind는 표지 머리말에 찍히는 보고서 종류 이름입니다 (예: "통계 브리핑").
- 발표자 노트(notes)는 모든 슬라이드에 문장 목록으로 씁니다. 발표하듯 차트 읽는 법과 숫자의 의미를 설명하고, 숫자·근거 규칙은 본문과 같습니다.
- 같은 차트(같은 묶음·종류·항목)나 같은 제목을 두 번 쓰지 않습니다. 표지·요약은 다른 슬라이드의 핵심 수치를 다시 써도 됩니다.
- 글은 짧게 씁니다. 제목 30자, 해설 문장 45자, 핵심 메시지 70자 안팎. 칸을 넘치면 다시 쓰게 됩니다.
- 표기가 긴 fact(단위가 길거나 자릿수가 많은 값)는 좁은 값 칸(표지 keyNumbers, 요약 metrics, 수치 카드 value, 오른쪽 해설 value)에 넣지 않습니다. 좁은 칸에는 순위·비율처럼 표기가 짧은 fact를 쓰고, 실제 값과 격차는 표나 해설·핵심 메시지 문장에 씁니다. 질문이 요구한 실제 값과 격차는 빠뜨리지 않습니다.
- highlight: 제목 중 강조색으로 칠할 부분. 제목 text 안에 그대로 있는 부분이어야 하고, {fact:id}를 써도 됩니다. 없으면 빈 글자("").

## 슬라이드 종류
슬라이드마다 공통 칸(type, section, header, notes)을 쓰고, type과 같은 이름의 블록 하나만 채웁니다. 나머지 블록은 null입니다.
- header: { title, highlight, subtitle }. 표지(cover)만 null
- section: 내용 슬라이드의 목차 항목 id. 표지·요약·목차는 ""
- cover 블록: keyNumbers(핵심 수치 1~3개, 예 "전국 {fact:id}")
- summary 블록: heading(한 문장), metrics(정확히 3개: value는 {fact:id} 하나, caption은 설명), intro(1~3문장)
- toc: 블록 없음 (목차 내용은 코드가 sections로 만듭니다)
- metrics 블록: cards(수치 카드 2~4개: label, value, caption) + commentary(label, heading, body)
- chart 블록: { layout, spec(차트 지정), commentary, keyMessage, donut }
  - layout "right": 차트 + 오른쪽 해설. spec.kind는 line, column, bar, doughnut. commentary(label, value, heading, body)를 채우고 keyMessage·donut은 null. value는 핵심 수치 {fact:id} 하나이고, heading은 그 수치를 되풀이하지 않고 뜻을 말하는 문장입니다
  - layout "full": 넓은 차트 + keyMessage. kind는 모두 가능. commentary·donut은 null
  - layout "donut": 도넛 + 항목 목록 + keyMessage. kind는 doughnut. donut(centerValue, centerLabel, listLabel)을 채우고 commentary는 null
- table 블록: { spec, keyMessage }. spec은 { bundle, item(항목 하나), header(첫 열 머리글: 첫 열에 들어가는 것, 예 "시도", "연도"), highlightRow(없으면 "") }
- insight 블록: items(관찰 → 제안). 관찰은 데이터로 확인할 수 있는 사실(근거 필수), 제안은 확인된 관찰을 근거로 다음에 조사하거나 시도할 기획 행동입니다.

## 차트 지정
- chart 블록의 spec: { kind, bundle(묶음 id), item(항목 name, 버블이면 ""), bubbleItems(버블만 [가로, 세로, 크기] 항목 name 3개, 그 밖에는 []), highlightRow(강조할 줄 id, 없으면 "") }
- 값·이름·단위·출처는 코드가 묶음에서 채웁니다.
- 묶음 모양에 맞는 차트만 씁니다.
  - 한 줄 × 여러 시점: line, column
  - 여러 줄 × 한 시점: column, bar. doughnut은 더할 수 있는(additive) 항목이고 coverage가 all일 때만
  - 여러 줄 × 두 시점: dumbbell, column, bar
  - 여러 줄 × 여러 시점(3개 이상): line
  - 여러 줄 × 한 시점, 항목 3개: bubble
  - 한 줄 × 한 시점(값 하나)은 차트로 그리지 않고 수치 카드나 문장으로 씁니다.
- 체크리스트 charts의 묶음마다 그 묶음의 차트를 하나 이상 넣습니다.
- 두 시점을 column·bar로 그릴 때는 highlightRow를 ""로 둡니다 (줄 강조를 칠할 수 없음). 줄을 강조하려면 dumbbell을 씁니다.

## 줄 이름 (rowLabels)
- 차트·표에 쓰는 묶음의 모든 줄에 { bundle, row, label }을 적습니다.
- label은 그 줄 분류 경로의 마디 중 같은 묶음의 다른 줄과 구별되는 가장 짧은 것 하나를 씁니다 (예: "서울특별시 > 소계 > 소계" → "서울특별시", "A도 > B시" → "B시"). 마디 하나로 구별되지 않을 때만 여러 마디를 순서대로 띄어 씁니다. "소계", "계"처럼 뜻 없는 마디는 쓰지 않습니다.
- 한 묶음 안에서 이름이 겹치지 않아야 합니다.

## 질문별 답 위치 (answers)
- 체크리스트 questions마다 { question(질문 글 그대로), slide(답한 슬라이드 번호, 표지가 1번), facts(답이 되는 fact id) }를 적습니다.
- 그 fact는 그 슬라이드 본문(노트 말고)에 실제로 써야 합니다.
- 체크리스트 insightCount가 있으면 시사점(items)을 정확히 그 개수만큼 씁니다.`;

/** 주제와 고른 데이터·fact를 구성안 LLM에 보낼 글로 바꾼다 */
export function buildPlanPrompt(options: {
  topic: string;
  audience: string | null;
  selection: Selection;
  tables: TidyTable[];
  facts: FactSet;
}): string {
  const { topic, audience, selection, tables, facts } = options;
  return [
    `## 주제\n${topic}`,
    `## 대상 독자\n${audience ?? "(지정 안 함)"}`,
    `## 체크리스트\n${JSON.stringify(selection.checklist, null, 1)}`,
    `## 데이터 묶음과 fact\n\n${selection.bundles.map((b) => describeBundle(b, tables, facts)).join("\n\n")}`,
  ].join("\n\n");
}

function describeBundle(bundle: Selection["bundles"][number], tables: TidyTable[], facts: FactSet): string {
  const table = tables.find((t) => t.id === bundle.table);
  const items = bundle.items.map((name) => {
    const item = table?.items.find((i) => i.name === name);
    const aggregation = item?.aggregation === "additive" ? "더할 수 있음(additive)" : item?.aggregation === "ratio" ? "비율(ratio)" : "합치지 않음(other)";
    return `${name} (단위 ${item?.unit ?? "줄마다 다름"}, ${aggregation})`;
  });
  const rows = bundle.rows.map((id) => `- ${id}: ${table?.rows.find((r) => r.id === id)?.path.join(" > ") ?? "(없음)"}`);
  const mine = facts.facts.filter((f) => f.bundle === bundle.id);
  const notes = facts.notes.filter((n) => n.bundle === bundle.id).map((n) => `- ${n.note}`);
  return [
    `### 묶음 ${bundle.id}: ${bundle.purpose}`,
    `모양: ${bundle.rows.length}줄 × ${bundle.periods.length}시점 | 비교 범위(coverage): ${bundle.coverage ?? "줄 하나"} | 합계 줄: ${bundle.totalRow ?? "없음"}`,
    `항목: ${items.join(", ")}`,
    `시점: ${bundle.periods.join(", ")}`,
    "줄 (id: 분류 경로):",
    ...rows,
    `fact (id | 종류 | 무엇 | 표기 | 방향 | 줄):`,
    ...mine.map((f) => describeFact(f, bundle.rows.length)),
    ...(notes.length > 0 ? ["메모:", ...notes] : []),
  ].join("\n");
}

/**
 * fact 한 줄. 표기 값은 크기를 보고 과장하지 않도록(설계서 5.3) 보내고, 줄 id는 "어디가 1위인가"에 답할 수 있게 보낸다.
 * 근거 줄이 묶음 전체면 길어지므로 "묶음 전체"로 줄인다
 */
function describeFact(f: Fact, rowCount: number): string {
  const rows = [...new Set(f.refs.map((r) => r.row))];
  const rowText = rows.length >= rowCount && rowCount > 2 ? "묶음 전체" : rows.join(",");
  const display = f.display ? f.display.slide : `계산 못 함: ${f.note ?? ""}`;
  return `${f.id} | ${f.kind} | ${f.label} | ${display} | ${f.direction ?? "-"} | ${rowText}`;
}

/** 검사에 걸렸을 때 다시 보내는 글 (설계서 10장: 문제를 지적해서 재시도) */
export function buildPlanFeedback(issues: string[]): string {
  return `위 구성안을 코드가 검사했더니 다음 문제가 있었습니다.\n${issues
    .map((issue) => `- ${issue}`)
    .join("\n")}\n\n문제를 고친 구성안 전체를 다시 답하세요.`;
}
