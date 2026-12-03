import type { Fact, FactSet } from "@/lib/facts/schema";
import type { Draft } from "@/lib/plan/draft-schema";
import type { RenderInput } from "@/lib/render/input";
import { renderPptx } from "@/lib/render/render-pptx";
import type { Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

import type { FilledText } from "./fill-plan";

// 최종 문장 검사 (⑥-2, 채운 뒤): 숫자 규칙, 주제 속 숫자, 증감 방향, 줄 이름, 제목 강조, 같은 데이터 차트 반복, 글자 폭, 원인 단정 (설계서 5.2, 5.3, 6.3, 10장).
// 글자 폭과 숫자는 {fact:id} 같은 긴 ID가 아니라 실제로 들어갈 글로 재야 맞아서 채운 뒤에 본다.
// 낱말 목록으로 판단하는 규칙은 모든 표현을 잡지는 못한다.

const NUMBER = /\d+(?:[.,]\d+)*/g;
// 분류 개수 같은 이름표 뒤에 붙는 말 (예: "17개 시도", "3개 항목")
const COUNT_SUFFIX = /^\s?(개국|개월|개|곳|장|가지|년|구간)/;
// 주제 숫자를 비교 기준으로 쓰는 표현 (예: "40%를 넘지 않았다", "40% 미만")
const COMPARE_AFTER = /^\s*(%p|%포인트|%|포인트|[가-힣A-Za-z]{0,6}?)\s*(을|를|이|가|에)?\s*(넘|웃돌|초과|이상|밑돌|미만|이하|보다|못 미|미치지|미달)/;
const BELOW_WORDS = /넘지 않|넘지 못|못 넘|밑돌|미만|이하|못 미|미치지 못|미달|낮/;
const ABOVE_WORDS = /넘었|넘어|넘는|넘은|웃돌|초과|이상|높/;
const UP_WORDS = /상승|증가|올랐|오른|오르|늘었|늘어|높아|높았|높고|높다|높습니다|높은|웃돌/;
const DOWN_WORDS = /하락|감소|내렸|내린|내리|줄었|줄어|낮아|낮았|낮고|낮다|낮습니다|낮은|밑돌/;
// 설계서 5.3: 데이터로 확인할 수 없는 원인을 단정하는 표현은 경고만 한다
const CAUSE_WORDS = /때문에|때문이|영향으로|덕분에|탓에|원인은|원인이/;
// 실제 값을 나타내는 fact (주제 숫자와 비교할 때 쓴다)
const LEVEL_KINDS = new Set(["value", "top", "bottom", "baseline", "sum", "share", "combinedRatio"]);

/** 최종 문장 검사 결과. issues는 재시도, warnings는 알리고 계속한다 */
export interface TextCheck {
  issues: string[];
  warnings: string[];
}

export async function checkText(options: {
  input: RenderInput;
  texts: FilledText[];
  facts: FactSet;
  draft: Draft;
  selection: Selection;
  tables: TidyTable[];
  topic: string;
}): Promise<TextCheck> {
  const { input, texts, draft, selection, tables, topic } = options;
  const facts = new Map<string, Fact>(options.facts.facts.map((f) => [f.id, f]));
  const issues: string[] = [];
  const warnings: string[] = [];

  const allowed = allowedNumbers(draft, selection, tables);
  // 주제 속 숫자 중 이름표(연도, "1인 가구"의 1, "17개 시도"의 17)가 아닌 것만 비교 기준 후보로 본다
  const topicNumbers = new Set(
    [...topic.matchAll(NUMBER)]
      .filter((m) => !isLabelNumber(allowed, toNumber(m[0]), topic.slice(m.index + m[0].length)))
      .map((m) => toNumber(m[0])),
  );
  const labels = [...new Map(draft.rowLabels.map((l) => [l.label, [] as string[]])).keys()].sort((a, b) => b.length - a.length);
  const rowsOfLabel = new Map<string, Set<string>>();
  for (const l of draft.rowLabels) {
    if (!rowsOfLabel.has(l.label)) rowsOfLabel.set(l.label, new Set());
    rowsOfLabel.get(l.label)!.add(l.row);
  }

  for (const t of texts) {
    // fact에서 채운 자리는 숫자 검사에서 뺀다
    const masked = maskSpans(t.text, t.spans);
    for (const m of masked.matchAll(NUMBER)) {
      const token = m[0];
      const end = m.index + token.length;
      const value = toNumber(token);
      if (isLabelNumber(allowed, value, masked.slice(end))) continue;
      if (topicNumbers.has(value)) {
        const problem = topicNumberIssue(t, masked.slice(end), value, facts);
        if (problem) issues.push(`${t.where}: ${problem} ("${t.text}")`);
        continue;
      }
      issues.push(`${t.where}: fact가 아닌 수치 "${token}". 숫자는 {fact:id}로만 쓴다 ("${t.text}")`);
    }

    // 증감 방향: 변화 fact와 반대 방향의 낱말만 있으면 실패
    const dirs = new Set(
      t.spans
        .map((s) => facts.get(s.fact))
        .filter((f): f is Fact => !!f && ["change", "maxRise", "maxFall", "baselineDiff"].includes(f.kind) && (f.direction === "up" || f.direction === "down"))
        .map((f) => f.direction),
    );
    if (dirs.size === 1) {
      const dir = [...dirs][0];
      const up = UP_WORDS.test(masked);
      const down = DOWN_WORDS.test(masked);
      if (dir === "up" && down && !up) issues.push(`${t.where}: 오른 값인데 하락·감소로 씀 ("${t.text}")`);
      if (dir === "down" && up && !down) issues.push(`${t.where}: 내린 값인데 상승·증가로 씀 ("${t.text}")`);
    }

    // 줄 이름: fact가 달린 문장에 나온 줄 이름은 그 문장 fact들의 근거 줄이어야 한다
    if (t.facts && t.facts.length > 0) {
      const refRows = new Set(t.facts.flatMap((id) => facts.get(id)?.refs.map((r) => r.row) ?? []));
      let rest = masked;
      for (const label of labels) {
        if (!rest.includes(label)) continue;
        rest = rest.split(label).join(" ");
        const rows = rowsOfLabel.get(label)!;
        if (![...rows].some((r) => refRows.has(r))) {
          issues.push(`${t.where}: "${label}"은 이 문장 근거 fact의 줄이 아님. 그 줄의 fact를 근거로 달거나 이름을 고친다 ("${t.text}")`);
        }
      }
    }

    if (CAUSE_WORDS.test(t.text)) warnings.push(`${t.where}: 원인을 단정하는 표현이 있음 ("${t.text}")`);
  }

  // 제목 강조: 채운 제목 안에 강조 글자가 있어야 렌더러가 칠할 수 있다
  input.plan.slides.forEach((slide, i) => {
    if ("highlight" in slide && slide.highlight && !slide.title.includes(slide.highlight)) {
      issues.push(`${i + 1}번째 슬라이드: 강조 "${slide.highlight}"가 채운 제목 "${slide.title}"에 없음`);
    }
  });

  const bundles = draft.slides.map((s) => (s.type === "chart" ? s.chart.bundle : null));
  issues.push(...repeatedChartIssues(input, bundles, selection.checklist));

  // 글자 폭: 렌더러가 한 단계 줄여도 넘치는 글 (설계서 10장).
  // 다른 문제가 있어도 함께 잰다. 문제를 한 번에 알려야 재시도 한 번에 함께 고친다 (설계서 6.4)
  const overflows = new Set<string>();
  try {
    await renderPptx(input, { onOverflow: (text) => overflows.add(text) });
  } catch {
    // 렌더링할 수 없는 초안이면 그 이유는 위 검사가 이미 알렸다. 글자 폭만 이번에 재지 못한다
  }
  for (const text of overflows) {
    const matched = texts.filter((t) => t.text === text);
    const where = matched.map((t) => t.where);
    // fact 하나로만 채운 칸은 LLM이 글을 줄일 수 없다 (표기 값은 코드가 정함). 줄이라고 하면 같은 실패를 되풀이한다.
    // 짧은 fact로 바꾸라고만 하면 질문이 요구한 실제 값·격차가 빠질 수 있어, 어디에 둘지를 알려 준다
    const factOnly = matched.length > 0 && matched.every((t) => t.spans.length === 1 && t.text.trim() === t.text.slice(t.spans[0].start, t.spans[0].end).trim());
    const advice = factOnly
      ? "fact 표기 값(단위 포함)이 이 칸보다 길다. 이 칸에는 순위처럼 표기가 짧은 fact를 쓰고, 표기가 긴 실제 값과 격차는 표나 해설·핵심 메시지 문장에 쓴다"
      : "더 짧게 쓴다";
    issues.push(`${where.length > 0 ? where.join(", ") : "이름표"}: 글이 길어 칸을 넘침. ${advice} ("${text}")`);
  }

  return { issues, warnings };
}

/**
 * 같은 데이터를 종류만 바꿔 다시 그린 차트를 찾는다 (설계서 6.3).
 * 채우기 전 검사는 묶음·종류·항목이 같을 때만 잡아서, 꺾은선과 막대로 같은 값을 두 번 그리면 통과한다.
 * 같은 묶음이라도 시점별 추이와 지역별 비교는 축이 달라 다른 차트이고, 다른 지표의 숫자가 우연히 같을 수도 있어
 * 채운 데이터의 출처·항목·단위·축 이름표·시리즈 이름·값이 모두 같을 때만 반복으로 본다.
 * 사용자가 같은 묶음에 서로 다른 차트 종류를 둘 다 요청했으면 허용한다.
 * bundles는 슬라이드마다 차트 묶음 id(차트가 아니면 null)다
 */
export function repeatedChartIssues(input: RenderInput, bundles: (string | null)[], checklist: Selection["checklist"]): string[] {
  const issues: string[] = [];
  const seen = new Map<string, number>();
  input.plan.slides.forEach((slide, i) => {
    if (slide.type !== "chart") return;
    const d = input.datasets[slide.chart.dataset];
    if (!d) return;
    const key = JSON.stringify([d.source, d.item, d.unit, d.categories, d.series.map((s) => [s.name, s.unit ?? null, s.values])]);
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, i);
      return;
    }
    const bundle = bundles[i];
    const kinds = new Set(checklist.charts.filter((c) => bundle !== null && c.bundle === bundle && c.kind !== null).map((c) => c.kind));
    if (kinds.size >= 2) return;
    issues.push(`${i + 1}번째 슬라이드: ${first + 1}번째 슬라이드와 같은 데이터(같은 항목·단위·축·값)를 차트 종류만 바꿔 다시 그림 (내용 반복). 한 번만 그리고 이 슬라이드는 다른 내용을 담는다`);
  });
  return issues;
}

/** 이름표 숫자인지: 시점 이름, 이름 속 숫자(뒤따르는 글자까지 같을 때), 분류 개수 */
function isLabelNumber(allowed: ReturnType<typeof allowedNumbers>, value: number, after: string): boolean {
  if (allowed.periods.has(value)) return true;
  if (allowed.names.has(`${value}|${after.slice(0, 1)}`)) return true;
  return allowed.counts.has(value) && COUNT_SUFFIX.test(after);
}

function toNumber(token: string): number {
  return Number(token.replace(/,/g, ""));
}

function maskSpans(text: string, spans: FilledText["spans"]): string {
  let out = text;
  for (const s of spans) out = out.slice(0, s.start) + "□".repeat(s.end - s.start) + out.slice(s.end);
  return out;
}

/** 이름표로 쓸 수 있는 숫자 (설계서 5.2): 시점 이름, 분류·항목 이름 속 숫자, 분류 개수 */
function allowedNumbers(draft: Draft, selection: Selection, tables: TidyTable[]) {
  const periods = new Set<number>();
  for (const t of tables) for (const p of t.periods) for (const m of p.matchAll(NUMBER)) periods.add(toNumber(m[0]));

  // 이름 속 숫자는 이름에서 뒤따르는 글자와 같이 나올 때만 이름표로 본다 ("1인가구"의 1은 "1인"일 때만, "1위"는 아님)
  const names = new Set<string>();
  const addName = (name: string) => {
    for (const m of name.matchAll(NUMBER)) names.add(`${toNumber(m[0])}|${name.slice(m.index + m[0].length, m.index + m[0].length + 1)}`);
  };
  const bundleTables = new Set(selection.bundles.map((b) => b.table));
  for (const t of tables) {
    if (!bundleTables.has(t.id)) continue;
    for (const item of t.items) {
      addName(item.name);
      addName(item.label);
    }
    for (const c of t.categoryNames) addName(c);
  }
  for (const b of selection.bundles) {
    const table = tables.find((t) => t.id === b.table);
    for (const id of b.rows) for (const seg of table?.rows.find((r) => r.id === id)?.path ?? []) addName(seg);
  }
  for (const l of draft.rowLabels) addName(l.label);

  const c = selection.checklist;
  const counts = new Set<number>([
    ...selection.bundles.map((b) => b.rows.length),
    ...selection.bundles.map((b) => b.periods.length),
    ...c.counts.map((x) => x.count),
    draft.sections.length,
    draft.slides.length,
    c.questions.length,
  ]);
  if (c.insightCount !== null) counts.add(c.insightCount);
  if (c.slideCount !== null) counts.add(c.slideCount);
  return { periods, names, counts };
}

/** 주제 속 숫자는 비교 기준으로 쓸 때만 통과하고, 같은 문장의 실제 값 fact로 비교가 참인지 본다 (설계서 5.2, 11.1) */
function topicNumberIssue(t: FilledText, after: string, threshold: number, facts: Map<string, Fact>): string | null {
  if (!COMPARE_AFTER.test(after)) return `주제 속 숫자 ${threshold}를 관측값처럼 씀. 주제 숫자는 비교 기준으로만 쓴다`;
  const level = t.spans.map((s) => facts.get(s.fact)).find((f) => f && f.value !== null && LEVEL_KINDS.has(f.kind));
  if (!level || level.value === null) return `비교 기준 ${threshold}를 쓸 때는 같은 문장에 실제 값 fact를 둔다`;
  const below = BELOW_WORDS.test(after);
  const above = !below && ABOVE_WORDS.test(after);
  if (!below && !above) return null;
  const inclusive = /이상|이하/.test(after);
  const truth = above ? (inclusive ? level.value >= threshold : level.value > threshold) : inclusive ? level.value <= threshold : level.value < threshold;
  return truth ? null : `실제 값 "${level.display?.slide ?? level.value}"으로 보면 기준 "${threshold}"과의 비교가 맞지 않음`;
}
