import type { Bundle, ExtraCalculation, Selection } from "@/lib/selection/schema";
import type { TableItem, TidyRow, TidyTable } from "@/lib/structure/schema";

import {
  cleanFloat,
  displayCount,
  displayDiff,
  displayRank,
  displayRate,
  displayShare,
  displayValue,
  rawDecimals,
  roundTo,
} from "./format";
import type { Direction, Fact, FactRef, FactSet } from "./schema";

// 설계서 5.1: 계산할 항목은 데이터 묶음의 모양으로 정한다. 그래서 주제를 몰라도 동작한다.
// 한 줄 × 여러 시점 = 추이, 여러 줄 × 한 시점 = 비교, 여러 줄 × 여러 시점 = 둘 다 + 줄별 변화량·증감률 순위.

/** 값 칸 하나: 계산 값, 원본 자릿수, 근거 */
interface Cell {
  value: number;
  digits: number;
  ref: FactRef;
}

/** 기준값: 합계 줄 값이면 원본 자릿수로 정확하고, 합친 비율이면 나눗셈 결과라 정확하지 않다 */
interface Baseline {
  value: number;
  digits: number;
  exact: boolean;
  refs: FactRef[];
  source: "totalRow" | "combined";
  label: string;
}

type NewFact = Omit<Fact, "id" | "bundle">;

/**
 * 데이터 선택 결과(확인을 통과한 것)로 fact를 계산한다 (설계서 5.1).
 * 고른 칸에 값이 있는지는 데이터 선택 확인(check-selection.ts)이 이미 봤으므로, 여기서 비어 있으면 코드 오류로 본다.
 */
export function computeFacts(selection: Selection, tables: TidyTable[]): FactSet {
  const result: FactSet = { facts: [], notes: [] };
  for (const bundle of selection.bundles) {
    const table = tables.find((t) => t.id === bundle.table);
    if (!table) throw new Error(`[${bundle.id}] 표 ${bundle.table}이 없습니다`);
    const extras = selection.extraCalculations.filter((c) => c.bundle === bundle.id);
    new BundleFacts(bundle, table, result).run(extras);
  }
  return result;
}

class BundleFacts {
  private readonly rows: TidyRow[];
  private readonly total: TidyRow | null;
  private readonly periods: string[];
  private count = 0;

  constructor(
    private readonly bundle: Bundle,
    private readonly table: TidyTable,
    private readonly result: FactSet,
  ) {
    const byId = new Map(table.rows.map((r) => [r.id, r]));
    this.rows = bundle.rows.map((id) => {
      const row = byId.get(id);
      if (!row) throw new Error(`[${bundle.id}] 줄 ${id}이 표 ${table.id}에 없습니다`);
      return row;
    });
    this.total = bundle.totalRow ? (byId.get(bundle.totalRow) ?? null) : null;
    // 추이는 시점 순서로 계산해야 하므로, 모델이 적은 순서가 아니라 정리된 표의 시점 순서를 따른다
    this.periods = table.periods.filter((p) => bundle.periods.includes(p));
  }

  run(extras: ExtraCalculation[]) {
    const items = this.bundle.items.map((name) => {
      const item = this.table.items.find((i) => i.name === name);
      if (!item) throw new Error(`[${this.bundle.id}] 항목 ${name}이 표 ${this.table.id}에 없습니다`);
      return item;
    });
    if (this.rows.length >= 2 && !this.total && this.bundle.coverage !== "all") {
      // 설계서 5.1의 합친 기준값은 전체 비교에서 합계 줄이 없을 때만 만든다. 일부만 고른 줄의 합은 비교 기준이 되지 못한다
      this.note("일부 비교라 기준값을 만들지 않음");
    }
    for (const item of items) {
      for (const row of this.rows) {
        for (const period of this.periods) this.addValue(row, item, period);
      }
      if (this.periods.length >= 2) {
        for (const row of this.rows) this.addTrend(row, item);
      }
      if (this.rows.length >= 2) {
        for (const period of this.periods) this.addComparison(item, period);
      }
      if (this.rows.length >= 2 && this.periods.length >= 2) this.addChangeRanks(item);
    }
    for (const calc of extras) {
      const item = items.find((i) => i.name === calc.item);
      if (!item) continue;
      for (const period of this.periods) this.addExtra(calc, item, period);
    }
  }

  // ── 값 칸 ──────────────────────────────────────────────

  private cellOrNull(row: TidyRow, itemName: string, period: string): Cell | null {
    const v = row.values[itemName]?.[period];
    if (!v || v.value === null) return null;
    return { value: v.value, digits: rawDecimals(v.raw), ref: { row: row.id, path: row.path, item: itemName, period } };
  }

  private cell(row: TidyRow, itemName: string, period: string): Cell {
    const c = this.cellOrNull(row, itemName, period);
    if (!c) throw new Error(`[${this.bundle.id}] ${row.id} ${itemName} ${period} 값이 비어 있습니다 (데이터 선택 확인을 거치지 않은 입력)`);
    return c;
  }

  /** 값의 단위는 줄 단위가 있으면 줄 단위, 없으면 항목 단위다 (설계서 4.2) */
  private unit(item: TableItem): string {
    return this.rows[0]?.unit ?? item.unit ?? "";
  }

  // ── fact 추가 ──────────────────────────────────────────

  private add(fact: NewFact): Fact {
    this.count += 1;
    const full: Fact = { id: `${this.bundle.id}.f${this.count}`, bundle: this.bundle.id, ...fact };
    this.result.facts.push(full);
    return full;
  }

  private note(note: string) {
    if (!this.result.notes.some((n) => n.bundle === this.bundle.id && n.note === note)) {
      this.result.notes.push({ bundle: this.bundle.id, note });
    }
  }

  private addValue(row: TidyRow, item: TableItem, period: string) {
    const c = this.cell(row, item.name, period);
    this.add({
      kind: "value",
      label: `${pathText(row)} · ${item.name} · ${periodText(period)}`,
      refs: [c.ref],
      value: c.value,
      display: displayValue(c.value, c.digits, this.unit(item)),
      note: null,
    });
  }

  // ── 추이 (한 줄 × 여러 시점) ───────────────────────────

  private addTrend(row: TidyRow, item: TableItem) {
    const cells = this.periods.map((p) => this.cell(row, item.name, p));
    const name = `${pathText(row)} · ${item.name}`;
    const wholeDiff = this.addChange(name, cells[0], cells[cells.length - 1], item, "전체 기간");

    // 시점이 둘뿐이면 연속 구간이 전체 기간과 같아서 변화량·증감률 fact를 다시 만들지 않는다.
    // 그래도 유일한 구간의 방향과 크기는 정해지므로 추세와 최대 상승·하락 구간은 만든다
    const segments =
      cells.length === 2
        ? [{ start: cells[0], end: cells[1], diff: wholeDiff }]
        : cells.slice(1).map((end, i) => {
            const start = cells[i];
            return { start, end, diff: this.addChange(name, start, end, item, "연속 구간") };
          });

    // 설계서 5.1: 추세는 모든 연속 시점을 비교해서 정한다
    const up = segments.filter((s) => s.diff > 0).length;
    const down = segments.filter((s) => s.diff < 0).length;
    const flat = segments.length - up - down;
    const n = segments.length;
    const text =
      up === n ? `${n}구간 모두 상승` : down === n ? `${n}구간 모두 하락` : flat === n ? `${n}구간 모두 보합` : `${n}구간 중 상승 ${up} · 하락 ${down} · 보합 ${flat}`;
    this.add({
      kind: "trend",
      label: `${name} · ${periodText(this.periods[0])}~${periodText(this.periods[this.periods.length - 1])} 추세`,
      refs: cells.map((c) => c.ref),
      value: null,
      display: { slide: text, notes: text, signed: text },
      segments: { up, down, flat },
      note: null,
    });

    // 가장 크게 오른 구간과 가장 크게 내린 구간을 따로 둔다. 오른(내린) 구간이 없으면 만들지 않는다
    const unit = this.unit(item);
    const extreme = (kind: "maxRise" | "maxFall") => {
      const pool = segments.filter((s) => (kind === "maxRise" ? s.diff > 0 : s.diff < 0));
      if (pool.length === 0) return;
      const best = kind === "maxRise" ? Math.max(...pool.map((s) => s.diff)) : Math.min(...pool.map((s) => s.diff));
      const hits = pool.filter((s) => s.diff === best);
      const digits = Math.max(...hits.map((s) => Math.max(s.start.digits, s.end.digits)));
      this.add({
        kind,
        label: `${name} · 연속 구간 중 가장 크게 ${kind === "maxRise" ? "오른" : "내린"} 구간`,
        refs: hits.flatMap((s) => [s.start.ref, s.end.ref]),
        value: best,
        display: displayDiff(best, digits, unit),
        direction: kind === "maxRise" ? "up" : "down",
        spans: hits.map((s) => ({ from: s.start.ref.period, to: s.end.ref.period })),
        note: hits.length > 1 ? `같은 크기의 구간 ${hits.length}개` : null,
      });
    };
    extreme("maxRise");
    extreme("maxFall");
  }

  /**
   * 두 시점 사이의 변화량과 증감률을 추가하고 변화량을 돌려준다.
   * 방향은 항상 끝값 − 시작값의 부호로 정한다. 시작값이 0이거나 음수여도 변화량과 방향은 계산한다
   */
  private addChange(name: string, start: Cell, end: Cell, item: TableItem, scope: string): number {
    const digits = Math.max(start.digits, end.digits);
    const diff = roundTo(end.value - start.value, digits);
    const direction = directionOf(diff);
    const span = { from: start.ref.period, to: end.ref.period };
    const label = `${name} · ${periodText(span.from)}→${periodText(span.to)} (${scope})`;
    // 0이 끼면 전환으로 보지 않는다 (0에서 시작한 것은 "전환"보다 "새로 생김"에 가깝다)
    const signChange = start.value < 0 && end.value > 0 ? "toPositive" : start.value > 0 && end.value < 0 ? "toNegative" : undefined;
    this.add({
      kind: "change",
      label: `${label} 변화량`,
      refs: [start.ref, end.ref],
      value: diff,
      display: displayDiff(diff, digits, this.unit(item)),
      direction,
      ...(signChange ? { signChange } : {}),
      spans: [span],
      note: null,
    });

    const rate = changeRate(start.value, diff);
    this.add({
      kind: "changeRate",
      label: `${label} 증감률`,
      refs: [start.ref, end.ref],
      value: rate.value,
      display: rate.value === null ? null : displayRate(rate.value),
      ...(rate.value === null ? {} : { direction }),
      spans: [span],
      note: rate.note,
    });
    return diff;
  }

  // ── 비교 (여러 줄 × 한 시점) ───────────────────────────

  private addComparison(item: TableItem, period: string) {
    const unit = this.unit(item);
    const cells = this.rows.map((row) => this.cell(row, item.name, period));
    const values = cells.map((c) => c.value);
    const name = `${item.name} · ${periodText(period)}`;
    const n = cells.length;
    const allDigits = Math.max(...cells.map((c) => c.digits));

    // 순위는 표시용 반올림 전 값으로 매긴다. 원본 값끼리는 그대로 비교하고, 정확히 같을 때만 공동 순위다
    this.rows.forEach((row, i) => {
      const r = competitionRank(values, values[i]);
      this.add({
        kind: "rank",
        label: `${pathText(row)} · ${name} 순위 (${n}개 중)`,
        refs: [cells[i].ref],
        value: r.rank,
        display: displayRank(r.rank, r.tied),
        rank: { ...r, of: n },
        note: null,
      });
    });

    const top = Math.max(...values);
    const bottom = Math.min(...values);
    const tops = cells.filter((c) => c.value === top);
    const bottoms = cells.filter((c) => c.value === bottom);
    const pick = (kind: "top" | "bottom", hits: Cell[], value: number) =>
      this.add({
        kind,
        label: `${name} ${kind === "top" ? "1위" : "최하위"} (${n}개 중)`,
        refs: hits.map((c) => c.ref),
        value,
        display: displayValue(value, Math.max(...hits.map((c) => c.digits)), unit),
        note: hits.length > 1 ? `공동 ${hits.length}곳` : null,
      });
    pick("top", tops, top);
    pick("bottom", bottoms, bottom);

    // 1위와 그다음 순위의 차이. 1위가 공동이면 공동 1위 값과 그 아래 순위 값의 차이다
    const below = values.filter((v) => v < top);
    if (below.length === 0) {
      this.add({ kind: "topGap", label: `${name} 1위와 다음 순위의 차이`, refs: tops.map((c) => c.ref), value: null, display: null, note: "모든 값이 같아 다음 순위가 없음" });
    } else {
      const next = Math.max(...below);
      const gap = roundTo(top - next, allDigits);
      const nexts = cells.filter((c) => c.value === next);
      this.add({
        kind: "topGap",
        label: `${name} 1위와 다음 순위의 차이`,
        refs: [...tops, ...nexts].map((c) => c.ref),
        value: gap,
        display: displayDiff(gap, allDigits, unit, false),
        note: tops.length > 1 ? `1위가 공동 ${tops.length}곳이라 그 아래 순위와 비교` : null,
      });
    }

    const range = roundTo(top - bottom, allDigits);
    this.add({
      kind: "range",
      label: `${name} 1위와 최하위의 격차`,
      refs: [...tops, ...bottoms].map((c) => c.ref),
      value: range,
      display: displayDiff(range, allDigits, unit, false),
      note: null,
    });

    const baseline = this.baseline(item, period);
    if (!baseline) return;
    this.add({
      kind: "baseline",
      label: baseline.label,
      refs: baseline.refs,
      value: baseline.value,
      display: displayValue(baseline.value, baseline.digits, unit),
      baselineSource: baseline.source,
      note: baseline.source === "combined" ? "합계 줄이 없어 고른 줄을 합쳐 만든 값" : null,
    });

    const counts = { up: 0, down: 0, flat: 0 };
    this.rows.forEach((row, i) => {
      const c = cells[i];
      const digits = Math.max(c.digits, baseline.digits);
      // 합계 줄 값과의 차이는 원본 자릿수로 정확하다. 합친 비율과의 차이는 계산 오차만 지운다
      const diff = baseline.exact ? roundTo(c.value - baseline.value, digits) : cleanFloat(c.value - baseline.value);
      const direction = directionOf(diff);
      counts[direction] += 1;
      this.add({
        kind: "baselineDiff",
        label: `${pathText(row)} · ${name} 기준값과의 차이`,
        refs: [c.ref, ...baseline.refs],
        value: diff,
        display: displayDiff(diff, digits, unit),
        direction,
        note: null,
      });
    });
    const countFact = (kind: "aboveBaseline" | "belowBaseline" | "equalBaseline", count: number, word: string) =>
      this.add({
        kind,
        label: `${name} ${word} 줄 수 (${n}개 중)`,
        refs: [...cells.map((c) => c.ref), ...baseline.refs],
        value: count,
        display: displayCount(count),
        note: null,
      });
    countFact("aboveBaseline", counts.up, "기준값보다 높은");
    countFact("belowBaseline", counts.down, "기준값보다 낮은");
    countFact("equalBaseline", counts.flat, "기준값과 같은");
  }

  /**
   * 기준값 (설계서 5.1, 4.3). 합계 줄이 있으면 그 값이다.
   * 합계 줄이 없는 전체 비교면 더할 수 있는 항목은 고른 줄의 합, 분자·분모 비율은 분자 합 ÷ 분모 합 × 배수로 만든다.
   * 그 밖의 항목(지수 등)은 합칠 수 없어 기준값 없이 진행한다
   */
  private baseline(item: TableItem, period: string): Baseline | null {
    if (this.total) {
      const c = this.cellOrNull(this.total, item.name, period);
      if (!c) {
        this.note(`합계 줄 ${this.total.id}의 ${item.name} ${periodText(period)} 값이 비어 그 시점은 기준값 없이 진행`);
        return null;
      }
      return {
        value: c.value,
        digits: c.digits,
        exact: true,
        refs: [c.ref],
        source: "totalRow",
        label: `${pathText(this.total)} · ${item.name} · ${periodText(period)} (기준값, 합계 줄)`,
      };
    }
    if (this.bundle.coverage !== "all") return null;
    const label = `고른 ${this.rows.length}개 줄 합계 · ${item.name} · ${periodText(period)} (기준값)`;
    if (item.aggregation === "additive") {
      const sum = this.sum(item.name, period);
      return { ...sum, exact: true, source: "combined", label };
    }
    if (item.aggregation === "ratio") {
      const ratio = this.combinedRatio(item, period);
      if (!ratio) return null;
      return { ...ratio, exact: false, source: "combined", label };
    }
    this.note(`${item.name}은 합칠 수 없는 항목이라 합계 줄이 없으면 기준값 없이 진행`);
    return null;
  }

  private sum(itemName: string, period: string): { value: number; digits: number; refs: FactRef[] } {
    const cells = this.rows.map((row) => this.cell(row, itemName, period));
    const digits = Math.max(...cells.map((c) => c.digits));
    return { value: roundTo(cells.reduce((acc, c) => acc + c.value, 0), digits), digits, refs: cells.map((c) => c.ref) };
  }

  /** 분자 합 ÷ 분모 합 × 배수. 표시 자릿수는 그 비율 항목의 원본 자릿수다 */
  private combinedRatio(item: TableItem, period: string): { value: number; digits: number; refs: FactRef[] } | null {
    if (!item.numerator || !item.denominator) return null;
    const nums = this.rows.map((row) => this.cellOrNull(row, item.numerator as string, period));
    const dens = this.rows.map((row) => this.cellOrNull(row, item.denominator as string, period));
    if (nums.some((c) => !c) || dens.some((c) => !c)) {
      this.note(`${item.name} ${periodText(period)}: 분자·분모 값이 빈 줄이 있어 합친 비율을 만들지 않음`);
      return null;
    }
    const numSum = nums.reduce((acc, c) => acc + (c as Cell).value, 0);
    const denSum = dens.reduce((acc, c) => acc + (c as Cell).value, 0);
    if (denSum === 0) {
      this.note(`${item.name} ${periodText(period)}: 분모 합이 0이라 합친 비율을 만들지 않음`);
      return null;
    }
    const digits = Math.max(...this.rows.map((row) => this.cell(row, item.name, period).digits));
    return {
      value: cleanFloat((numSum / denSum) * (item.multiplier ?? 1)),
      digits,
      refs: [...nums, ...dens].map((c) => (c as Cell).ref),
    };
  }

  // ── 여러 줄 × 여러 시점: 줄별 변화량·증감률 순위 ───────

  private addChangeRanks(item: TableItem) {
    const first = this.periods[0];
    const last = this.periods[this.periods.length - 1];
    const span = `${periodText(first)}→${periodText(last)}`;
    const changes = this.rows.map((row) => {
      const start = this.cell(row, item.name, first);
      const end = this.cell(row, item.name, last);
      const diff = roundTo(end.value - start.value, Math.max(start.digits, end.digits));
      return { row, refs: [start.ref, end.ref], diff, rate: changeRate(start.value, diff) };
    });
    const n = changes.length;

    const diffs = changes.map((c) => c.diff);
    changes.forEach((c) => {
      const r = competitionRank(diffs, c.diff);
      this.add({
        kind: "changeRank",
        label: `${pathText(c.row)} · ${item.name} · ${span} 변화량 순위 (${n}개 중)`,
        refs: c.refs,
        value: r.rank,
        display: displayRank(r.rank, r.tied),
        rank: { ...r, of: n },
        note: null,
      });
    });

    // 시작값이 0 이하인 줄은 증감률이 없으므로 증감률 순위에서 뺀다. 변화량 순위에는 넣는다
    const rated = changes.filter((c) => c.rate.value !== null);
    const rates = rated.map((c) => c.rate.value as number);
    changes.forEach((c) => {
      if (c.rate.value === null) {
        this.add({
          kind: "changeRateRank",
          label: `${pathText(c.row)} · ${item.name} · ${span} 증감률 순위`,
          refs: c.refs,
          value: null,
          display: null,
          note: `${c.rate.note} 증감률 순위에서 뺌`,
        });
        return;
      }
      const r = competitionRank(rates, c.rate.value);
      this.add({
        kind: "changeRateRank",
        label: `${pathText(c.row)} · ${item.name} · ${span} 증감률 순위 (${rated.length}개 중)`,
        refs: c.refs,
        value: r.rank,
        display: displayRank(r.rank, r.tied),
        rank: { ...r, of: rated.length },
        note: null,
      });
    });
  }

  // ── 추가 계산 (데이터 선택에서 요청한 것만) ────────────

  private addExtra(calc: ExtraCalculation, item: TableItem, period: string) {
    const unit = this.unit(item);
    const name = `${item.name} · ${periodText(period)}`;
    if (calc.kind === "sum" || calc.kind === "share") {
      const sum = this.sum(item.name, period);
      if (calc.kind === "sum") {
        this.add({
          kind: "sum",
          label: `고른 ${this.rows.length}개 줄 합계 · ${name}`,
          refs: sum.refs,
          value: sum.value,
          display: displayValue(sum.value, sum.digits, unit),
          note: null,
        });
        return;
      }
      // 비중은 고른 줄의 합계에서 각 줄이 차지하는 몫이다 (selection/schema.ts 추가 계산)
      this.rows.forEach((row) => {
        const c = this.cell(row, item.name, period);
        const share = sum.value === 0 ? null : cleanFloat((c.value / sum.value) * 100);
        this.add({
          kind: "share",
          label: `${pathText(row)} · ${name} 고른 ${this.rows.length}개 줄 합계 중 비중`,
          refs: [c.ref, ...sum.refs],
          value: share,
          display: share === null ? null : displayShare(share),
          note: share === null ? "합계가 0이라 비중을 계산할 수 없음" : null,
        });
      });
      return;
    }
    const ratio = this.combinedRatio(item, period);
    this.add({
      kind: "combinedRatio",
      label: `고른 ${this.rows.length}개 줄 합친 비율 · ${name}`,
      refs: ratio?.refs ?? [],
      value: ratio?.value ?? null,
      display: ratio ? displayValue(ratio.value, ratio.digits, unit) : null,
      note: ratio ? null : "분자·분모 값이 없거나 분모 합이 0이라 계산할 수 없음",
    });
  }
}

/**
 * 증감률 = (끝값 − 시작값) ÷ 시작값 × 100.
 * 시작값이 0이면 나눌 수 없고, 음수면 부호가 실제 방향과 반대로 읽힐 수 있어 계산하지 않는다
 */
function changeRate(start: number, diff: number): { value: number | null; note: string | null } {
  if (start === 0) return { value: null, note: "시작값이 0이라 증감률을 계산할 수 없음." };
  if (start < 0) return { value: null, note: "시작값이 음수라 증감률의 부호가 실제 방향과 반대로 읽힐 수 있어 계산하지 않음." };
  return { value: cleanFloat((diff / start) * 100), note: null };
}

/** 큰 값이 1위. 같은 값은 공동 순위이고 다음 순위는 그 수만큼 건너뛴다 (예: 공동 6위 2곳 → 다음은 8위) */
function competitionRank(values: number[], value: number): { rank: number; tied: boolean } {
  return { rank: 1 + values.filter((v) => v > value).length, tied: values.filter((v) => v === value).length > 1 };
}

function directionOf(diff: number): Direction {
  return diff > 0 ? "up" : diff < 0 ? "down" : "flat";
}

function pathText(row: TidyRow): string {
  return row.path.length > 0 ? row.path.join(" > ") : "(분류 없음)";
}

function periodText(period: string): string {
  return period || "(시점 없음)";
}
