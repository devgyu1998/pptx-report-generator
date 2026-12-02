import type { RawFile, RawSheet } from "@/lib/read/types";

import { mergeTables } from "./merge-tables";
import { isPeriodLabel, orderPeriods, splitPeriodMarker } from "./periods";
import type { DataLayout, Item, SheetStructure, Structure, TidyRow, TidyTable, TidyValue } from "./schema";

// 문제 하나에 예시를 너무 많이 붙이면 재시도 프롬프트가 길어진다
const MAX_EXAMPLES = 3;

/** 구조 설명을 적용한 결과. issues와 stops가 모두 비어 있어야 다음 단계로 간다 */
export interface BuildResult {
  tables: TidyTable[];
  /** 구조 설명이 실제 파일과 맞지 않는 곳. LLM에 그대로 피드백으로 보낸다 (설계서 4.2) */
  issues: string[];
  /** 구조 설명을 다시 받아도 해결되지 않는 파일 쪽 문제. 재시도하지 않고 멈춰서 알린다 (설계서 1장 원칙 5) */
  stops: string[];
}

/**
 * 구조 설명대로 파일 전체를 정리된 표로 만들고 확인한다 (설계서 4.2).
 * 데이터 시트마다 표를 만든 뒤, 구조가 같은 표는 하나로 합친다 (merge-tables.ts).
 */
export function buildTables(files: RawFile[], structure: Structure): BuildResult {
  const issues: string[] = [];
  const stops: string[] = [];
  const described = new Map(structure.sheets.map((s) => [sheetKey(s.file, s.sheet), s]));

  for (const s of structure.sheets) {
    const file = files.find((f) => f.name === s.file);
    if (!file?.sheets.some((sheet) => sheet.name === s.sheet)) {
      issues.push(`파일 "${s.file}"의 시트 "${s.sheet}"는 없습니다. 실제 파일·시트 이름을 그대로 쓰세요.`);
    }
  }

  let tables: TidyTable[] = [];
  for (const file of files) {
    for (const sheet of file.sheets) {
      const desc = described.get(sheetKey(file.name, sheet.name));
      if (!desc) {
        issues.push(`파일 "${file.name}"의 시트 "${sheet.name}"에 대한 설명이 없습니다.`);
        continue;
      }
      if (desc.kind !== "data") continue;
      if (!desc.layout) {
        issues.push(`${where(desc)}: 데이터 시트인데 layout이 비어 있습니다.`);
        continue;
      }
      const table = buildTable(file.name, sheet, desc.layout, `t${tables.length + 1}`, issues, stops, where(desc));
      if (table) tables.push(table);
    }
  }

  if (issues.length === 0 && tables.length === 0) {
    // 설계서 10장: 데이터 시트가 없으면(주석·메타 시트만 있으면) 멈춘다
    issues.push("데이터 시트가 하나도 없습니다. 주석·메타 시트로 판단한 시트 중 값이 든 표가 있는지 다시 보세요.");
  }
  // 합치기와 단위 확인은 구조 설명이 맞은 뒤에 한다.
  // 설명이 틀린 채로 합치면 값이 다르다고 멈추거나, 다시 받을 설명에 들어올 단위를 없다고 멈출 수 있다
  if (issues.length === 0) {
    tables = mergeTables(tables, stops);
    fillMissingUnits(tables, stops);
  } else {
    // 같은 이유로, 설명이 틀린 동안 나온 멈춤(예: 값 범위에 잘못 들어온 글자 열)은 버리고 다시 받는다
    stops.length = 0;
  }
  return { tables, issues, stops };
}

/**
 * 설계서 4.2: 단위는 항목마다 갖고, 단위 열이 있는 표는 줄마다 갖는다. 값의 단위는 row.unit ?? item.unit 이다.
 * 이 항목의 값이 있는 모든 줄에 줄 단위가 있으면 항목 단위는 없어도 된다.
 * 항목 단위가 필요한데 없으면, 함께 올린 다른 표에서 항목 이름(label)이 글자까지 같은 항목의 단위를 쓴다 (같은 통계표를 여러 형식으로 올린 경우).
 * 그래도 없거나 다른 표들의 단위가 서로 다르면, 다시 묻지 않고 멈춘다 (설계서 10장: 단위를 찾지 못하면 멈춘다)
 */
function fillMissingUnits(tables: TidyTable[], stops: string[]) {
  for (const table of tables) {
    for (const item of table.items) {
      if (item.unit?.trim()) continue;
      if (table.rows.every((row) => row.unit !== null || !(item.name in row.values))) continue;
      const found = tables.flatMap((other) =>
        other === table
          ? []
          : other.items
              .filter((o) => o.label.trim() === item.label.trim() && o.unit?.trim() && o.unitFrom === null)
              .map((o) => ({ tableId: other.id, unit: o.unit as string })),
      );
      const units = new Set(found.map((f) => f.unit.trim()));
      // 합친 표면 모든 시트를 적어야 어느 파일에 단위가 없는지 알 수 있다
      const at = `[${table.sources.map((s) => `${s.file} / ${s.sheet}`).join(", ")}]`;
      if (units.size === 1) {
        item.unit = found[0].unit;
        item.unitFrom = found[0].tableId;
      } else if (units.size > 1) {
        stops.push(`${at}: 항목 "${item.name}"의 단위가 이 표에는 없고, 같은 이름의 다른 표들에서는 서로 다릅니다 (${[...units].join(", ")}). 단위를 확인해 주세요.`);
      } else {
        stops.push(`${at}: 항목 "${item.name}"의 단위를 표·제목·주석 어디에서도 찾지 못했습니다. 단위가 적힌 파일을 함께 올리거나 단위를 알려 주세요.`);
      }
    }
  }
}

function sheetKey(file: string, sheet: string): string {
  return `${file}\u0000${sheet}`;
}

function where(s: SheetStructure): string {
  return `[${s.file} / ${s.sheet}]`;
}

function buildTable(
  fileName: string,
  sheet: RawSheet,
  layout: DataLayout,
  id: string,
  issues: string[],
  stops: string[],
  at: string,
): TidyTable | null {
  const before = issues.length;
  checkLayout(sheet, layout, issues, at);
  if (issues.length > before) return null;

  const itemsByLabel = new Map(layout.items.map((item) => [item.label.trim(), item]));
  const itemNames = new Set(layout.items.map((item) => item.name));
  checkItems(layout.items, itemNames, issues, at);

  const endRow = layout.dataEndRow ?? sheet.rows.length - 1;
  const rows = new Map<string, TidyRow>();
  const periodLabels: string[] = [];
  const unknownItems = new Set<string>();
  const prefixed: string[] = [];
  let prefixedCount = 0;
  const duplicates: string[] = [];
  const missingLabels: string[] = [];
  const numericUnits: string[] = [];
  // 정리된 한 줄이 원본 여러 행에서 올 수 있다(시점이 열에 있는 표). 그 행들의 단위 칸을 모아 서로 다른지 본다
  const unitsByRow = new Map<string, Set<string>>();
  const categoryState = createCategoryState(layout, isIndented(sheet, layout, endRow));

  for (let r = layout.dataStartRow; r <= endRow; r += 1) {
    const cells = sheet.rows[r] ?? [];
    const valueCells = cells.slice(layout.valueStartCol, layout.valueEndCol + 1);
    const categoryCells = layout.categories.map((c) => cells[c.column] ?? "");
    if (valueCells.every((v) => v.trim() === "") && categoryCells.every((v) => v.trim() === "")) {
      continue;
    }
    const path = categoryState.next(categoryCells);
    if (path === null) {
      if (missingLabels.length < MAX_EXAMPLES) missingLabels.push(`${r}행`);
      continue;
    }
    // 설계서 4.2: 단위 열이 있으면 줄마다 그 칸을 단위로 쓴다. 빈 칸은 항목 단위를 쓰도록 null로 둔다
    const rowUnit = layout.unitColumn === null ? null : (cells[layout.unitColumn] ?? "").trim() || null;
    if (rowUnit !== null && isPlainNumber(rowUnit) && numericUnits.length < MAX_EXAMPLES) {
      numericUnits.push(`${r}행 "${rowUnit}"`);
    }
    const rowKey = path.join("\u0000");
    let row = rows.get(rowKey);
    if (!row) {
      row = { id: "", path, unit: rowUnit, values: {} };
      rows.set(rowKey, row);
    }
    if (layout.unitColumn !== null) {
      const seen = unitsByRow.get(rowKey) ?? new Set<string>();
      seen.add(rowUnit ?? "");
      unitsByRow.set(rowKey, seen);
    }

    for (let c = layout.valueStartCol; c <= layout.valueEndCol; c += 1) {
      const periodLabel = axisLabel(sheet, layout.period, r, c, layout.valueStartCol) ?? "";
      const { period, marker: periodMarker } = splitPeriodMarker(periodLabel, layout.period.frequency);
      const itemLabel =
        layout.item.where === "none" ? (layout.item.onlyItem ?? "") : (axisLabel(sheet, layout.item, r, c, layout.valueStartCol) ?? "");
      if ((layout.period.where !== "none" && period.trim() === "") || itemLabel.trim() === "") {
        if (missingLabels.length < MAX_EXAMPLES) missingLabels.push(`${r}행 ${c}열`);
        continue;
      }
      const item = itemsByLabel.get(itemLabel.trim());
      if (!item) {
        unknownItems.add(itemLabel.trim());
        continue;
      }
      const raw = cells[c] ?? "";
      const parsed = parseValue(raw, rowUnit ?? item.unit);
      if (parsed === "prefixed") {
        prefixedCount += 1;
        if (prefixed.length < MAX_EXAMPLES) prefixed.push(`${r}행 ${c}열 "${raw}"`);
        continue;
      }
      const periodKey = period.trim();
      if (!periodLabels.includes(periodKey)) periodLabels.push(periodKey);
      const byPeriod = (row.values[item.name] ??= {});
      if (byPeriod[periodKey]) {
        if (duplicates.length < MAX_EXAMPLES) duplicates.push(`${path.join(" > ")} / ${item.name} / ${periodKey || "(시점 없음)"}`);
        continue;
      }
      const value: TidyValue = {
        value: parsed.value,
        raw,
        marker: [parsed.marker, periodMarker].filter(Boolean).join(" ") || null,
        source: { file: fileName, sheet: sheet.name, row: r, col: c },
      };
      byPeriod[periodKey] = value;
    }
  }

  if (missingLabels.length > 0) {
    issues.push(`${at}: 분류·시점·항목 이름이 비어 있는 값이 있습니다 (예: ${missingLabels.join(", ")}). 헤더 행, 데이터 시작 행, 분류 열을 확인하세요.`);
  }
  if (unknownItems.size > 0) {
    issues.push(`${at}: items에 없는 항목 이름이 있습니다: ${[...unknownItems].slice(0, MAX_EXAMPLES * 2).map((s) => `"${s}"`).join(", ")}. 헤더에 적힌 글자 그대로 label에 넣으세요.`);
  }
  if (prefixedCount > 0) {
    stops.push(
      `${at}: 숫자 앞에 글자가 붙은 값 칸이 ${prefixedCount}개 있습니다 (예: ${prefixed.join(", ")}). ` +
        "앞에 붙은 기호는 부호나 뜻을 바꿀 수 있어(예: 감소 표시) 그대로 읽지 않습니다. 원본에서 숫자만 남겨 다시 올려 주세요.",
    );
  }
  if (duplicates.length > 0) {
    issues.push(`${at}: 같은 분류·항목·시점에 값이 두 번 나옵니다 (예: ${duplicates.join("; ")}). 분류 열을 빠뜨리지 않았는지 확인하세요.`);
  }
  if (numericUnits.length > 0) {
    issues.push(`${at}: 단위 열 ${layout.unitColumn}에 숫자만 든 칸이 있습니다 (예: ${numericUnits.join(", ")}). 줄마다 단위가 적힌 열이 맞는지 확인하고, 그런 열이 없으면 unitColumn을 null로 하세요.`);
  }
  const mixedUnits = [...unitsByRow.entries()].filter(([, units]) => units.size > 1);
  if (mixedUnits.length > 0) {
    const examples = mixedUnits.slice(0, MAX_EXAMPLES).map(([key, units]) => `${key.split("\u0000").join(" > ")}: ${[...units].map((u) => u || "(빈 칸)").join(", ")}`);
    stops.push(`${at}: 같은 분류 줄 안에서 단위가 행마다 다릅니다 (${mixedUnits.length}줄, 예: ${examples.join("; ")}). 한 줄에 단위 하나만 기록할 수 있어 멈춥니다. 파일을 확인해 주세요.`);
  }

  const { ordered: periods, failed } = orderPeriods(periodLabels, layout.period.frequency);
  if (failed.length > 0) {
    issues.push(`${at}: 시점 ${failed.slice(0, MAX_EXAMPLES).map((p) => `"${p}"`).join(", ")}을(를) 주기 "${layout.period.frequency}"로 읽지 못했습니다. 시점 위치나 주기를 확인하세요.`);
  }
  const tableRows = [...rows.values()].map((row, i) => ({ ...row, id: `r${i + 1}` }));
  checkRatios(tableRows, layout.items, issues, at);
  checkEdges(sheet, layout, itemsByLabel, endRow, issues, at);

  return {
    id,
    file: fileName,
    sheet: sheet.name,
    sources: [{ file: fileName, sheet: sheet.name }],
    categoryNames: layout.categories.map((c) => c.name),
    // 구조 설명의 항목을 그대로 고치지 않도록 복사한다 (단위를 다른 표에서 채울 수 있다)
    items: layout.items.map((item) => ({ ...item, unitFrom: null })),
    periods: periods.length > 0 ? periods : [""],
    frequency: layout.period.frequency,
    rows: tableRows,
  };
}

function checkLayout(sheet: RawSheet, layout: DataLayout, issues: string[], at: string) {
  const rowCount = sheet.rows.length;
  const colCount = Math.max(0, ...sheet.rows.map((r) => r.length));
  const bad = (msg: string) => issues.push(`${at}: ${msg}`);
  if (layout.dataStartRow >= rowCount) bad(`dataStartRow ${layout.dataStartRow}이 시트 행 수(${rowCount})를 넘습니다.`);
  if (layout.dataEndRow !== null && (layout.dataEndRow < layout.dataStartRow || layout.dataEndRow >= rowCount)) {
    bad(`dataEndRow ${layout.dataEndRow}가 맞지 않습니다 (시작 ${layout.dataStartRow}, 행 수 ${rowCount}).`);
  }
  if (layout.valueStartCol > layout.valueEndCol || layout.valueEndCol >= colCount) {
    bad(`값 열 범위 ${layout.valueStartCol}~${layout.valueEndCol}가 맞지 않습니다 (열 수 ${colCount}).`);
  }
  const unitColumn = layout.unitColumn;
  if (unitColumn !== null) {
    if (unitColumn >= colCount) bad(`단위 열 ${unitColumn}이 열 수(${colCount})를 넘습니다.`);
    if (unitColumn >= layout.valueStartCol && unitColumn <= layout.valueEndCol) bad(`단위 열 ${unitColumn}이 값 열 범위 안에 있습니다.`);
    if (layout.categories.some((c) => c.column === unitColumn)) bad(`단위 열 ${unitColumn}이 분류 열과 같습니다.`);
  }
  for (const c of layout.categories) {
    if (c.column >= colCount) bad(`분류 열 ${c.column}이 열 수(${colCount})를 넘습니다.`);
    if (c.column >= layout.valueStartCol && c.column <= layout.valueEndCol) bad(`분류 열 ${c.column}이 값 열 범위 안에 있습니다.`);
  }
  for (const [name, axis] of [["시점", layout.period], ["항목", layout.item]] as const) {
    if (axis.where === "header" && (axis.row === null || axis.row >= layout.dataStartRow)) {
      bad(`${name}이 헤더에 있다면 row에 데이터 시작 전의 헤더 행 번호를 넣으세요.`);
    }
  }
  const { period } = layout;
  if (period.where === "column" && (period.column === null || period.column >= colCount)) {
    bad("시점이 열에 있다면 column에 그 열 번호를 넣으세요.");
  }
  if (layout.item.where === "none" && !layout.item.onlyItem) {
    bad("항목이 하나뿐인 표(item.where = none)는 onlyItem에 그 항목의 label을 넣으세요.");
  }
}

/**
 * 설계서 4.2: 모델이 답한 범위 바로 바깥에 데이터가 이어지면 빠뜨린 것으로 보고 다시 설명받는다.
 * 범위가 좁으면 값이 조용히 빠지고, 구조 미리보기에서도 빠진 것은 눈에 잘 띄지 않는다.
 * - 양옆 열: 헤더가 items의 항목 이름이거나, 범위 안 시점과 같은 모양의 시점이면(주기가 other면 시점 판별은 생략)
 * - 위아래 행: 분류 칸이 있고 값 열에 숫자 값이 있으면. 값 열에 숫자가 없는 주석 줄은 걸리지 않는다
 */
function checkEdges(
  sheet: RawSheet,
  layout: DataLayout,
  itemsByLabel: Map<string, Item>,
  endRow: number,
  issues: string[],
  at: string,
) {
  const found: string[] = [];
  const colCount = Math.max(0, ...sheet.rows.map((r) => r.length));
  const taken = new Set([
    ...layout.categories.map((c) => c.column),
    ...(layout.period.where === "column" && layout.period.column !== null ? [layout.period.column] : []),
    ...(layout.unitColumn !== null ? [layout.unitColumn] : []),
  ]);
  const headerCell = (row: number | null, c: number) => (row === null ? "" : (sheet.rows[row]?.[c] ?? "").trim());
  const shape = (text: string) => text.replace(/\d/g, "0");

  for (const [c, inside] of [
    [layout.valueStartCol - 1, layout.valueStartCol],
    [layout.valueEndCol + 1, layout.valueEndCol],
  ] as const) {
    if (c < 0 || c >= colCount || taken.has(c)) continue;
    if (layout.item.where === "header") {
      const label = headerCell(layout.item.row, c);
      if (label !== "" && itemsByLabel.has(label)) found.push(`${c}열 헤더 "${label}"(항목)`);
    }
    if (layout.period.where === "header") {
      const label = headerCell(layout.period.row, c);
      const { period: next } = splitPeriodMarker(label, layout.period.frequency);
      const { period: near } = splitPeriodMarker(headerCell(layout.period.row, inside), layout.period.frequency);
      // 연도처럼 읽히는 숫자는 다른 헤더에도 들어갈 수 있어(예: "가중치(2020=100)"), 범위 안 시점과 모양까지 같아야 본다
      if (next !== "" && isPeriodLabel(next, layout.period.frequency) && shape(next) === shape(near)) {
        found.push(`${c}열 헤더 "${label}"(시점)`);
      }
    }
  }

  const edgeRows = [
    ...(layout.dataStartRow > 0 && !layout.headerRows.includes(layout.dataStartRow - 1) ? [layout.dataStartRow - 1] : []),
    ...(endRow + 1 < sheet.rows.length ? [endRow + 1] : []),
  ];
  for (const r of edgeRows) {
    const cells = sheet.rows[r] ?? [];
    const hasCategory = layout.categories.length === 0 || layout.categories.some((c) => (cells[c.column] ?? "").trim() !== "");
    const hasPeriod = layout.period.where !== "column" || (cells[layout.period.column ?? -1] ?? "").trim() !== "";
    const hasNumber = cells.slice(layout.valueStartCol, layout.valueEndCol + 1).some((v) => {
      const parsed = parseValue(v, null);
      return parsed !== "prefixed" && parsed.value !== null;
    });
    if (hasCategory && hasPeriod && hasNumber) {
      const name = layout.categories.map((c) => (cells[c.column] ?? "").trim()).filter(Boolean).join(" > ");
      found.push(`${r}행${name ? ` "${name}"` : ""}`);
    }
  }

  if (found.length > 0) {
    issues.push(`${at}: 답한 범위 바로 바깥에 데이터가 이어집니다 (${found.join(", ")}). valueStartCol·valueEndCol·dataStartRow·dataEndRow가 데이터를 모두 담는지 확인하세요.`);
  }
}

function checkItems(items: Item[], names: Set<string>, issues: string[], at: string) {
  if (names.size !== items.length) {
    issues.push(`${at}: 항목 name이 겹칩니다. 항목마다 다른 이름을 쓰세요.`);
  }
  // 단위가 없는 항목은 여기서 다시 묻지 않는다. 표를 다 만든 뒤 fillMissingUnits가 처리한다
  for (const item of items) {
    if (item.aggregation === "ratio") {
      if (!item.numerator || !names.has(item.numerator) || !item.denominator || !names.has(item.denominator)) {
        issues.push(`${at}: 비율 항목 "${item.name}"의 분자·분모는 표에 있는 다른 항목의 name이어야 합니다. 분자·분모가 표에 없으면 aggregation을 other로 하세요.`);
      }
    }
  }
}

/**
 * 들여쓰기로 단계를 나누는 표인지 코드가 본다 (설계서 4.2).
 * 분류 열이 하나이고, 그 열 칸들의 앞 공백 길이가 두 가지 이상이면 들여쓰기 깊이를 단계로 읽는다
 */
function isIndented(sheet: RawSheet, layout: DataLayout, endRow: number): boolean {
  if (layout.categories.length !== 1) return false;
  const column = layout.categories[0].column;
  const depths = new Set<number>();
  for (let r = layout.dataStartRow; r <= endRow; r += 1) {
    const cell = sheet.rows[r]?.[column] ?? "";
    if (cell.trim() !== "") depths.add(indentDepth(cell));
    if (depths.size > 1) return true;
  }
  return false;
}

/** 분류 칸을 읽어 상위 → 하위 경로를 만든다. 경로를 만들 수 없으면 null */
function createCategoryState(layout: DataLayout, indented: boolean) {
  const last: string[] = layout.categories.map(() => "");
  const stack: { depth: number; name: string }[] = [];
  return {
    next(cells: string[]): string[] | null {
      // 설계서 4.2: 분류가 없는 표는 한 줄이다. 분류 열이 있는데 경로가 비는 행은 아래에서 null로 문제가 된다
      if (layout.categories.length === 0) return [];
      if (indented) {
        const cell = cells[0] ?? "";
        if (cell.trim() === "") return null;
        const depth = indentDepth(cell);
        while (stack.length > 0 && stack[stack.length - 1].depth >= depth) stack.pop();
        stack.push({ depth, name: cell.trim() });
        return stack.map((s) => s.name);
      }
      // 설계서 4.2: 빈 분류 칸은 코드가 정한다.
      // 아래 단계에 값이 있는데 비어 있으면 같은 상위 분류 안의 위 칸 값을 이어 받고(상위 이름을 한 번만 적은 표),
      // 아래 단계까지 모두 비어 있으면 그 단계가 없는 줄(소계 등)로 본다
      let deepest = -1;
      for (let k = 0; k < layout.categories.length; k += 1) {
        if ((cells[k] ?? "").trim() !== "") deepest = k;
      }
      if (deepest < 0) return null;
      const path: string[] = [];
      for (let k = 0; k <= deepest; k += 1) {
        const cell = (cells[k] ?? "").trim();
        if (cell === "") {
          // 이어 받을 값이 없으면(상위 분류가 바뀐 직후 등) 경로를 만들 수 없다
          if (last[k] === "") return null;
          path.push(last[k]);
          continue;
        }
        // 상위 분류가 실제로 바뀌었을 때만 그 아래 단계의 기억을 지운다.
        // 같은 상위 값이 반복되는 행(예: A | 빈칸 | C)은 직전 중간 값(A > B)을 이어 쓴다
        if (cell !== last[k]) {
          for (let j = k + 1; j < last.length; j += 1) last[j] = "";
        }
        last[k] = cell;
        path.push(cell);
      }
      return path;
    },
  };
}

function indentDepth(cell: string): number {
  let depth = 0;
  for (const ch of cell) {
    if (ch === " ") depth += 1;
    else if (ch === "　" || ch === "\t") depth += 2;
    else break;
  }
  return depth;
}

/** 시점·항목 이름. 헤더에서는 병합으로 오른쪽 칸이 비어 있으면 왼쪽 값을 이어 쓴다. 열은 시점만 쓴다 */
function axisLabel(
  sheet: RawSheet,
  axis: { where: "header" | "column" | "none"; row: number | null; column?: number | null },
  r: number,
  c: number,
  valueStartCol: number,
): string | null {
  if (axis.where === "none") return null;
  if (axis.where === "column") return axis.column == null ? null : (sheet.rows[r]?.[axis.column] ?? "");
  if (axis.row === null) return null;
  const header = sheet.rows[axis.row] ?? [];
  for (let k = c; k >= valueStartCol; k -= 1) {
    if ((header[k] ?? "").trim() !== "") return header[k];
  }
  return "";
}

// 칸 앞쪽의 숫자 (부호, 천 단위 쉼표, 소수, 지수 표기)
// 칸 안에 줄바꿈이 있어도 뒤 글자를 모두 잡도록 [\s\S]를 쓴다
const LEADING_NUMBER = /^([-+]?(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)([\s\S]*)$/;

/**
 * 값 칸 하나를 읽는다 (설계서 4.2). 숫자 옆 글자는 LLM에 묻지 않고 코드가 정한다.
 * - 숫자로 시작하면 그 숫자가 값이다. 뒤에 붙은 글자가 그 항목의 단위면 떼고, 그 밖의 글자(잠정치 p 등)는 표시로 남긴다
 * - 숫자가 없는 칸(-, X, … 등)은 결측이다. 원래 글자는 raw에 남는다
 * - 숫자 앞에 글자가 붙은 칸은 그 글자가 부호를 바꿀 수 있어(예: 감소 표시) 읽지 않는다
 */
function parseValue(raw: string, unit: string | null): { value: number | null; marker: string | null } | "prefixed" {
  const text = raw.trim();
  const match = text.match(LEADING_NUMBER);
  if (!match) return /\d/.test(text) ? "prefixed" : { value: null, marker: null };
  const value = Number(match[1].replace(/,/g, ""));
  const rest = match[2].trim();
  if (rest === "" || (unit !== null && bare(rest) === bare(unit))) return { value, marker: null };
  return { value, marker: rest };
}

/** 숫자만 든 칸인지 (단위 열에 단위가 아닌 값이 들어왔는지 볼 때 쓴다) */
function isPlainNumber(text: string): boolean {
  const match = text.trim().match(LEADING_NUMBER);
  return match !== null && match[2].trim() === "";
}

/** 단위 비교용: 바깥 괄호와 공백을 뺀다 ("(cubic meters)"와 "cubic meters"를 같게 본다) */
function bare(text: string): string {
  return text.trim().replace(/^[([{]\s*([\s\S]*?)\s*[)\]}]$/, "$1").trim();
}

/** 설계서 4.2·4.3: 분자·분모 비율이라고 한 항목은 분자 ÷ 분모가 표의 값과 표시 자릿수까지 맞아야 한다 */
function checkRatios(rows: TidyRow[], items: Item[], issues: string[], at: string) {
  for (const item of items) {
    if (item.aggregation !== "ratio" || !item.numerator || !item.denominator) continue;
    const multiplier = item.multiplier ?? 1;
    let checked = 0;
    let mismatched = 0;
    const examples: string[] = [];
    for (const row of rows) {
      for (const [period, v] of Object.entries(row.values[item.name] ?? {})) {
        const n = row.values[item.numerator]?.[period]?.value;
        const d = row.values[item.denominator]?.[period]?.value;
        if (v.value === null || n == null || d == null || d === 0) continue;
        checked += 1;
        const computed = (n / d) * multiplier;
        // 표의 값은 반올림돼 있으므로 표시 자릿수의 반 칸까지는 맞는 것으로 본다
        const tolerance = 0.5 * 10 ** -decimals(v.raw) + 1e-9;
        if (Math.abs(computed - v.value) > tolerance) {
          mismatched += 1;
          if (examples.length < MAX_EXAMPLES) {
            examples.push(`${row.path.join(" > ")} ${period}: 표 ${v.value}, 계산 ${round(computed, 4)}`);
          }
        }
      }
    }
    if (mismatched > 0) {
      issues.push(
        `${at}: 비율 항목 "${item.name}"이 ${item.numerator} ÷ ${item.denominator} × ${multiplier}와 맞지 않습니다 (${checked}개 중 ${mismatched}개, 예: ${examples.join("; ")}). 분자·분모·곱하는 수가 맞는지, 이 항목이 정말 이 두 항목의 비율인지 확인하세요.`,
      );
    }
  }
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
