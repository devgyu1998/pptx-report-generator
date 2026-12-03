import type { Fact, FactSet } from "@/lib/facts/schema";
import type { Draft, DraftSlide, Sentence } from "@/lib/plan/draft-schema";
import type { Bundle, Checklist, Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

import { FACT_PATTERN } from "./fill-plan";

// 초안 검사 (⑥-1, 채우기 전): 참조·형식·순서·요청 조건·반복을 본다 (설계서 5.3, 5.4, 6.1, 10장).
// 숫자 규칙·증감 방향·글자 폭은 채운 문장으로 봐야 정확해서 최종 문장 검사(check-text.ts)에서 본다.

// 주장으로 읽히는 낱말. 이 낱말이 있는데 근거 fact가 없으면 근거 없는 주장으로 본다 (설계서 5.3).
// 낱말 목록이라 모든 표현을 잡지는 못한다. "차이", "높은"처럼 연결 문장·제안에 흔한 말은 넣지 않는다
const CLAIM_WORDS =
  /가장|1위|최하위|최고|최저|상승|하락|증가|감소|올랐|내렸|늘었|줄었|높았|낮았|높다|낮다|높고|낮고|높습니다|낮습니다|높아|낮아|매년|해마다|꾸준히|격차|웃돌|밑돌/;
// "매년 상승"류: 모든 연속 구간을 확인한 추세 fact가 있어야 한다 (설계서 5.3, 11.1)
const EVERY_PERIOD = /매년|해마다|한 해도 빠지지 않고|꾸준히|계속/;
const UP_WORDS = /상승|증가|올랐|오른|오르|늘었|늘어|높아/;
const DOWN_WORDS = /하락|감소|내렸|내린|내리|줄었|줄어|낮아/;

/** 문장 하나와 위치. 이름표 칸은 sentence가 null이다 */
interface DraftText {
  where: string;
  page: number | null;
  text: string;
  sentence: Sentence | null;
  /** 시사점 제안: 관찰에서 이어지는 기획 행동이라 근거를 요구하지 않는다 (설계서 5.3) */
  proposal: boolean;
  notes: boolean;
}

/** 초안의 모든 글을 위치와 함께 꺼낸다 */
function draftTexts(draft: Draft): DraftText[] {
  const out: DraftText[] = [];
  const s = (sentence: Sentence, where: string, page: number | null, extra: Partial<DraftText> = {}) =>
    out.push({ where, page, text: sentence.text, sentence, proposal: false, notes: false, ...extra });
  const p = (text: string, where: string, page: number | null) =>
    out.push({ where, page, text, sentence: null, proposal: false, notes: false });

  p(draft.report.kind, "보고서 종류", null);
  s(draft.report.title, "보고서 제목", null);
  s(draft.report.subtitle, "보고서 부제", null);
  draft.sections.forEach((sec, i) => {
    p(sec.title, `${i + 1}번째 목차 항목 제목`, null);
    p(sec.description, `${i + 1}번째 목차 항목 설명`, null);
  });
  draft.slides.forEach((slide, i) => {
    const page = i + 1;
    const at = `${page}번째 슬라이드`;
    slide.notes.forEach((n, j) => s(n, `${at} 발표자 노트 ${j + 1}번째 문장`, page, { notes: true }));
    if (slide.type === "cover") {
      slide.keyNumbers.forEach((k, j) => s(k, `${at} 핵심 수치 ${j + 1}`, page));
      return;
    }
    s(slide.title, `${at} 제목`, page);
    p(slide.subtitle, `${at} 부제`, page);
    switch (slide.type) {
      case "summary":
        s(slide.heading, `${at} 머리 문장`, page);
        slide.metrics.forEach((m, j) => {
          s(m.value, `${at} 핵심 수치 ${j + 1}`, page);
          p(m.caption, `${at} 핵심 수치 ${j + 1} 설명`, page);
        });
        slide.intro.forEach((t, j) => s(t, `${at} 도입 ${j + 1}번째 문장`, page));
        break;
      case "metrics":
        slide.cards.forEach((c, j) => {
          p(c.label, `${at} 카드 ${j + 1} 이름`, page);
          s(c.value, `${at} 카드 ${j + 1} 값`, page);
          p(c.caption, `${at} 카드 ${j + 1} 설명`, page);
        });
        p(slide.commentary.label, `${at} 해설 이름`, page);
        s(slide.commentary.heading, `${at} 해설 머리 문장`, page);
        slide.commentary.body.forEach((t, j) => s(t, `${at} 해설 ${j + 1}번째 문장`, page));
        break;
      case "chart":
        if (slide.layout === "right") {
          p(slide.commentary.label, `${at} 해설 이름`, page);
          s(slide.commentary.value, `${at} 해설 값`, page);
          s(slide.commentary.heading, `${at} 해설 머리 문장`, page);
          slide.commentary.body.forEach((t, j) => s(t, `${at} 해설 ${j + 1}번째 문장`, page));
        } else {
          s(slide.keyMessage, `${at} 핵심 메시지`, page);
          if (slide.layout === "donut") {
            s(slide.centerValue, `${at} 도넛 가운데 값`, page);
            p(slide.centerLabel, `${at} 도넛 가운데 이름`, page);
            p(slide.listLabel, `${at} 항목 목록 이름`, page);
          }
        }
        break;
      case "table":
        p(slide.table.header, `${at} 표 머리글`, page);
        s(slide.keyMessage, `${at} 핵심 메시지`, page);
        break;
      case "insight":
        slide.items.forEach((item, j) => {
          s(item.observation, `${at} 시사점 ${j + 1} 관찰`, page);
          s(item.proposal, `${at} 시사점 ${j + 1} 제안`, page, { proposal: true });
        });
        break;
    }
  });
  return out;
}

function factIdsIn(text: string): string[] {
  return [...text.matchAll(FACT_PATTERN)].map((m) => m[1]);
}

/** 이름이 원본 경로의 마디 하나이거나, 여러 마디를 순서대로 이은 것인지 본다 */
function labelFromPath(label: string, path: string[]): boolean {
  const words = label.trim().split(/\s+/);
  let at = 0;
  for (const word of words) {
    const found = path.indexOf(word, at);
    if (found < 0) return false;
    at = found + 1;
  }
  return true;
}

/** 차트가 묶음 모양에 맞는지 (설계서 6.3). 맞지 않으면 이유를 돌려준다 */
function chartShapeIssue(kind: string, bundle: Bundle, table: TidyTable, itemName: string | null, bubble: boolean): string | null {
  const r = bundle.rows.length;
  const p = bundle.periods.length;
  const shape = `${r}줄 × ${p}시점`;
  if (bubble) return kind === "bubble" && r > 1 && p === 1 ? null : `버블은 여러 줄 × 한 시점에 항목 3개가 필요함 (지금 ${shape})`;
  if (kind === "bubble") return "버블은 bubbleItems로 항목 3개를 지정해야 함";
  const allowed: string[] =
    r === 1 && p > 1 ? ["line", "column"] : r > 1 && p === 1 ? ["column", "bar", "doughnut"] : r > 1 && p === 2 ? ["dumbbell", "column", "bar"] : r > 1 && p > 2 ? ["line"] : [];
  if (!allowed.includes(kind)) {
    return allowed.length === 0
      ? `${shape} 묶음은 차트로 그리지 않음 (값 하나는 수치 카드나 문장으로 씀)`
      : `${shape} 묶음에는 ${allowed.join("·")} 차트만 쓸 수 있음 (지금 ${kind})`;
  }
  if (kind === "doughnut") {
    // 설계서 4.3: 도넛은 더할 수 있는 값만. 부분을 다 더해야 전체가 되도록 전체를 고른(all) 비교일 때만 쓴다 (설계서 6.3)
    const item = table.items.find((i) => i.name === itemName);
    if (item?.aggregation !== "additive" || bundle.coverage !== "all") {
      return "도넛은 더할 수 있는 항목이고 전체를 고른(all) 비교일 때만 쓸 수 있음";
    }
  }
  return null;
}

/** 이 슬라이드 본문(노트 제외)에 근거로 쓴 fact */
function slideBodyFacts(texts: DraftText[], page: number): Set<string> {
  const used = new Set<string>();
  for (const t of texts) {
    if (t.page !== page || t.notes) continue;
    for (const id of factIdsIn(t.text)) used.add(id);
    for (const id of t.sentence?.facts ?? []) used.add(id);
  }
  return used;
}

/**
 * 초안을 검사하고 문제 목록을 돌려준다. 빈 목록이면 통과다.
 * 문제는 LLM에게 그대로 피드백한다 (설계서 10장: 문제를 지적해서 재시도).
 */
export function checkDraft(options: {
  draft: Draft;
  selection: Selection;
  tables: TidyTable[];
  facts: FactSet;
}): string[] {
  const { draft, selection, tables } = options;
  const issues: string[] = [];
  const facts = new Map<string, Fact>(options.facts.facts.map((f) => [f.id, f]));
  const bundles = new Map(selection.bundles.map((b) => [b.id, b]));
  const tableOf = (b: Bundle) => tables.find((t) => t.id === b.table);
  const texts = draftTexts(draft);

  // ── 참조와 근거 ──
  for (const t of texts) {
    const inText = factIdsIn(t.text);
    for (const id of new Set([...inText, ...(t.sentence?.facts ?? [])])) {
      const fact = facts.get(id);
      if (!fact) issues.push(`${t.where}: 없는 fact "${id}"`);
      else if (!fact.display && inText.includes(id)) issues.push(`${t.where}: 계산하지 못한 fact "${id}"는 숫자로 쓸 수 없음 (${fact.note ?? ""})`);
    }
    if (!t.sentence) {
      if (inText.length > 0) issues.push(`${t.where}: 이름표 칸에는 {fact:id}를 쓸 수 없음. 숫자는 문장 칸에 쓴다`);
      continue;
    }
    const missing = inText.filter((id) => !t.sentence!.facts.includes(id));
    if (missing.length > 0) issues.push(`${t.where}: 문장에 쓴 {fact:${missing.join("}, {fact:")}}가 그 문장의 facts에 없음`);
    if (!t.proposal && t.sentence.facts.length === 0 && CLAIM_WORDS.test(t.text)) {
      // 낱말만 지워 통과하지 않도록 두 경우를 나눠 알린다. 실제 주장은 근거를 달고, 안내 문장만 순서로 고친다
      issues.push(`${t.where}: 수치·순위·추세·비교를 말하는 문장인데 근거 fact가 없음. 사실을 주장하는 문장이면 해당 fact를 연결하고, 진행 순서만 안내하는 문장이면 순서만 쓴다 ("${t.text}")`);
    }
    if (EVERY_PERIOD.test(t.text) && (UP_WORDS.test(t.text) || DOWN_WORDS.test(t.text))) {
      const want = UP_WORDS.test(t.text) ? "up" : "down";
      const ok = t.sentence.facts.some((id) => {
        const seg = facts.get(id)?.segments;
        if (!seg) return false;
        return want === "up" ? seg.up > 0 && seg.down === 0 && seg.flat === 0 : seg.down > 0 && seg.up === 0 && seg.flat === 0;
      });
      if (!ok) issues.push(`${t.where}: "매년·꾸준히" ${want === "up" ? "상승" : "하락"}은 모든 연속 구간이 ${want === "up" ? "상승" : "하락"}인 추세 fact를 근거로 달아야 함`);
    }
  }

  // 제목 강조: {fact:id}를 썼으면 그 fact가 제목의 근거에 있어야 한다
  draft.slides.forEach((slide, i) => {
    if (slide.type === "cover" || !slide.highlight) return;
    const extra = factIdsIn(slide.highlight).filter((id) => !slide.title.facts.includes(id));
    if (extra.length > 0) issues.push(`${i + 1}번째 슬라이드 제목 강조: 제목 facts에 없는 fact를 씀`);
  });

  // ── 줄 표시 이름 ──
  for (const { bundle: bundleId, row, label } of draft.rowLabels) {
    const bundle = bundles.get(bundleId);
    const table = bundle && tableOf(bundle);
    const tidyRow = table?.rows.find((r) => r.id === row);
    if (!bundle || !table) issues.push(`줄 이름: 없는 묶음 "${bundleId}"`);
    else if (!bundle.rows.includes(row) || !tidyRow) issues.push(`줄 이름: 묶음 "${bundleId}"에 없는 줄 "${row}"`);
    else if (!labelFromPath(label, tidyRow.path)) {
      issues.push(`줄 이름: "${label}"은 줄 ${row}의 원본 경로 "${tidyRow.path.join(" > ")}"의 마디가 아님. 마디 하나나 여러 마디를 이어서 쓴다`);
    }
  }

  // ── 차트·표 ──
  const charted: { bundle: string; kind: string; item: string }[] = [];
  draft.slides.forEach((slide, i) => {
    const at = `${i + 1}번째 슬라이드`;
    let spec: { bundle: string; kind: string; items: string[]; highlightRow: string; bubble: boolean } | null = null;
    if (slide.type === "chart") {
      const c = slide.chart;
      const bubble = c.bubbleItems.length > 0;
      if (bubble && c.bubbleItems.length !== 3) issues.push(`${at}: 버블 항목(bubbleItems)은 가로·세로·크기 3개여야 함`);
      spec = { bundle: c.bundle, kind: c.kind, items: bubble ? c.bubbleItems : c.item ? [c.item] : [], highlightRow: c.highlightRow, bubble };
    } else if (slide.type === "table") {
      spec = { bundle: slide.table.bundle, kind: "table", items: [slide.table.item], highlightRow: slide.table.highlightRow, bubble: false };
    }
    if (!spec) return;
    const bundle = bundles.get(spec.bundle);
    const table = bundle && tableOf(bundle);
    if (!bundle || !table) {
      issues.push(`${at}: 없는 데이터 묶음 "${spec.bundle}"`);
      return;
    }
    if (spec.items.length === 0) issues.push(`${at}: 그릴 항목(item)이 없음`);
    for (const name of spec.items) if (!bundle.items.includes(name)) issues.push(`${at}: 묶음 "${bundle.id}"에 없는 항목 "${name}"`);
    if (spec.kind !== "table") {
      const shape = chartShapeIssue(spec.kind, bundle, table, spec.items[0] ?? null, spec.bubble);
      if (shape) issues.push(`${at}: ${shape}`);
    }
    const labelled = new Set(draft.rowLabels.filter((l) => l.bundle === bundle.id).map((l) => l.row));
    const unlabelled = bundle.rows.filter((r) => !labelled.has(r));
    if (unlabelled.length > 0) issues.push(`${at}: 묶음 "${bundle.id}"의 줄 ${unlabelled.join(", ")}에 표시 이름(rowLabels)이 없음`);
    const names = draft.rowLabels.filter((l) => l.bundle === bundle.id).map((l) => l.label);
    const dup = names.filter((n, j) => names.indexOf(n) !== j);
    if (dup.length > 0) issues.push(`${at}: 묶음 "${bundle.id}"의 줄 이름이 겹침 (${[...new Set(dup)].join(", ")})`);
    if (spec.highlightRow) {
      if (!bundle.rows.includes(spec.highlightRow)) issues.push(`${at}: 강조할 줄 "${spec.highlightRow}"이 묶음에 없음`);
      // 렌더러는 시리즈가 여럿이면 시리즈 이름으로 강조를 찾는다. 두 시점 묶은 막대는 시리즈가 시점이라 줄을 칠할 수 없다
      if ((spec.kind === "column" || spec.kind === "bar") && bundle.rows.length > 1 && bundle.periods.length > 1) {
        issues.push(`${at}: 두 시점 묶은 막대에는 줄 강조(highlightRow)를 쓸 수 없음. 빈 글자로 두거나 dumbbell을 쓴다`);
      }
    }
    for (const item of spec.items) {
      const same = charted.find((c) => c.bundle === bundle.id && c.kind === spec!.kind && c.item === item);
      if (same) issues.push(`${at}: 같은 묶음·종류·항목의 ${spec.kind === "table" ? "표" : "차트"}를 다시 씀 (내용 반복)`);
    }
    for (const item of spec.items) charted.push({ bundle: bundle.id, kind: spec.kind, item });
  });

  // ── 슬라이드 순서 (설계서 6.1: 표지·목차 필수, 요약이 있으면 표지 → 요약 → 목차) ──
  const types = draft.slides.map((s) => s.type);
  const count = (type: DraftSlide["type"]) => types.filter((t) => t === type).length;
  if (types[0] !== "cover" || count("cover") !== 1) issues.push("표지는 첫 슬라이드 하나만 둔다");
  if (count("toc") !== 1) issues.push("목차 슬라이드는 하나만 둔다 (필수)");
  if (count("summary") > 1) issues.push("요약 슬라이드는 하나까지만 둔다");
  const expected = count("summary") === 1 ? ["cover", "summary", "toc"] : ["cover", "toc"];
  if (expected.some((t, i) => types[i] !== t)) issues.push(`슬라이드 순서는 ${expected.join(" → ")} 다음에 내용 슬라이드를 둔다`);

  // 목차 항목: 슬라이드가 가리키는 항목이 있어야 하고, 모든 항목에 슬라이드가 있어야 한다
  const sectionIds = new Set(draft.sections.map((s) => s.id));
  const used = new Set<string>();
  draft.slides.forEach((slide, i) => {
    if (!("section" in slide)) return;
    used.add(slide.section);
    if (!sectionIds.has(slide.section)) issues.push(`${i + 1}번째 슬라이드: 없는 목차 항목 "${slide.section}"`);
  });
  for (const id of sectionIds) if (!used.has(id)) issues.push(`목차 항목 "${id}"에 해당하는 슬라이드가 없음`);

  // 같은 제목 (내용 반복)
  const titles = draft.slides.flatMap((s) => (s.type === "cover" ? [] : [s.title.text.trim()]));
  const dupTitles = titles.filter((t, i) => titles.indexOf(t) !== i);
  if (dupTitles.length > 0) issues.push(`같은 제목의 슬라이드가 있음 (내용 반복): ${[...new Set(dupTitles)].join(", ")}`);

  issues.push(...checkRequests(draft, selection.checklist, texts, bundles));
  return issues;
}

/** 요청 조건 (설계서 5.4): 차트, 질문, 시사점 개수, 장수 */
function checkRequests(draft: Draft, checklist: Checklist, texts: DraftText[], bundles: Map<string, Bundle>): string[] {
  const issues: string[] = [];
  const charts = draft.slides.flatMap((s) => (s.type === "chart" ? [s.chart] : []));
  for (const req of checklist.charts) {
    if (!bundles.has(req.bundle)) continue;
    const mine = charts.filter((c) => c.bundle === req.bundle);
    if (mine.length === 0) {
      issues.push(`요청한 차트가 없음: "${req.text}" (묶음 ${req.bundle})`);
      continue;
    }
    // 주제가 종류를 지정했으면 그 종류여야 한다. "막대"는 세로·가로 모두 통과한다 (설계서 6.3)
    const accepted = req.kind === null ? null : req.kind === "anyBar" ? ["column", "bar"] : [req.kind];
    if (accepted && !mine.some((c) => accepted.includes(c.kind))) {
      issues.push(`요청한 차트 종류가 아님: "${req.text}" (묶음 ${req.bundle}은 ${accepted.join(" 또는 ")}로 그린다)`);
    }
  }

  for (const question of checklist.questions) {
    const answer = draft.answers.find((a) => a.question.trim() === question.trim());
    if (!answer) {
      issues.push(`질문에 답한 위치(answers)가 없음: "${question}"`);
      continue;
    }
    if (answer.slide > draft.slides.length) {
      issues.push(`질문 "${question}"의 답 위치 ${answer.slide}번 슬라이드가 없음`);
      continue;
    }
    if (answer.facts.length === 0) {
      issues.push(`질문 "${question}"의 답이 되는 fact가 없음`);
      continue;
    }
    const usedOnSlide = slideBodyFacts(texts, answer.slide);
    const notUsed = answer.facts.filter((id) => !usedOnSlide.has(id));
    if (notUsed.length > 0) issues.push(`질문 "${question}"의 답 fact ${notUsed.join(", ")}가 ${answer.slide}번 슬라이드 본문에 쓰이지 않음`);
  }

  const insights = draft.slides.reduce((n, s) => n + (s.type === "insight" ? s.items.length : 0), 0);
  if (checklist.insightCount !== null && insights !== checklist.insightCount) {
    issues.push(`시사점은 ${checklist.insightCount}개여야 함 (지금 ${insights}개)`);
  }

  // 장수: 주제에 있으면 정확히 그 장수, 없으면 표지 포함 6장 이상 (설계서 5.4)
  const slides = draft.slides.length;
  if (checklist.slideCount !== null && slides !== checklist.slideCount) {
    issues.push(`장수는 표지 포함 ${checklist.slideCount}장이어야 함 (지금 ${slides}장)`);
  } else if (checklist.slideCount === null && slides < 6) {
    issues.push(`주제에 장수가 없으면 표지 포함 6장 이상으로 만든다 (지금 ${slides}장)`);
  }
  return issues;
}
