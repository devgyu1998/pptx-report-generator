import { z } from "zod";

import { fileFormatSchema, type FileFormat } from "./types";

// 설계서 4.1: 보고서는 집계된 통계로 만들기 때문에 이 범위면 충분하다
export const MAX_FILE_SIZE = 10 * 1024 * 1024;
export const MAX_FILES = 5;
export const MAX_TOTAL_SIZE = 20 * 1024 * 1024;
export const MAX_SHEETS_PER_FILE = 10;
export const MAX_TOTAL_ROWS = 100_000;
export const MAX_TOPIC_LENGTH = 1000;
// 대상 독자는 프롬프트에, 출처는 PPT 하단 출처 칸에 그대로 들어가므로 짧게 받는다
export const MAX_AUDIENCE_LENGTH = 50;
export const MAX_SOURCE_LENGTH = 50;

/** 생성 요청에 함께 오는 파일 정보 (내용은 따로 읽는다) */
export const inputFileSchema = z.object({
  name: z.string(),
  size: z.number().int().nonnegative(),
  /** 설계서 4.1: 출처는 파일마다 필수 */
  source: z.string(),
});
export type InputFile = z.infer<typeof inputFileSchema>;

/** 파일 이름의 확장자로 형식을 정한다. 받지 않는 형식이면 null */
export function detectFormat(fileName: string): FileFormat | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const parsed = fileFormatSchema.safeParse(ext);
  return parsed.success ? parsed.data : null;
}

/**
 * 파일을 읽기 전에 확인할 수 있는 제한을 본다: 주제·대상 독자 길이, 파일 개수·크기·형식, 빈 파일, 출처, 같은 이름.
 * 시트 수와 행 수는 읽은 뒤에 본다 (read-files.ts). 문제가 없으면 빈 배열을 돌려준다.
 */
export function validateInput(input: { topic: string; audience: string; files: InputFile[] }): string[] {
  const errors: string[] = [];
  const topic = input.topic.trim();
  if (!topic) {
    errors.push("주제를 입력해 주세요.");
  } else if (topic.length > MAX_TOPIC_LENGTH) {
    errors.push(`주제는 ${MAX_TOPIC_LENGTH}자까지 입력할 수 있습니다. (지금 ${topic.length}자)`);
  }
  const audience = input.audience.trim();
  if (audience.length > MAX_AUDIENCE_LENGTH) {
    errors.push(`대상 독자는 ${MAX_AUDIENCE_LENGTH}자까지 입력할 수 있습니다. (지금 ${audience.length}자)`);
  }

  const { files } = input;
  if (files.length === 0) {
    errors.push("데이터 파일을 1개 이상 올려 주세요.");
  } else if (files.length > MAX_FILES) {
    errors.push(`데이터 파일은 ${MAX_FILES}개까지 올릴 수 있습니다. (지금 ${files.length}개)`);
  }

  // 출처를 파일 이름으로 찾기 때문에 이름이 같으면 어느 파일의 출처인지 가릴 수 없다
  const seen = new Set<string>();
  let totalSize = 0;
  for (const file of files) {
    if (seen.has(file.name)) {
      errors.push(`${file.name}: 같은 이름의 파일이 이미 있습니다. 파일 이름을 바꿔 다시 올려 주세요.`);
    }
    seen.add(file.name);
    totalSize += file.size;
    if (!detectFormat(file.name)) {
      errors.push(`${file.name}: 지원하지 않는 형식입니다. XLSX, XLS, CSV, TXT만 받습니다.`);
    }
    if (file.size === 0) {
      errors.push(`${file.name}: 빈 파일입니다.`);
    } else if (file.size > MAX_FILE_SIZE) {
      errors.push(`${file.name}: 파일 하나는 ${formatMb(MAX_FILE_SIZE)}까지 올릴 수 있습니다.`);
    }
    const source = file.source.trim();
    if (!source) {
      errors.push(`${file.name}: 출처를 입력해 주세요.`);
    } else if (source.length > MAX_SOURCE_LENGTH) {
      errors.push(`${file.name}: 출처는 ${MAX_SOURCE_LENGTH}자까지 입력할 수 있습니다. (지금 ${source.length}자)`);
    }
  }
  if (totalSize > MAX_TOTAL_SIZE) {
    errors.push(`파일 크기 합계는 ${formatMb(MAX_TOTAL_SIZE)}까지입니다. (지금 ${formatMb(totalSize)})`);
  }
  return errors;
}

function formatMb(bytes: number): string {
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10}MB`;
}
