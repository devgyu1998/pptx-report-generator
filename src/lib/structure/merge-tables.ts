import { orderPeriods } from "./periods";
import type { TableItem, TidyRow, TidyTable } from "./schema";

// 문제 하나에 붙이는 예시 수
const MAX_EXAMPLES = 3;

/**
 * 구조가 같은 표를 하나로 합친다 (설계서 4.2).
 * 구조가 같다 = 항목 label(원본 글자)이 모두 같고, 분류 단계 수와 시점 주기가 같다.
 * 모델이 붙인 이름(항목 name, 분류 이름)은 파일마다 다르게 답할 수 있어 기준으로 쓰지 않는다.
 * 같은 분류·항목·시점이 겹치면 값이 같을 때 하나만 남기고, 다르면 고르지 않고 멈춘다 (stops).
 * 같은 통계표를 여러 형식으로 올렸거나(중복 시트), 기간을 나눠 받은 경우가 하나의 표가 된다.
 */
export function mergeTables(tables: TidyTable[], stops: string[]): TidyTable[] {
  const groups = new Map<string, TidyTable[]>();
  for (const table of tables) {
    const key = structureKey(table);
    const group = groups.get(key);
    if (group) group.push(table);
    else groups.set(key, [table]);
  }
  return [...groups.values()].map((group, i) => {
    const merged = group.length === 1 ? group[0] : mergeGroup(group, stops);
    return { ...merged, id: `t${i + 1}` };
  });
}

function structureKey(table: TidyTable): string {
  const labels = table.items.map((item) => item.label.trim()).sort();
  return JSON.stringify([table.frequency, table.categoryNames.length, labels]);
}

function mergeGroup(group: TidyTable[], stops: string[]): TidyTable {
  const [first] = group;
  const at = `[${group.map((t) => `${t.file} / ${t.sheet}`).join(", ")}]`;
  const items = mergeItems(group, stops, at);
  const nameByLabel = new Map(items.map((item) => [item.label.trim(), item.name]));

  const rows = new Map<string, TidyRow>();
  // 겹친 값을 비교할 때 쓰는 값의 단위(row.unit ?? item.unit). 키는 분류 경로·항목·시점
  const unitOf = new Map<string, string | null>();
  const conflicts: string[] = [];
  let conflictCount = 0;
  // 같은 칸이 두 확인에 모두 걸릴 수 있어 칸 키로 한 번만 센다
  const unitConflicts = new Map<string, string>();
  for (const table of group) {
    // 표마다 모델이 붙인 항목 name이 다를 수 있어, label로 첫 표의 name에 맞춘다
    const toName = new Map(table.items.map((item) => [item.name, nameByLabel.get(item.label.trim()) ?? item.name]));
    const itemUnit = new Map(table.items.map((item) => [item.name, item.unit?.trim() || null]));
    for (const row of table.rows) {
      const key = row.path.join("\u0000");
      let target = rows.get(key);
      if (!target) {
        target = { id: "", path: row.path, unit: row.unit, values: {} };
        rows.set(key, target);
      }
      // 한쪽 표에만 단위 열이 있으면 그 줄 단위를 남긴다. 값의 단위가 다르면 아래에서 멈춘다
      target.unit ??= row.unit;
      for (const [itemName, byPeriod] of Object.entries(row.values)) {
        const name = toName.get(itemName) ?? itemName;
        const unit = row.unit ?? itemUnit.get(itemName) ?? null;
        const targetByPeriod = (target.values[name] ??= {});
        for (const [period, value] of Object.entries(byPeriod)) {
          const cellKey = `${key}\u0001${name}\u0001${period}`;
          const existing = targetByPeriod[period];
          const where = `${row.path.join(" > ") || "(분류 없음)"} / ${name} / ${period || "(시점 없음)"}`;
          if (!existing) {
            targetByPeriod[period] = value;
            unitOf.set(cellKey, unit);
            continue;
          }
          if (existing.value !== value.value) {
            conflictCount += 1;
            if (conflicts.length < MAX_EXAMPLES) conflicts.push(`${where}: ${existing.raw} ≠ ${value.raw}`);
          }
          // 단위를 모르는 쪽(null)은 비교하지 않는다. 단위 누락은 합친 뒤 fillMissingUnits가 본다
          const existingUnit = unitOf.get(cellKey) ?? null;
          if (existingUnit !== null && unit !== null && existingUnit !== unit) {
            unitConflicts.set(cellKey, `${where}: ${existingUnit} ≠ ${unit}`);
          }
          if (existingUnit === null) unitOf.set(cellKey, unit);
        }
      }
    }
  }
  // 줄 단위를 한쪽 표에서 가져왔으면, 다른 표에서 온 값이 원래 갖던 단위와 달라질 수 있다. 합친 결과로 다시 본다
  const mergedUnit = new Map(items.map((item) => [item.name, item.unit?.trim() || null]));
  for (const [key, row] of rows) {
    for (const [name, byPeriod] of Object.entries(row.values)) {
      for (const period of Object.keys(byPeriod)) {
        const cellKey = `${key}\u0001${name}\u0001${period}`;
        const original = unitOf.get(cellKey) ?? null;
        const applied = row.unit ?? mergedUnit.get(name) ?? null;
        if (original !== null && applied !== null && original !== applied && !unitConflicts.has(cellKey)) {
          unitConflicts.set(cellKey, `${row.path.join(" > ") || "(분류 없음)"} / ${name} / ${period || "(시점 없음)"}: ${original} ≠ ${applied}`);
        }
      }
    }
  }
  if (conflictCount > 0) {
    stops.push(`${at}: 같은 표로 보이는 파일들에서 같은 분류·항목·시점의 값이 ${conflictCount}곳 다릅니다 (예: ${conflicts.join("; ")}). 어느 값이 맞는지 정할 수 없어 멈춥니다. 파일을 확인해 주세요.`);
  }
  if (unitConflicts.size > 0) {
    stops.push(`${at}: 같은 표로 보이는 파일들에서 같은 분류·항목·시점의 단위가 ${unitConflicts.size}곳 다릅니다 (예: ${[...unitConflicts.values()].slice(0, MAX_EXAMPLES).join("; ")}). 어느 단위가 맞는지 정할 수 없어 멈춥니다. 파일을 확인해 주세요.`);
  }

  const periodSet = new Set(group.flatMap((t) => t.periods));
  if (periodSet.size > 1) periodSet.delete("");
  const periods = orderPeriods([...periodSet], first.frequency).ordered;

  return {
    ...first,
    sources: group.flatMap((t) => t.sources),
    items,
    periods: periods.length > 0 ? periods : [""],
    rows: [...rows.values()].map((row, i) => ({ ...row, id: `r${i + 1}` })),
  };
}

/** 첫 표의 항목을 쓰고, 단위는 단위가 있는 표에서 가져온다. 단위가 서로 다르면 멈춘다 */
function mergeItems(group: TidyTable[], stops: string[], at: string): TableItem[] {
  return group[0].items.map((item) => {
    const units = new Set(
      group.flatMap((t) => t.items.filter((o) => o.label.trim() === item.label.trim() && o.unit?.trim()).map((o) => (o.unit as string).trim())),
    );
    if (units.size > 1) {
      stops.push(`${at}: 항목 "${item.name}"의 단위가 파일마다 다릅니다 (${[...units].join(", ")}). 단위를 확인해 주세요.`);
    }
    return { ...item, unit: units.size === 1 ? [...units][0] : item.unit, unitFrom: null };
  });
}
