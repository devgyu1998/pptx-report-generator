import { rawDecimals } from "@/lib/facts/format";
import type { Fact, FactSet } from "@/lib/facts/schema";
import type { Draft, DraftSlide, Sentence } from "@/lib/plan/draft-schema";
import type { ChartKind, Plan, Slide } from "@/lib/plan/schema";
import type { Dataset, RenderInput } from "@/lib/render/input";
import type { Bundle, Selection } from "@/lib/selection/schema";
import type { TableItem, TidyRow, TidyTable } from "@/lib/structure/schema";

// 채우기: 검사를 통과한 초안의 {fact:id}를 표기 값으로 바꾸고, 묶음 + 항목으로 렌더러 데이터 묶음을 만든다 (설계서 3장 ⑥, 6.2).
// 렌더러 형식은 바꾸지 않는다. 숫자는 모두 fact와 정리된 표에서 온다 (설계서 1장 원칙 2).

/** {fact:id} 또는 {fact:id:signed} */
export const FACT_PATTERN = /\{fact:([^{}:]+)(?::(signed))?\}/g;

// 렌더러의 표시 자릿수 한계 (render/input.ts의 decimals 최대 4). 원본 값은 그대로 넣고 보이는 자리만 줄인다
const MAX_DISPLAY_DECIMALS = 4;
// 설계서 10장: 세로 막대의 가로축 항목이 10개를 넘으면 가로 막대로 바꾼다
const MAX_COLUMN_CATEGORIES = 10;
const ZERO_LOOKING_NOTE = "표시 자릿수로 인해 일부 값이 0으로 보일 수 있음";

// ── 조사 맞추기 ──
// 구성안 LLM은 값을 모른 채 {fact:id} 뒤에 조사를 붙인다 (예: "{fact}으로" → "29,380,991.0백만달러으로").
// 값의 끝소리는 코드가 알므로 조사를 코드가 맞춘다. 조사인지 확실할 때(조사 뒤가 글 끝·띄어쓰기·문장부호)만 고쳐서
// "{fact}이상"처럼 조사가 아닌 글자는 그대로 둔다.

type FinalSound = "none" | "rieul" | "other";

// 숫자를 읽은 소리의 받침: 0 영·3 삼·6 육은 받침, 1 일·7 칠·8 팔은 ㄹ받침, 나머지는 받침 없음.
// 0으로 끝나는 큰 수(십·백·천·만)도 모두 받침이 있어 0과 같다
const DIGIT_SOUND: Record<string, FinalSound> = {
  "0": "other", "1": "rieul", "2": "none", "3": "other", "4": "none",
  "5": "none", "6": "other", "7": "rieul", "8": "rieul", "9": "none",
};
// 기호 단위는 읽는 말로 본다: % 퍼센트, %p 포인트
const SYMBOL_SOUND: Record<string, FinalSound> = { "%": "none", p: "none" };

/** 값 끝 글자의 받침. 읽는 법을 정할 수 없으면(영문 단위 등) null */
function finalSound(value: string): FinalSound | null {
  const lastChar = value.trimEnd().slice(-1);
  if (!lastChar) return null;
  const code = lastChar.charCodeAt(0) - 0xac00;
  if (code >= 0 && code < 11172) {
    const jong = code % 28;
    return jong === 0 ? "none" : jong === 8 ? "rieul" : "other";
  }
  if (lastChar in DIGIT_SOUND) return DIGIT_SOUND[lastChar];
  if (lastChar === "p" && !value.trimEnd().endsWith("%p")) return null;
  return SYMBOL_SOUND[lastChar] ?? null;
}

// 조사 뒤가 글 끝, 띄어쓰기, 문장부호일 때만 조사로 본다
const PARTICLE_END = String.raw`(?=$|[\s\p{P}])`;
const RO_PARTICLE = new RegExp(String.raw`^(으로|로)(는|도)?${PARTICLE_END}`, "u");
const PAIR_PARTICLE = new RegExp(String.raw`^(은|는|이|가|을|를|과|와)${PARTICLE_END}`, "u");
const PAIRS: Record<string, [withFinal: string, withoutFinal: string]> = {
  은: ["은", "는"], 는: ["은", "는"],
  이: ["이", "가"], 가: ["이", "가"],
  을: ["을", "를"], 를: ["을", "를"],
  과: ["과", "와"], 와: ["과", "와"],
};

/**
 * 값 바로 뒤의 글(after)이 조사로 시작하면 값의 끝소리에 맞게 고친다. 조사가 아니거나 읽는 법을 모르면 그대로 둔다.
 * 예: ("29,380,991.0백만달러", "으로 늘었다") → "로 늘었다", ("36.1%", "이상") → "이상"
 */
export function fixParticle(value: string, after: string): string {
  const sound = finalSound(value);
  if (sound === null) return after;
  const ro = RO_PARTICLE.exec(after);
  if (ro) {
    const particle = sound === "other" ? "으로" : "로";
    return particle + (ro[2] ?? "") + after.slice(ro[0].length);
  }
  const pair = PAIR_PARTICLE.exec(after);
  if (pair) {
    const [withFinal, withoutFinal] = PAIRS[pair[1]];
    return (sound === "none" ? withoutFinal : withFinal) + after.slice(pair[0].length);
  }
  return after;
}

/** 채운 글 하나. 최종 문장 검사(⑥-2)가 숫자 규칙과 글자 폭을 볼 때 쓴다 */
export interface FilledText {
  /** 어느 칸인지 (예: "4번째 슬라이드 제목") */
  where: string;
  /** 슬라이드 본문인지 발표자 노트인지. 표기 고르기가 다르다 */
  context: "slide" | "notes";
  text: string;
  /** 초안에서 이 문장에 단 근거 fact. 이름표 칸(부제, 캡션 등)은 null */
  facts: string[] | null;
  /** fact 값을 넣은 자리. 이 밖의 숫자는 fact가 아니다 (설계서 5.2) */
  spans: { start: number; end: number; fact: string }[];
}

/** 채우기 결과 */
export interface FillResult {
  input: RenderInput;
  texts: FilledText[];
  /** 생성은 계속하되 알릴 것 (예: 0처럼 보이는 값) */
  warnings: string[];
}

/** 초안이 없는 fact·묶음·줄을 가리키는 등 채울 수 없을 때 낸다. 보통은 초안 검사(⑥-1)에서 먼저 걸린다 */
export class FillError extends Error {
  constructor(readonly issues: string[]) {
    super(`구성안을 채울 수 없습니다: ${issues.join(" / ")}`);
    this.name = "FillError";
  }
}

/**
 * 초안을 렌더러 입력으로 바꾼다.
 * sources는 파일 이름 → 사용자가 입력한 출처 글이다 (설계서 2장 3번).
 */
export function fillPlan(options: {
  draft: Draft;
  selection: Selection;
  tables: TidyTable[];
  facts: FactSet;
  sources: Record<string, string>;
  generatedAt: string;
}): FillResult {
  const filler = new Filler(options);
  const input = filler.run();
  if (filler.issues.length > 0) throw new FillError(filler.issues);
  return { input, texts: filler.texts, warnings: filler.warnings };
}

/** 값의 단위는 줄 단위가 있으면 줄 단위, 없으면 항목 단위다 (설계서 5.1) */
function unitOf(row: TidyRow, item: TableItem): string {
  return (row.unit ?? item.unit ?? "").trim();
}

class Filler {
  readonly issues: string[] = [];
  readonly texts: FilledText[] = [];
  readonly warnings: string[] = [];
  private readonly facts: Map<string, Fact>;
  private readonly bundles: Map<string, Bundle>;
  private readonly tables: Map<string, TidyTable>;
  private readonly labels = new Map<string, Map<string, string>>();
  private readonly datasets: Record<string, Dataset> = {};

  constructor(
    private readonly options: {
      draft: Draft;
      selection: Selection;
      tables: TidyTable[];
      facts: FactSet;
      sources: Record<string, string>;
      generatedAt: string;
    },
  ) {
    this.facts = new Map(options.facts.facts.map((f) => [f.id, f]));
    this.bundles = new Map(options.selection.bundles.map((b) => [b.id, b]));
    this.tables = new Map(options.tables.map((t) => [t.id, t]));
    for (const { bundle, row, label } of options.draft.rowLabels) {
      if (!this.labels.has(bundle)) this.labels.set(bundle, new Map());
      this.labels.get(bundle)!.set(row, label);
    }
  }

  run(): RenderInput {
    const { draft, generatedAt } = this.options;
    const plan: Plan = {
      report: {
        kind: this.plain(draft.report.kind, "보고서 종류"),
        title: this.sentence(draft.report.title, "보고서 제목"),
        subtitle: this.sentence(draft.report.subtitle, "보고서 부제"),
      },
      sections: draft.sections.map((s, i) => ({
        id: s.id,
        title: this.plain(s.title, `${i + 1}번째 목차 항목 제목`),
        description: this.plain(s.description, `${i + 1}번째 목차 항목 설명`),
      })),
      slides: draft.slides.map((slide, i) => this.slide(slide, i + 1)),
    };
    return { plan, datasets: this.datasets, generatedAt };
  }

  // ── 글 채우기 ──

  /** {fact:id}를 표기 값으로 바꾸고, 바꾼 자리를 기록한다 */
  private fill(raw: string, where: string, context: "slide" | "notes", facts: string[] | null): string {
    const spans: FilledText["spans"] = [];
    let text = "";
    let last = 0;
    // 바로 앞에 넣은 값. 그 뒤에 오는 조사를 값의 끝소리에 맞춘다.
    // 조사를 고친 뒤에 다음 값의 자리를 재므로 글자 수가 바뀌어도 spans는 맞다
    let previous: string | null = null;
    const append = (between: string) => {
      text += previous === null ? between : fixParticle(previous, between);
    };
    for (const match of raw.matchAll(FACT_PATTERN)) {
      const [whole, id, signed] = match;
      append(raw.slice(last, match.index));
      previous = null;
      last = match.index + whole.length;
      const fact = this.facts.get(id);
      if (!fact) {
        this.issues.push(`${where}: 없는 fact "${id}"`);
        continue;
      }
      if (!fact.display) {
        this.issues.push(`${where}: 계산하지 못한 fact "${id}" (${fact.note ?? "이유 없음"})`);
        continue;
      }
      // 설계서 5.1: 슬라이드는 슬라이드 표기(8.9%p), 발표자 노트는 노트 표기(8.9%포인트), 부호가 필요하면 부호 표기
      const value = signed ? fact.display.signed : context === "notes" ? fact.display.notes : fact.display.slide;
      spans.push({ start: text.length, end: text.length + value.length, fact: id });
      text += value;
      previous = value;
    }
    append(raw.slice(last));
    this.texts.push({ where, context, text, facts, spans });
    return text;
  }

  private sentence(sentence: Sentence, where: string): string {
    return this.fill(sentence.text, where, "slide", sentence.facts);
  }

  /** 이름표 칸(부제, 캡션 등): 근거를 받지 않는다 */
  private plain(text: string, where: string): string {
    return this.fill(text, where, "slide", null);
  }

  /** 발표자 노트: 문장 목록을 이어 붙인다 */
  private notes(sentences: Sentence[], where: string): string {
    return sentences.map((s, i) => this.fill(s.text, `${where} ${i + 1}번째 문장`, "notes", s.facts)).join(" ");
  }

  // ── 슬라이드 ──

  private slide(slide: DraftSlide, page: number): Slide {
    const at = `${page}번째 슬라이드`;
    const notes = this.notes(slide.notes, `${at} 발표자 노트`);
    if (slide.type === "cover") {
      return { type: "cover", keyNumbers: slide.keyNumbers.map((k, i) => this.sentence(k, `${at} 핵심 수치 ${i + 1}`)), notes };
    }
    const base = {
      title: this.sentence(slide.title, `${at} 제목`),
      highlight: slide.highlight ? this.plain(slide.highlight, `${at} 제목 강조`) : undefined,
      subtitle: this.plain(slide.subtitle, `${at} 부제`),
      notes,
    };
    switch (slide.type) {
      case "summary":
        return {
          ...base,
          type: "summary",
          heading: this.sentence(slide.heading, `${at} 머리 문장`),
          metrics: slide.metrics.map((m, i) => ({
            value: this.sentence(m.value, `${at} 핵심 수치 ${i + 1}`),
            caption: this.plain(m.caption, `${at} 핵심 수치 ${i + 1} 설명`),
          })),
          intro: slide.intro.map((s, i) => this.sentence(s, `${at} 도입 ${i + 1}번째 문장`)),
        };
      case "toc":
        return { ...base, type: "toc" };
      case "metrics":
        return {
          ...base,
          type: "metrics",
          section: slide.section,
          cards: slide.cards.map((c, i) => ({
            label: this.plain(c.label, `${at} 카드 ${i + 1} 이름`),
            value: this.sentence(c.value, `${at} 카드 ${i + 1} 값`),
            caption: this.plain(c.caption, `${at} 카드 ${i + 1} 설명`),
          })),
          commentary: this.commentary(slide.commentary, at),
        };
      case "chart": {
        const chart = this.chart(slide.chart, page, at);
        if (slide.layout === "right") {
          return {
            ...base,
            type: "chart",
            section: slide.section,
            layout: "right",
            chart: { ...chart, kind: chart.kind as "line" | "column" | "bar" | "doughnut" },
            commentary: { ...this.commentary(slide.commentary, at), value: this.sentence(slide.commentary.value, `${at} 해설 값`) },
          };
        }
        if (slide.layout === "full") {
          return {
            ...base,
            type: "chart",
            section: slide.section,
            layout: "full",
            chart,
            keyMessage: this.sentence(slide.keyMessage, `${at} 핵심 메시지`),
          };
        }
        return {
          ...base,
          type: "chart",
          section: slide.section,
          layout: "donut",
          chart: { ...chart, kind: "doughnut" },
          centerValue: this.sentence(slide.centerValue, `${at} 도넛 가운데 값`),
          centerLabel: this.plain(slide.centerLabel, `${at} 도넛 가운데 이름`),
          listLabel: this.plain(slide.listLabel, `${at} 항목 목록 이름`),
          keyMessage: this.sentence(slide.keyMessage, `${at} 핵심 메시지`),
        };
      }
      case "table": {
        const built = this.dataset({
          bundleId: slide.table.bundle,
          itemNames: [slide.table.item],
          kind: "table",
          header: slide.table.header,
          highlightRow: slide.table.highlightRow,
          page,
          at,
        });
        return {
          ...base,
          type: "table",
          section: slide.section,
          dataset: built?.id ?? `d${page}`,
          highlightRow: built?.highlight,
          keyMessage: this.sentence(slide.keyMessage, `${at} 핵심 메시지`),
        };
      }
      case "insight":
        return {
          ...base,
          type: "insight",
          section: slide.section,
          items: slide.items.map((item, i) => ({
            observation: this.sentence(item.observation, `${at} 시사점 ${i + 1} 관찰`),
            proposal: this.sentence(item.proposal, `${at} 시사점 ${i + 1} 제안`),
          })),
        };
    }
  }

  private commentary(c: { label: string; heading: Sentence; body: Sentence[] }, at: string) {
    return {
      label: this.plain(c.label, `${at} 해설 이름`),
      heading: this.sentence(c.heading, `${at} 해설 머리 문장`),
      body: c.body.map((s, i) => this.sentence(s, `${at} 해설 ${i + 1}번째 문장`)),
    };
  }

  private chart(
    spec: { kind: ChartKind; bundle: string; item: string; bubbleItems: string[]; highlightRow: string },
    page: number,
    at: string,
  ): { kind: ChartKind; dataset: string; highlight?: string } {
    const itemNames =
      spec.kind === "bubble"
        ? spec.bubbleItems.length === 3
          ? spec.bubbleItems
          : []
        : spec.item
          ? [spec.item]
          : [];
    if (itemNames.length === 0) {
      this.issues.push(`${at}: 차트에 그릴 항목이 없음`);
      return { kind: spec.kind, dataset: `d${page}` };
    }
    const built = this.dataset({ bundleId: spec.bundle, itemNames, kind: spec.kind, header: null, highlightRow: spec.highlightRow, page, at });
    if (!built) return { kind: spec.kind, dataset: `d${page}` };
    return { kind: built.kind, dataset: built.id, highlight: built.highlight };
  }

  // ── 묶음 + 항목 → 렌더러 데이터 묶음 ──

  private dataset(spec: {
    bundleId: string;
    itemNames: string[];
    kind: ChartKind | "table";
    header: string | null;
    highlightRow: string | null;
    page: number;
    at: string;
  }): { id: string; kind: ChartKind; highlight: string | undefined } | null {
    const { at } = spec;
    const bundle = this.bundles.get(spec.bundleId);
    const table = bundle ? this.tables.get(bundle.table) : undefined;
    if (!bundle || !table) {
      this.issues.push(`${at}: 없는 데이터 묶음 "${spec.bundleId}"`);
      return null;
    }
    const issueCount = this.issues.length;
    const rows = bundle.rows.map((id) => table.rows.find((r) => r.id === id));
    if (rows.some((r) => !r)) {
      this.issues.push(`${at}: 묶음 "${bundle.id}"의 줄을 정리된 표에서 찾지 못함`);
      return null;
    }
    const items = spec.itemNames.map((name) => {
      const item = table.items.find((i) => i.name === name);
      if (!item || !bundle.items.includes(name)) this.issues.push(`${at}: 묶음 "${bundle.id}"에 없는 항목 "${name}"`);
      return item;
    });
    if (items.some((i) => !i)) return null;
    const goodRows = rows as TidyRow[];
    const goodItems = items as TableItem[];
    const labelMap = this.labels.get(bundle.id);
    const labels = goodRows.map((r) => {
      const label = labelMap?.get(r.id);
      if (!label) this.issues.push(`${at}: 줄 "${r.id}"의 표시 이름(rowLabels)이 없음`);
      return label ?? r.id;
    });
    // 시점은 정리된 표의 순서를 따른다 (fact 계산과 같다)
    const periods = table.periods.filter((p) => bundle.periods.includes(p));

    let decimals = 0;
    const cell = (row: TidyRow, item: TableItem, period: string): number => {
      const v = row.values[item.name]?.[period];
      if (!v || v.value === null) {
        this.issues.push(`${at}: 값이 없는 칸 (줄 ${row.id}, ${item.name}, ${period || "시점 없음"})`);
        return 0;
      }
      decimals = Math.max(decimals, rawDecimals(v.raw));
      return v.value;
    };
    const periodName = (p: string) => p || goodItems[0].name;

    // 축 방향: 줄이 여럿이면 가로축이 줄, 한 줄이면 가로축이 시점. 선은 시점이 여럿이면 가로축이 시점
    const kind = spec.kind;
    const rowAxis = kind === "bubble" || (kind === "line" ? periods.length === 1 : goodRows.length > 1);
    let categories: string[];
    let series: Dataset["series"];
    if (kind === "bubble") {
      const period = periods[periods.length - 1];
      categories = labels;
      series = goodItems.map((item) => ({
        name: item.name,
        values: goodRows.map((r) => cell(r, item, period)),
        unit: unitOf(goodRows[0], item) || undefined,
      }));
    } else if (rowAxis) {
      categories = labels;
      series = periods.map((p) => ({ name: periodName(p), values: goodRows.map((r) => cell(r, goodItems[0], p)) }));
    } else {
      categories = periods.map(periodName);
      series = goodRows.map((r, i) => ({ name: labels[i], values: periods.map((p) => cell(r, goodItems[0], p)) }));
    }

    // 비교는 마지막 시점 값이 큰 순서로 그린다 (예시 1 시안과 같다)
    if (rowAxis && kind !== "bubble" && kind !== "line") {
      const last = series[series.length - 1].values;
      const order = categories.map((_, i) => i).sort((a, b) => last[b] - last[a]);
      categories = order.map((i) => categories[i]);
      series = series.map((s) => ({ ...s, values: order.map((i) => s.values[i]) }));
    }

    // 강조: 렌더러는 시리즈가 여럿이면 시리즈 이름으로, 하나면 가로축 이름으로 칠한다. dumbbell은 가로축 이름으로 칠한다
    let highlight: string | undefined;
    if (spec.highlightRow) {
      const index = goodRows.findIndex((r) => r.id === spec.highlightRow);
      if (index < 0) {
        this.issues.push(`${at}: 강조할 줄 "${spec.highlightRow}"이 묶음 "${bundle.id}"에 없음`);
      } else if (rowAxis && series.length > 1 && kind !== "dumbbell" && kind !== "table") {
        this.issues.push(`${at}: 두 시점 묶은 막대에는 줄 강조를 쓸 수 없음 (렌더러가 시리즈 이름으로 강조를 찾음)`);
      } else {
        highlight = labels[index];
      }
    }

    const unit = kind === "bubble" ? unitOf(goodRows[0], goodItems[1]) : unitOf(goodRows[0], goodItems[0]);
    if (!unit) this.issues.push(`${at}: 항목 "${goodItems[0].name}"의 단위를 찾지 못함`);

    // 출처: 사용자가 파일마다 입력한 출처 글 (설계서 2장 3번, 6.1)
    const files = [...new Set(table.sources.map((s) => s.file))];
    const missing = files.filter((f) => !this.options.sources[f]?.trim());
    if (missing.length > 0) this.issues.push(`${at}: 출처가 입력되지 않은 파일 ${missing.join(", ")}`);
    let source = [...new Set(files.map((f) => this.options.sources[f]?.trim()).filter(Boolean))].join(" · ");

    // 소수 표시: 원본 값은 그대로 넣고, 차트 레이블·표 칸만 최대 4자리로 보인다
    const shown = Math.min(decimals, MAX_DISPLAY_DECIMALS);
    const zeroLooking = series.some((s) => s.values.some((v) => v !== 0 && Math.abs(v) < 0.5 * 10 ** -shown));
    if (zeroLooking) {
      this.warnings.push(`${at}: 표시 자릿수(소수 ${shown}자리) 때문에 0으로 보이는 값이 있음`);
      source = `${source} · ${ZERO_LOOKING_NOTE}`;
    }

    // 설계서 10장: 항목이 많은 세로 막대는 가로 막대로 바꾼다. 단, 주제가 세로 막대를 지정했으면 바꾸지 않는다
    let finalKind: ChartKind = kind === "table" ? "column" : kind;
    const columnRequested = this.options.selection.checklist.charts.some((c) => c.bundle === bundle.id && c.kind === "column");
    if (kind === "column" && categories.length > MAX_COLUMN_CATEGORIES && !columnRequested) finalKind = "bar";

    if (this.issues.length > issueCount) return null;
    const id = `d${spec.page}`;
    this.datasets[id] = {
      item: spec.header ?? goodItems[0].name,
      unit,
      source,
      decimals: shown,
      categories,
      series,
    };
    return { id, kind: finalKind, highlight };
  }
}
