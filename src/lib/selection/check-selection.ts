import type { TidyRow, TidyTable } from "@/lib/structure/schema";

import type { Bundle, Selection } from "./schema";

// 문제 하나에 붙이는 예시 수. 너무 많으면 재시도 프롬프트가 길어진다
const MAX_EXAMPLES = 3;

/**
 * 묶음 하나의 합계 검산 결과. 화면의 "고른 데이터"에 함께 보여 준다.
 * passed = 필요한 값이 모두 합계 줄과 맞음, skipped = 전체 비교지만 검산하지 못했거나 일부 값이 비어 끝까지 맞추지 못함(내용은 note),
 * notApplicable = 일부 비교이거나 줄이 하나라 검산 대상이 아님
 */
export interface TotalCheck {
  bundle: string;
  status: "passed" | "skipped" | "notApplicable";
  note: string | null;
}

/** 데이터 선택 확인 결과. issues가 비어 있으면 통과다 */
export interface SelectionCheck {
  /** LLM에 그대로 피드백으로 보낸다 */
  issues: string[];
  totalChecks: TotalCheck[];
}

/**
 * 줄 id 앞에 그 묶음의 표 id가 붙어 오면(예: "t1.r5") 뗀다.
 * 입력 줄이 "t1.r5" 모양이라 모델이 그대로 옮겨 적는 일이 있다. 같은 표의 접두어라 뜻이 바뀌지 않으므로,
 * 표 전체를 다시 보내는 재시도 대신 코드가 맞춘다
 */
export function normalizeRowIds(selection: Selection): void {
  for (const bundle of selection.bundles) {
    const prefix = `${bundle.table}.`;
    const strip = (id: string) => (id.startsWith(prefix) ? id.slice(prefix.length) : id);
    bundle.rows = bundle.rows.map(strip);
    if (bundle.totalRow !== null) bundle.totalRow = strip(bundle.totalRow);
  }
}

/**
 * 데이터 선택을 정리된 표의 값으로 확인한다 (설계서 4.4, 5.4).
 * 만들 수 없음(unavailable)으로 답한 경우는 여기서 보지 않는다 (select-data.ts가 멈춘다).
 */
export function checkSelection(selection: Selection, tables: TidyTable[]): SelectionCheck {
  const issues: string[] = [];
  const totalChecks: TotalCheck[] = [];
  if (selection.bundles.length === 0) {
    return { issues: ["데이터 묶음이 없습니다. 주제에 답할 묶음을 고르거나, 만들 수 없으면 unavailable에 이유를 적으세요."], totalChecks };
  }

  const bundleIds = new Set<string>();
  for (const bundle of selection.bundles) {
    if (bundleIds.has(bundle.id)) issues.push(`묶음 id "${bundle.id}"가 겹칩니다. 묶음마다 다른 id를 쓰세요.`);
    bundleIds.add(bundle.id);
    const table = tables.find((t) => t.id === bundle.table);
    if (!table) {
      issues.push(`[${bundle.id}] 표 "${bundle.table}"는 없습니다. 있는 표 id: ${tables.map((t) => t.id).join(", ")}`);
      continue;
    }
    checkBundle(bundle, table, issues, totalChecks);
  }
  checkChecklist(selection, issues);
  checkExtraCalculations(selection, tables, issues);
  return { issues, totalChecks };
}

function checkBundle(bundle: Bundle, table: TidyTable, issues: string[], totalChecks: TotalCheck[]) {
  const at = `[${bundle.id}]`;
  const rowsById = new Map(table.rows.map((row) => [row.id, row]));
  const itemNames = new Set(table.items.map((item) => item.name));
  const before = issues.length;

  const unknownRows = bundle.rows.filter((id) => !rowsById.has(id));
  if (unknownRows.length > 0) issues.push(`${at} 표 ${table.id}에 없는 줄 id: ${unknownRows.slice(0, MAX_EXAMPLES).join(", ")}`);
  const unknownItems = bundle.items.filter((name) => !itemNames.has(name));
  if (unknownItems.length > 0) issues.push(`${at} 표 ${table.id}에 없는 항목 name: ${unknownItems.join(", ")}`);
  const unknownPeriods = bundle.periods.filter((p) => !table.periods.includes(p));
  if (unknownPeriods.length > 0) issues.push(`${at} 표 ${table.id}에 없는 시점: ${unknownPeriods.join(", ")}. 시점 목록의 글자를 그대로 쓰세요.`);
  if (bundle.totalRow !== null && !rowsById.has(bundle.totalRow)) issues.push(`${at} 합계 줄 "${bundle.totalRow}"는 표 ${table.id}에 없습니다.`);
  if (issues.length > before) return;

  // 같은 줄·시점·항목이 두 번 들어가면 차트에 같은 값이 두 번 그려진다. 다른 값을 쓰려다 실수했을 수 있어 지우지 않고 다시 받는다
  for (const [label, values] of [["줄", bundle.rows], ["시점", bundle.periods], ["항목", bundle.items]] as const) {
    const duplicates = values.filter((v, i) => values.indexOf(v) !== i);
    if (duplicates.length > 0) issues.push(`${at} 같은 ${label}을 두 번 넣었습니다: ${[...new Set(duplicates)].map((v) => v || "(시점 없음)").join(", ")}. 한 번만 넣으세요.`);
  }
  if (bundle.totalRow !== null && bundle.rows.includes(bundle.totalRow)) {
    issues.push(`${at} 합계 줄 ${bundle.totalRow}를 rows에도 넣었습니다. 합계 줄은 확인용이라 rows에 넣지 않습니다.`);
  }

  const rows = [...new Set(bundle.rows)].map((id) => rowsById.get(id) as TidyRow);
  const total = bundle.totalRow === null ? null : (rowsById.get(bundle.totalRow) as TidyRow);
  checkOverlap(at, rows, issues);
  checkEmpty(at, bundle, rows, issues);
  checkUnits(at, bundle, table, total ? [...rows, total] : rows, issues);
  checkCoverage(bundle, table, rows, total, issues, totalChecks);
}

/**
 * 설계서 4.4: 상위 줄과 그 하위 줄을 함께 고르지 않는다.
 * 분류 경로가 다른 줄 경로의 앞부분이면 상위 줄이다 (예: 총지수 ⊃ 총지수 > 농림수산품).
 * 상위 칸에 "소계" 같은 글자가 적힌 표(예시 1)는 경로 길이가 같아 여기서 잡히지 않는다. 그런 표는 합계 검산이 잡는다
 */
function checkOverlap(at: string, rows: TidyRow[], issues: string[]) {
  const pairs: string[] = [];
  let count = 0;
  for (const upper of rows) {
    for (const lower of rows) {
      if (upper === lower || upper.path.length >= lower.path.length) continue;
      if (!upper.path.every((name, i) => lower.path[i] === name)) continue;
      count += 1;
      if (pairs.length < MAX_EXAMPLES) pairs.push(`${upper.id} ${pathOf(upper)} ⊃ ${lower.id} ${pathOf(lower)}`);
    }
  }
  if (count > 0) issues.push(`${at} 상위 줄과 그 하위 줄을 함께 골랐습니다 (${count}쌍, 예: ${pairs.join("; ")}). 비교할 단계 하나만 고르세요.`);
}

/** 설계서 4.4: 고른 줄의 요청 시점 값이 비어 있지 않아야 한다 */
function checkEmpty(at: string, bundle: Bundle, rows: TidyRow[], issues: string[]) {
  const empty: string[] = [];
  let emptyCount = 0;
  for (const row of rows) {
    for (const item of bundle.items) {
      for (const period of bundle.periods) {
        const v = row.values[item]?.[period];
        if (v && v.value !== null) continue;
        emptyCount += 1;
        if (empty.length < MAX_EXAMPLES) empty.push(`${row.id} ${pathOf(row)} / ${item} / ${period || "(시점 없음)"}: ${v ? `"${v.raw.trim()}"` : "칸 없음"}`);
      }
    }
  }
  if (emptyCount > 0) {
    issues.push(`${at} 고른 줄·항목·시점 중 값이 없는 칸이 ${emptyCount}개 있습니다 (예: ${empty.join("; ")}). 값이 있는 줄을 고르거나, 답할 데이터가 없으면 unavailable로 답하세요.`);
  }
}

/**
 * 한 묶음 안의 줄은 단위가 같아야 비교할 수 있다. 값의 단위는 row.unit ?? item.unit 이다 (설계서 4.2).
 * 예: 생산자물가지수에서 기준 시점이 2020=100인 줄과 2025.12=100인 줄은 같은 차트에서 비교할 수 없다
 */
function checkUnits(at: string, bundle: Bundle, table: TidyTable, rows: TidyRow[], issues: string[]) {
  for (const name of bundle.items) {
    const item = table.items.find((i) => i.name === name);
    const byUnit = new Map<string, string[]>();
    for (const row of rows) {
      const unit = (row.unit ?? item?.unit ?? "").trim() || "(단위 없음)";
      byUnit.set(unit, [...(byUnit.get(unit) ?? []), row.id]);
    }
    if (byUnit.size > 1) {
      const groups = [...byUnit.entries()].map(([unit, ids]) => `${unit}: ${ids.slice(0, MAX_EXAMPLES).join(", ")}${ids.length > MAX_EXAMPLES ? " 등" : ""}`);
      issues.push(`${at} 항목 "${name}"의 단위가 줄마다 다릅니다 (${groups.join("; ")}). 단위가 다른 줄은 한 묶음에서 비교할 수 없으니 단위가 같은 줄만 고르세요.`);
    }
  }
}

/**
 * 주제가 요구한 비교 범위(coverage)에 따라 합계 검산을 정한다 (설계서 4.4).
 * - 전체 비교(all): 합계 줄이 있으면 반드시 적고 코드가 검산한다. 비워 두면 깜빡한 것인지 정말 없는 것인지 코드가 구분할 수 없어,
 *   정말 없으면 이유를 적게 하고 "검산 안 함"으로 남긴다
 * - 일부 비교(subset)와 줄 하나: 더해도 맞춰 볼 합계가 없어 검산 대상이 아니다
 * 범위와 합계 줄을 같은 모델이 답하므로 범위를 잘못 답하면 여기서 잡히지 않는다. 고른 줄이 맞는지는 기대 결과 테스트로 확인한다
 */
function checkCoverage(bundle: Bundle, table: TidyTable, rows: TidyRow[], total: TidyRow | null, issues: string[], totalChecks: TotalCheck[]) {
  const at = `[${bundle.id}]`;
  const record = (status: TotalCheck["status"], note: string | null) => totalChecks.push({ bundle: bundle.id, status, note });
  if (rows.length <= 1) {
    record("notApplicable", null);
    return;
  }
  if (bundle.coverage === null) {
    issues.push(`${at} 여러 줄을 고른 묶음은 coverage에 주제가 요구한 비교 범위(all 또는 subset)를 적으세요.`);
    return;
  }
  if (bundle.coverage === "subset") {
    if (total) issues.push(`${at} 일부만 비교하는 묶음(subset)은 totalRow를 null로 둡니다. 주제가 전체 비교를 요구하면 coverage를 all로 하세요.`);
    else record("notApplicable", null);
    return;
  }
  if (!total) {
    const reason = bundle.totalMissingReason?.trim();
    if (!reason) {
      issues.push(
        `${at} 주제가 전체 비교(all)를 요구하는데 totalRow가 비어 있습니다. ` +
          "고른 줄들을 모두 합친 범위의 줄(예: 17개 시도를 고르면 전국)이 표에 있으면 totalRow에 그 줄 id를, 정말 없으면 totalMissingReason에 이유를 적으세요.",
      );
    } else {
      record("skipped", `합계 줄 없음: ${reason}`);
    }
    return;
  }
  const result = checkTotal(bundle, table, rows, total, issues);
  if (result) record(result.status, result.note);
}

/**
 * 설계서 4.4: 합계 줄이 있으면 고른 줄의 합이 합계 줄과 같은지 본다.
 * 더할 수 있는 항목은 그 항목을, 분자·분모 비율은 분자 항목과 분모 항목을 각각 대조한다.
 * 반올림된 비율끼리만 비교하는 것보다, 원본에 있는 분자·분모 수로 비교해야 잘못 고른 줄이 확실히 드러난다.
 * 그 밖의 항목(other)은 합칠 수 없어 대조하지 않는다 (설계서 4.3).
 * 맞지 않거나 맞춰 볼 값이 하나도 없으면 문제로 올리고 null을 돌려준다.
 * 모두 맞으면 passed, 맞춘 곳은 모두 일치하지만 일부가 비어 끝까지 맞추지 못했으면 skipped다
 */
function checkTotal(bundle: Bundle, table: TidyTable, rows: TidyRow[], total: TidyRow, issues: string[]): Omit<TotalCheck, "bundle"> | null {
  const itemsByName = new Map(table.items.map((item) => [item.name, item]));
  const toCompare = new Set<string>();
  for (const name of bundle.items) {
    const item = itemsByName.get(name);
    if (!item) continue;
    if (item.aggregation === "additive") toCompare.add(name);
    if (item.aggregation === "ratio" && item.numerator && item.denominator) {
      toCompare.add(item.numerator);
      toCompare.add(item.denominator);
    }
  }
  if (toCompare.size === 0) {
    return { status: "skipped", note: "더할 수 있는 항목(additive)이나 분자·분모 비율(ratio)이 없어 합계를 맞춰 볼 수 없음" };
  }

  let compared = 0;
  let skippedCount = 0;
  const skipped: string[] = [];
  const matched: string[] = [];
  const mismatches: string[] = [];
  let mismatchCount = 0;
  for (const name of toCompare) {
    for (const period of bundle.periods) {
      const totalValue = total.values[name]?.[period];
      const parts = rows.map((row) => ({ row, v: row.values[name]?.[period] }));
      const missing = [...(!totalValue || totalValue.value === null ? [total] : []), ...parts.filter((p) => !p.v || p.v.value === null).map((p) => p.row)];
      if (missing.length > 0) {
        skippedCount += 1;
        if (skipped.length < MAX_EXAMPLES) skipped.push(`${name} ${period || "(시점 없음)"}: ${missing.slice(0, MAX_EXAMPLES).map((r) => `${r.id} ${pathOf(r)}`).join(", ")} 값 없음`);
        continue;
      }
      compared += 1;
      if (matched.length < MAX_EXAMPLES) matched.push(`${name} ${period || "(시점 없음)"}`);
      const values = parts.map((p) => p.v as NonNullable<typeof p.v>);
      const sum = values.reduce((acc, v) => acc + (v.value as number), 0);
      // 표의 값은 반올림돼 있으므로 더한 칸 수(합계 줄 포함)만큼 표시 자릿수의 반 칸씩 차이를 허용한다
      const digits = Math.max(...[totalValue as NonNullable<typeof totalValue>, ...values].map((v) => decimals(v.raw)));
      const tolerance = (values.length + 1) * 0.5 * 10 ** -digits + 1e-9;
      if (Math.abs(sum - (totalValue?.value as number)) > tolerance) {
        mismatchCount += 1;
        if (mismatches.length < MAX_EXAMPLES) mismatches.push(`${name} ${period || "(시점 없음)"}: 고른 줄의 합 ${round(sum, digits)}, 합계 줄 ${totalValue?.raw.trim()}`);
      }
    }
  }

  if (compared === 0) {
    // 하나도 맞춰 보지 못했으면 데이터가 빈 것이 아니라 합계 줄을 잘못 고른 것(예: 값이 모두 빈 통합 지역 줄)일 수 있어 다시 받는다
    issues.push(`[${bundle.id}] 합계 줄 ${total.id} ${pathOf(total)}와 고른 줄로 합계를 맞춰 볼 값이 없습니다 (예: ${skipped.join("; ")}). 값이 있는 합계 줄과 줄을 골랐는지 확인하세요.`);
    return null;
  }
  if (mismatchCount > 0) {
    issues.push(
      `[${bundle.id}] 고른 줄 ${rows.length}개의 합이 합계 줄 ${total.id} ${pathOf(total)}와 ${mismatchCount}곳 맞지 않습니다 (예: ${mismatches.join("; ")}). ` +
        "빠진 줄, 잘못 고른 줄, 상위 줄과 하위 줄을 함께 고른 곳이 없는지, 합계 줄이 고른 줄들의 합계가 맞는지 확인하세요.",
    );
    return null;
  }
  if (skippedCount > 0) {
    // 필요한 값(비율이면 분자·분모 모두)을 전부 맞춰 봤을 때만 통과다. 일부가 비어 있으면 합계 줄은 그대로 두고 검산 미완료로 남긴다.
    // 어느 값이 비었는지는 코드가 알고 LLM이 바꿀 수 없으므로 다시 묻지 않는다
    const more = (shown: number, count: number) => (count > shown ? ` 외 ${count - shown}곳` : "");
    return {
      status: "skipped",
      note: `합계 일치: ${matched.join(", ")}${more(matched.length, compared)}. 값이 비어 검산 미완료: ${skipped.join("; ")}${more(skipped.length, skippedCount)}`,
    };
  }
  return { status: "passed", note: `${compared}곳 맞음` };
}

/** 설계서 5.4: 데이터 선택 직후, 고른 데이터가 체크리스트의 기간·항목·개수를 묶음마다 만족하는지 본다 */
function checkChecklist(selection: Selection, issues: string[]) {
  const bundles = new Map(selection.bundles.map((b) => [b.id, b]));
  const { checklist } = selection;
  const conditions = [...checklist.periods, ...checklist.items, ...checklist.scopes, ...checklist.counts, ...checklist.charts];
  const unknown = [...new Set(conditions.map((c) => c.bundle).filter((id) => !bundles.has(id)))];
  if (unknown.length > 0) issues.push(`체크리스트가 없는 묶음 id를 가리킵니다: ${unknown.join(", ")}`);

  for (const c of checklist.periods) {
    const bundle = bundles.get(c.bundle);
    if (!bundle) continue;
    const missing = c.periods.filter((p) => !bundle.periods.includes(p));
    const extra = bundle.periods.filter((p) => !c.periods.includes(p));
    if (missing.length > 0 || extra.length > 0) {
      issues.push(
        `[${bundle.id}] 시점이 체크리스트 기간("${c.text}")과 다릅니다` +
          `${missing.length > 0 ? ` (빠진 시점: ${missing.join(", ")})` : ""}${extra.length > 0 ? ` (기간 밖 시점: ${extra.join(", ")})` : ""}.`,
      );
    }
  }
  for (const c of checklist.items) {
    const bundle = bundles.get(c.bundle);
    if (!bundle) continue;
    const missing = c.items.filter((name) => !bundle.items.includes(name));
    if (missing.length > 0) issues.push(`[${bundle.id}] 체크리스트 항목("${c.text}") 중 묶음에 없는 항목: ${missing.join(", ")}`);
  }
  for (const c of checklist.counts) {
    const bundle = bundles.get(c.bundle);
    if (!bundle) continue;
    if (bundle.rows.length !== c.count) {
      issues.push(`[${bundle.id}] 고른 줄이 ${bundle.rows.length}개인데 체크리스트 개수("${c.text}")는 ${c.count}개입니다.`);
    }
  }
}

/** 설계서 5.1: 추가 계산은 집계 방식(4.3)에 맞는 것만 요청할 수 있다 */
function checkExtraCalculations(selection: Selection, tables: TidyTable[], issues: string[]) {
  const bundles = new Map(selection.bundles.map((b) => [b.id, b]));
  for (const calc of selection.extraCalculations) {
    const bundle = bundles.get(calc.bundle);
    if (!bundle) {
      issues.push(`추가 계산이 없는 묶음 id "${calc.bundle}"를 가리킵니다.`);
      continue;
    }
    if (!bundle.items.includes(calc.item)) {
      issues.push(`[${bundle.id}] 추가 계산의 항목 "${calc.item}"이 묶음에 없습니다.`);
      continue;
    }
    const item = tables.find((t) => t.id === bundle.table)?.items.find((i) => i.name === calc.item);
    if (!item) continue;
    const allowed = calc.kind === "combinedRatio" ? item.aggregation === "ratio" : item.aggregation === "additive";
    if (!allowed) {
      issues.push(`[${bundle.id}] 항목 "${calc.item}"(${item.aggregation})에는 ${calc.kind} 계산을 할 수 없습니다. sum·share는 additive, combinedRatio는 ratio 항목에만 씁니다.`);
    }
  }
}

function pathOf(row: TidyRow): string {
  return row.path.length > 0 ? row.path.join(" > ") : "(분류 없음)";
}

function decimals(raw: string): number {
  const text = raw.trim().replace(/,/g, "");
  const dot = text.indexOf(".");
  if (dot < 0) return 0;
  return text.slice(dot + 1).match(/^\d*/)?.[0].length ?? 0;
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
