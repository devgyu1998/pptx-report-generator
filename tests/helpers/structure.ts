import type { RawFile } from "@/lib/read/types";
import type { DataLayout, Item, SheetStructure, Structure } from "@/lib/structure/schema";

/** 시트 하나짜리 원본 파일. rows는 셀 글자 그대로다 */
export function rawFile(name: string, rows: string[][], sheet = name): RawFile {
  return { name, format: "csv", sheets: [{ name: sheet, rows, merges: [] }] };
}

/** 더할 수 있는 항목 */
export function additive(label: string, unit: string | null, name = label): Item {
  return { label, name, unit, aggregation: "additive", numerator: null, denominator: null, multiplier: null };
}

/** 분자·분모 비율 항목 */
export function ratio(label: string, unit: string, numerator: string, denominator: string, multiplier = 100, name = label): Item {
  return { label, name, unit, aggregation: "ratio", numerator, denominator, multiplier };
}

/** 시점이 헤더 행(0행)에, 분류가 0열에 있고 항목이 하나뿐인 표의 기본 layout */
export function layout(overrides: Partial<DataLayout> = {}): DataLayout {
  return {
    headerRows: [0],
    dataStartRow: 1,
    dataEndRow: null,
    categories: [{ column: 0, name: "지역" }],
    period: { where: "header", row: 0, column: null, frequency: "year" },
    item: { where: "none", row: null, onlyItem: "인구" },
    valueStartCol: 1,
    valueEndCol: 2,
    unitColumn: null,
    items: [additive("인구", "명")],
    ...overrides,
  };
}

export function dataSheet(file: string, data: DataLayout, sheet = file): SheetStructure {
  return { file, sheet, kind: "data", layout: data };
}

export function structure(...sheets: SheetStructure[]): Structure {
  return { sheets };
}
