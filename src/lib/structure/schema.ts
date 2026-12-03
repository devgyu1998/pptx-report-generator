import { z } from "zod";

// 구조 설명은 LLM이 정해진 JSON으로 답한다 (설계서 4.2, 9장).
// 제공사마다 JSON 형식 출력이 받는 스키마 모양이 달라서, 선택 칸은 생략(optional) 대신 null을 쓴다.
// 행·열 번호는 모두 0부터 센다 (읽기 결과 rows[r][c]와 같다).

/** 시점이 어디에 있는지: 헤더 행, 열, 없음 */
const periodAxisSchema = z.object({
  where: z.enum(["header", "column", "none"]),
  /** where가 header일 때 그 헤더 행 번호 */
  row: z.number().int().min(0).nullable(),
  /** where가 column일 때 그 열 번호 */
  column: z.number().int().min(0).nullable(),
  frequency: z.enum(["year", "half", "quarter", "month", "other"]),
});

/**
 * 항목이 어디에 있는지 (설계서 4.2): 헤더 행, 또는 항목이 하나뿐이라 적힌 곳이 없음.
 * 항목을 열에서 읽지 않는다. 열에 줄마다 나열된 이름(지역, 국가, 품목 등)은 분류다
 */
const itemAxisSchema = z.object({
  where: z.enum(["header", "none"]),
  /** where가 header일 때 그 헤더 행 번호 */
  row: z.number().int().min(0).nullable(),
  /** where가 none일 때(항목이 하나뿐인 표) 그 항목의 label */
  onlyItem: z.string().nullable(),
});

/** 분류 열 하나. 상위에서 하위 순서로 적는다 */
const categoryColumnSchema = z.object({
  column: z.number().int().min(0),
  /** 분류 이름 (예: "행정구역") */
  name: z.string(),
  // 빈 칸과 들여쓰기를 어떻게 읽을지는 묻지 않는다. 코드가 파일 전체를 보고 정한다 (설계서 4.2)
});

/**
 * 항목 하나의 뜻 (설계서 4.3).
 * additive = 더할 수 있는 값, ratio = 분자·분모가 표에 있는 비율, other = 그 밖의 비율·평균·지수
 */
export const itemSchema = z.object({
  /** 헤더에 적힌 글자 그대로. 항목이 하나뿐인 표는 onlyItem과 같은 글자 */
  label: z.string(),
  /** 보고서에 쓸 짧은 이름 (단위·산식 표기는 뺀다) */
  name: z.string(),
  /** 단위. 값 칸 숫자 뒤에 붙어 있으면 그 글자. 표에서 찾지 못하면 null (설계서 4.2: 멈추고 입력을 요청한다) */
  unit: z.string().nullable(),
  aggregation: z.enum(["additive", "ratio", "other"]),
  /** ratio일 때 분자·분모 항목의 name과 곱하는 수(예: 백분율은 100) */
  numerator: z.string().nullable(),
  denominator: z.string().nullable(),
  multiplier: z.number().nullable(),
});

const dataLayoutSchema = z.object({
  headerRows: z.array(z.number().int().min(0)),
  dataStartRow: z.number().int().min(0),
  /** 데이터 마지막 행. null이면 시트 끝까지 (끝의 주석 줄이 있으면 그 앞까지로 적는다) */
  dataEndRow: z.number().int().min(0).nullable(),
  categories: z.array(categoryColumnSchema),
  period: periodAxisSchema,
  item: itemAxisSchema,
  /** 값이 들어 있는 열 범위. 값이 한 열뿐이면 시작과 끝이 같다 */
  valueStartCol: z.number().int().min(0),
  valueEndCol: z.number().int().min(0),
  /** 줄마다 단위가 적힌 열(예: 헤더가 "단위"인 열). 없으면 null. 그 열의 글자는 코드가 줄마다 읽는다 (설계서 4.2) */
  unitColumn: z.number().int().min(0).nullable(),
  items: z.array(itemSchema).min(1),
  // 결측 기호와 표시 기호는 묻지 않는다. 코드가 값 칸을 읽으며 정한다 (설계서 4.2)
});

export const sheetStructureSchema = z.object({
  file: z.string(),
  sheet: z.string(),
  /** 설계서 4.2: 주석·메타·빈 시트는 데이터로 쓰지 않는다 */
  kind: z.enum(["data", "meta", "empty"]),
  /** kind가 data일 때만 채운다 */
  layout: dataLayoutSchema.nullable(),
});

/** 구조 설명: 모든 파일의 모든 시트를 읽는 법 */
export const structureSchema = z.object({
  sheets: z.array(sheetStructureSchema).min(1),
});

export type Item = z.infer<typeof itemSchema>;
export type DataLayout = z.infer<typeof dataLayoutSchema>;
export type SheetStructure = z.infer<typeof sheetStructureSchema>;
export type Structure = z.infer<typeof structureSchema>;

/** 값의 원본 위치 (설계서 4.2: 값마다 원본 위치를 기록한다) */
export interface SourceCell {
  file: string;
  sheet: string;
  row: number;
  col: number;
}

/** 정리된 표의 값 하나. 결측이면 value가 null이다 */
export interface TidyValue {
  value: number | null;
  /** 원본 칸의 글자 (표시 자릿수를 알 때 쓴다) */
  raw: string;
  /** 숫자 뒤에 붙어 있던 표시(단위는 제외)와 시점 이름에 붙어 있던 표시 (예: 잠정치 "p)") */
  marker: string | null;
  source: SourceCell;
}

/** 정리된 표의 한 줄: 분류 조합 하나의 모든 항목·시점 값 */
export interface TidyRow {
  /** 표 안에서의 번호 (예: "r5"). 데이터 선택에서 줄을 가리킬 때 쓴다 */
  id: string;
  /** 상위 → 하위 분류 경로 */
  path: string[];
  /**
   * 단위 열에서 읽은 이 줄의 단위. 단위 열이 없거나 칸이 비었으면 null이다 (항목 단위를 복사하지 않는다).
   * 값의 단위는 row.unit ?? item.unit 이다
   */
  unit: string | null;
  /** values[항목 name][시점] */
  values: Record<string, Record<string, TidyValue>>;
}

/** 정리된 표의 항목. 단위를 어디서 가져왔는지 함께 둔다 */
export interface TableItem extends Item {
  /** 이 표에 단위가 없어 같은 이름의 다른 표 항목에서 가져왔으면 그 표 번호(예: "t1"). 이 표에서 찾았으면 null */
  unitFrom: string | null;
}

/** 정리된 표. 파일 모양이 달라도 데이터 선택(③)부터는 항상 이 모양을 받는다 (설계서 3장) */
export interface TidyTable {
  /** 표 번호 (예: "t1") */
  id: string;
  /** 첫 번째로 읽은 시트 */
  file: string;
  sheet: string;
  /** 이 표를 만든 시트들. 구조가 같은 시트를 합쳤으면 여러 개다 (설계서 4.2) */
  sources: { file: string; sheet: string }[];
  categoryNames: string[];
  items: TableItem[];
  /** 시점 순서대로. 시점이 없는 표는 [""] */
  periods: string[];
  frequency: DataLayout["period"]["frequency"];
  rows: TidyRow[];
}
