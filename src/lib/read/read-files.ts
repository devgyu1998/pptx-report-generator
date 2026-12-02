import Papa from "papaparse";
import * as XLSX from "xlsx";
// .mjs 경로는 import 전용이라 tsx(require로 읽음)에서 열리지 않는다. 두 방식 모두 내보내는 경로를 쓴다
import * as cptable from "xlsx/dist/cpexcel.full";

import { detectFormat, MAX_SHEETS_PER_FILE, MAX_TOTAL_ROWS } from "./limits";
import { InputError, type MergeRange, type RawFile, type RawSheet, type TextEncoding } from "./types";

// 옛 XLS(BIFF5 이하)는 한국어를 코드페이지로 저장한다. ESM 환경에서는 코드페이지 표를 직접 넣어야 한다
// (xlsx 타입 정의의 codepage 설명)
XLSX.set_cptable(cptable);

/** 읽을 파일 하나: 이름과 내용 */
export interface FileInput {
  name: string;
  data: Uint8Array;
}

/**
 * 파일들을 셀 그대로 읽는다 (설계서 3장 ①). 파일 크기·개수·형식은 validateInput에서 먼저 본다.
 * 읽은 뒤 시트 수와 전체 행 수 제한을 확인하고, 넘으면 InputError를 낸다 (설계서 4.1).
 */
export function readFiles(files: FileInput[]): RawFile[] {
  const result = files.map(readFile);
  const totalRows = result.reduce(
    (sum, f) => sum + f.sheets.reduce((s, sheet) => s + sheet.rows.length, 0),
    0,
  );
  if (totalRows > MAX_TOTAL_ROWS) {
    throw new InputError(
      `전체 행 수는 ${MAX_TOTAL_ROWS.toLocaleString("ko-KR")}행까지입니다. (지금 ${totalRows.toLocaleString("ko-KR")}행) 조회 범위를 줄여 다시 받아 주세요.`,
    );
  }
  return result;
}

/** 파일 하나를 형식에 맞게 읽는다 */
export function readFile(file: FileInput): RawFile {
  const format = detectFormat(file.name);
  if (!format) {
    throw new InputError(`${file.name}: 지원하지 않는 형식입니다. XLSX, XLS, CSV, TXT만 받습니다.`);
  }
  if (format === "xlsx" || format === "xls") {
    const sheets = readWorkbook(file);
    if (sheets.length > MAX_SHEETS_PER_FILE) {
      throw new InputError(`${file.name}: 시트는 파일당 ${MAX_SHEETS_PER_FILE}개까지입니다. (지금 ${sheets.length}개)`);
    }
    return { name: file.name, format, sheets };
  }
  const { text, encoding } = decodeText(file.data);
  return { name: file.name, format, encoding, sheets: [readDelimited(file.name, text)] };
}

function readWorkbook(file: FileInput): RawSheet[] {
  // SheetJS는 형식을 내용으로 추측해서, 깨진 XLSX도 글자 표로 읽어 버린다. XLSX는 ZIP이어야 한다.
  // XLS는 확인하지 않는다. 웹에서 받은 XLS는 HTML 표인 경우가 있고 SheetJS가 그대로 읽는다
  const isZip = file.data[0] === 0x50 && file.data[1] === 0x4b;
  if (detectFormat(file.name) === "xlsx" && !isZip) {
    throw new InputError(`${file.name}: XLSX 파일이 아니거나 손상된 파일입니다.`);
  }
  let workbook: XLSX.WorkBook;
  try {
    // 수식·서식 문자열은 쓰지 않는다. 숫자는 원래 값(v)을 쓰므로 서식 적용 텍스트도 만들지 않는다
    workbook = XLSX.read(file.data, { type: "array", cellFormula: false, cellHTML: false, cellText: false });
  } catch {
    throw new InputError(`${file.name}: 파일을 열 수 없습니다. 손상되었거나 암호가 걸린 파일인지 확인해 주세요.`);
  }
  return workbook.SheetNames.map((name) => readWorksheet(name, workbook.Sheets[name]));
}

function readWorksheet(name: string, sheet: XLSX.WorkSheet): RawSheet {
  const ref = sheet["!ref"];
  if (!ref) {
    return { name, rows: [], merges: [] };
  }
  // A1부터 채워서 rows의 번호가 원본 위치와 같게 한다
  const range = XLSX.utils.decode_range(ref);
  const rows: string[][] = [];
  for (let r = 0; r <= range.e.r; r += 1) {
    const row: string[] = [];
    for (let c = 0; c <= range.e.c; c += 1) {
      row.push(cellText(sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined));
    }
    rows.push(row);
  }
  const merges: MergeRange[] = (sheet["!merges"] ?? []).map((m) => ({
    startRow: m.s.r,
    startCol: m.s.c,
    endRow: m.e.r,
    endCol: m.e.c,
  }));
  return { name, rows: trimTrailingEmptyRows(rows), merges };
}

function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) {
    return "";
  }
  switch (cell.t) {
    case "n":
    case "b":
      // 서식(천 단위 쉼표 등) 없이 원래 값을 쓴다. CSV로 받은 같은 표와 같은 숫자가 되게 한다
      return String(cell.v);
    case "d":
      return cell.v instanceof Date ? cell.v.toISOString() : String(cell.v);
    case "e":
      return cell.w ?? "";
    default:
      return cleanText(String(cell.v));
  }
}

/**
 * 글자로 된 파일의 인코딩을 판별한다.
 * BOM이 있으면 따르고, 없으면 UTF-8로 읽어 보고 맞지 않으면 EUC-KR(CP949 포함)로 읽는다.
 * 국내 통계 사이트의 CSV·TXT는 UTF-8이 아니면 대부분 CP949라서 이 순서로 본다.
 */
export function decodeText(data: Uint8Array): { text: string; encoding: TextEncoding } {
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(data.subarray(3)), encoding: "utf-8" };
  }
  if (data[0] === 0xff && data[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(data.subarray(2)), encoding: "utf-16le" };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(data), encoding: "utf-8" };
  } catch {
    // WHATWG의 euc-kr 디코더는 CP949(확장 완성형)까지 읽는다
    return { text: new TextDecoder("euc-kr").decode(data), encoding: "euc-kr" };
  }
}

function readDelimited(name: string, text: string): RawSheet {
  // 구분자는 정하지 않고 판별한다. CSV라도 탭이나 세미콜론으로 나뉜 파일이 있다
  const parsed = Papa.parse<string[]>(text, {
    delimiter: "",
    delimitersToGuess: [",", "\t", ";", "|"],
    skipEmptyLines: false,
  });
  const quoteError = parsed.errors.find((e) => e.type === "Quotes");
  if (quoteError) {
    throw new InputError(`${name}: ${quoteError.row ?? 0}번째 줄의 따옴표가 닫히지 않아 읽을 수 없습니다.`);
  }
  const rows = parsed.data.map((row) => row.map(cleanText));
  return { name, rows: trimTrailingEmptyRows(rows), merges: [] };
}

/**
 * 셀 글자에 남은 HTML 줄바꿈 태그를 뺀다. 웹 표를 CSV로 내보낼 때 헤더에 `<br>`이 글자로 남는 경우가 있고,
 * 같은 표를 XLSX로 받으면 태그 없이 붙어 있다.
 * 앞뒤 공백은 지우지 않는다. 들여쓰기로 분류 단계를 나타내는 표가 있다 (설계서 4.2).
 */
function cleanText(value: string): string {
  return value.replace(/<br\s*\/?>/gi, "");
}

function trimTrailingEmptyRows(rows: string[][]): string[][] {
  let end = rows.length;
  while (end > 0 && rows[end - 1].every((cell) => cell === "")) {
    end -= 1;
  }
  return rows.slice(0, end);
}
