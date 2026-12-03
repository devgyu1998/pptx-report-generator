import { z } from "zod";

import type { PipelineStage } from "@/lib/pipeline";
import type { TotalCheck } from "@/lib/selection/check-selection";
import type { Checklist, Selection } from "@/lib/selection/schema";
import type { TidyTable } from "@/lib/structure/schema";

// 생성 요청과 SSE 이벤트 형식 (설계서 8장). 서버(route.ts)와 화면이 함께 쓴다

/** multipart의 meta 칸. 파일은 files 칸에 같은 순서로 온다 */
export const generateMetaSchema = z.object({
  topic: z.string(),
  audience: z.string(),
  modelId: z.string(),
  /** files와 같은 순서의 출처 글 (설계서 4.1: 파일마다 필수) */
  sources: z.array(z.string()),
});
export type GenerateMeta = z.infer<typeof generateMetaSchema>;

/** 구조 미리보기에 보여 줄 정리된 표 요약. 값은 앞 몇 줄만 보낸다 */
export interface TablePreview {
  id: string;
  /** 이 표를 만든 파일·시트. 여러 파일의 시트를 합친 표면 파일마다 들어 있다 */
  sources: { file: string; sheet: string }[];
  categoryNames: string[];
  rowCount: number;
  periods: string[];
  items: { name: string; unit: string | null }[];
  sample: { path: string; period: string; item: string; value: string }[];
}

/** 고른 데이터 묶음 하나의 요약 */
export interface BundlePreview {
  id: string;
  purpose: string;
  reason: string;
  items: string[];
  periods: string[];
  rowCount: number;
  coverage: "all" | "subset" | null;
  /** 비교 기준이 되는 합계 줄의 경로 */
  totalRow: string | null;
  totalCheck: TotalCheck["status"] | null;
  totalCheckNote: string | null;
}

/**
 * 오류 종류. 화면은 종류에 따라 버튼을 다르게 보여 준다.
 * model·timeout·other는 원문에 서버 경로나 제공사 응답이 들어갈 수 있어 정해진 문구만 보낸다
 */
export type ErrorKind = "input" | "structure" | "selection" | "plan" | "model" | "timeout" | "other";

export type GenerateEvent =
  | { type: "progress"; stage: PipelineStage; status: "start" | "done" }
  | { type: "attempt"; stage: PipelineStage; attempt: number; issueCount: number }
  | { type: "structure"; tables: TablePreview[] }
  // 체크리스트는 화면이 ✓를 붙일 조건 문구다. 기간·항목·개수는 선택 검사를 통과해야 이 이벤트가 오므로 이때 ✓다
  | { type: "selection"; bundles: BundlePreview[]; checklist: Checklist }
  | { type: "error"; kind: ErrorKind; stage: PipelineStage | null; message: string; issues: string[] }
  | {
      type: "done";
      downloadUrl: string;
      expiresAt: string;
      slideCount: number;
      chartCount: number;
      warnings: string[];
    };

const SAMPLE_ROWS = 4;

/** 정리된 표를 구조 미리보기 요약으로 바꾼다 */
export function toTablePreviews(tables: TidyTable[]): TablePreview[] {
  return tables.map((table) => {
    const sample: TablePreview["sample"] = [];
    outer: for (const row of table.rows) {
      for (const item of table.items) {
        for (const period of table.periods) {
          const cell = row.values[item.name]?.[period];
          if (!cell) continue;
          sample.push({ path: row.path.join(" > "), period, item: item.name, value: cell.raw });
          if (sample.length >= SAMPLE_ROWS) break outer;
        }
      }
    }
    return {
      id: table.id,
      sources: table.sources,
      categoryNames: table.categoryNames,
      rowCount: table.rows.length,
      periods: table.periods,
      items: table.items.map((item) => ({ name: item.name, unit: item.unit })),
      sample,
    };
  });
}

/** 데이터 선택 결과를 고른 데이터 요약으로 바꾼다 */
export function toBundlePreviews(selection: Selection, totalChecks: TotalCheck[], tables: TidyTable[]): BundlePreview[] {
  return selection.bundles.map((bundle) => {
    const table = tables.find((t) => t.id === bundle.table);
    const totalRow = bundle.totalRow ? table?.rows.find((r) => r.id === bundle.totalRow) : undefined;
    const check = totalChecks.find((c) => c.bundle === bundle.id);
    return {
      id: bundle.id,
      purpose: bundle.purpose,
      reason: table ? hideRowIds(bundle.reason, table) : bundle.reason,
      items: bundle.items,
      periods: bundle.periods,
      rowCount: bundle.rows.length,
      coverage: bundle.coverage,
      totalRow: totalRow ? totalRow.path.join(" > ") : null,
      totalCheck: check?.status ?? null,
      totalCheckNote: check?.note ?? null,
    };
  });
}

/**
 * 고른 이유에 적힌 줄 id(예: "전국(r1)", "소계(t1.r28)")를 괄호째 지운다. 줄 id는 화면을 보는 사람에게 뜻이 없다.
 * 그 표에 실제로 있는 id가 괄호 안에 혼자 있을 때만 지워서 다른 괄호 글은 건드리지 않는다
 */
function hideRowIds(reason: string, table: TidyTable): string {
  const rowIds = new Set(table.rows.map((r) => r.id));
  const prefix = `${table.id}.`;
  return reason.replace(/\s*\(\s*([\w.-]+)\s*\)/g, (whole, inner: string) => {
    const id = inner.startsWith(prefix) ? inner.slice(prefix.length) : inner;
    return rowIds.has(id) ? "" : whole;
  });
}

/** SSE 한 건. 이벤트 이름과 data를 나눠 보내 화면이 이름으로 가를 수 있게 한다 */
export function encodeEvent(event: GenerateEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}
