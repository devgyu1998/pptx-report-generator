import { z } from "zod";

/** 받는 파일 형식 (설계서 4.1: KOSIS에서 내려받을 수 있는 네 가지) */
export const fileFormatSchema = z.enum(["xlsx", "xls", "csv", "txt"]);
export type FileFormat = z.infer<typeof fileFormatSchema>;

/** 병합 범위. 행·열 번호는 0부터 센다 (엑셀 A1 = 0행 0열) */
export interface MergeRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

/**
 * 셀 그대로 읽은 시트 하나. 모든 칸은 문자열이고 빈 칸은 ""다.
 * 숫자로 바꾸거나 빈 칸을 채우는 일은 구조 파악·정리(②)에서 한다 (설계서 4.2).
 * rows[r][c]의 r, c는 원본 위치와 같다. 값마다 원본 위치를 기록할 때 이 번호를 쓴다.
 */
export interface RawSheet {
  name: string;
  rows: string[][];
  merges: MergeRange[];
}

/** 셀 그대로 읽은 파일 하나. CSV·TXT는 시트가 하나다 */
export interface RawFile {
  name: string;
  format: FileFormat;
  /** 글자로 된 파일(CSV·TXT)에서 판별한 인코딩 */
  encoding?: TextEncoding;
  sheets: RawSheet[];
}

/** CSV·TXT에서 판별하는 인코딩 */
export type TextEncoding = "utf-8" | "utf-16le" | "euc-kr";

/** 입력이 제한을 넘거나 읽을 수 없을 때 내는 오류. 메시지는 화면에 그대로 보여 준다 (설계서 10장) */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}
