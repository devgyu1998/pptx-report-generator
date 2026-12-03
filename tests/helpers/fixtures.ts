import { readFileSync } from "node:fs";
import path from "node:path";

import { computeFacts } from "@/lib/facts/compute-facts";
import { draftResponseSchema, fromDraftResponse } from "@/lib/plan/draft-schema";
import { type FileInput, readFiles } from "@/lib/read/read-files";
import { selectionSchema } from "@/lib/selection/schema";
import { buildTables } from "@/lib/structure/build-tables";
import { type Structure, structureSchema, type TidyTable } from "@/lib/structure/schema";

// 테스트는 프로젝트 폴더에서 실행한다 (렌더러도 process.cwd()의 assets/를 쓴다)
export const FIXTURES_DIR = path.join(process.cwd(), "tests", "fixtures");

/** fixture 파일을 읽기 단계 입력 모양으로 연다 */
export function fixtureFile(relative: string, name = path.basename(relative)): FileInput {
  return { name, data: new Uint8Array(readFileSync(path.join(FIXTURES_DIR, relative))) };
}

export function fixtureJson<T = unknown>(relative: string): T {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, relative), "utf8")) as T;
}

/** 글자를 UTF-8 파일 입력으로 만든다 */
export function textFile(name: string, text: string): FileInput {
  return { name, data: new TextEncoder().encode(text) };
}

/** 구조 설명대로 정리된 표를 만든다. 문제가 있으면 테스트가 바로 실패하도록 오류를 낸다 */
export function tablesFrom(files: FileInput[], structure: Structure): TidyTable[] {
  const built = buildTables(readFiles(files), structureSchema.parse(structure));
  if (built.issues.length > 0 || built.stops.length > 0) {
    throw new Error(`정리된 표를 만들지 못함: ${[...built.issues, ...built.stops].join(" / ")}`);
  }
  return built.tables;
}

/** 예시 1(1인 가구) 원본 CSV 전체와 저장된 구조 설명으로 만든 정리된 표 */
export function householdTables(): TidyTable[] {
  return tablesFrom([fixtureFile("data/households.csv")], fixtureJson<Structure>("llm/households-structure.json"));
}

/** 예시 1 원본에서 10줄만 자른 가벼운 CSV로 만든 정리된 표 */
export function miniHouseholdTables(): TidyTable[] {
  return tablesFrom([fixtureFile("data/households-mini.csv")], fixtureJson<Structure>("llm/households-mini-structure.json"));
}

/** mini 데이터의 주제 (손으로 쓴 선택·구성안과 짝) */
export const MINI_TOPIC =
  "2022~2024년 한국의 1인 가구 비중은 어떻게 변했고, 2024년 서울·부산·대구 중 어디가 가장 높았나요? 표지 포함 6장의 한국어 PPT로 답해 주세요. 전국 연도별 추이와 세 시도 비교를 각각 차트로 보여 주고, 지역 생활서비스 기획자가 참고할 시사점 한 가지를 적어 주세요.";
export const MINI_SOURCES = { "households-mini.csv": "국가데이터처, 1인가구비율(시도/시/군/구), https://kosis.kr" };

/** mini 데이터로 구성안 검증까지 필요한 것: 정리된 표, 선택, fact, 손으로 쓴 정상 초안 */
export function miniContext() {
  const tables = miniHouseholdTables();
  const selection = selectionSchema.parse(fixtureJson("llm/households-mini-selection.json"));
  const facts = computeFacts(selection, tables);
  const response = draftResponseSchema.parse(fixtureJson("llm/households-mini-draft.json"));
  const { draft, issues } = fromDraftResponse(response);
  if (!draft) throw new Error(`초안 fixture가 형식에 맞지 않음: ${issues.join(" / ")}`);
  return { tables, selection, facts, response, draft, sources: { ...MINI_SOURCES }, topic: MINI_TOPIC, generatedAt: "2026-12-03" };
}

/** 경로로 줄 id를 찾는다 (예: ["서울특별시", "소계", "소계"]) */
export function rowId(table: TidyTable, ...path: string[]): string {
  const row = table.rows.find((r) => r.path.join(">") === path.join(">"));
  if (!row) throw new Error(`줄을 찾지 못함: ${path.join(" > ")}`);
  return row.id;
}
