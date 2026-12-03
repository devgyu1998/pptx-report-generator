import { FileSpreadsheet } from "lucide-react";

import type { TablePreview } from "@/app/api/generate/events";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { formatPeriods } from "./format";

// 배지 글이 길어도 줄을 바꿔 카드 밖으로 나가지 않게 한다
const WRAP = "h-auto max-w-full whitespace-normal text-left";

/**
 * 구조 미리보기 (설계서 2장). 파일을 어떻게 읽었는지 보여 준다.
 * 분류·시점·항목 이름은 데이터에 있는 그대로 쓰고, 없는 것은 숨긴다 (화면 계획 8장)
 */
export function StructurePreview({ tables }: { tables: TablePreview[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>구조 미리보기</CardTitle>
        <CardDescription>파일을 어떻게 읽었는지 확인하세요. 틀렸으면 중단하고 입력을 고쳐 다시 만들 수 있습니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        {tables.map((table) => (
          <TableSummary key={table.id} table={table} />
        ))}
        <p className="text-xs text-muted-foreground">표마다 앞 4개 값만 보여 줍니다.</p>
      </CardContent>
    </Card>
  );
}

// 여러 파일의 시트를 합친 표는 파일마다 한 줄로 보여 준다. 파일 순서는 읽은 순서 그대로다
function groupByFile(sources: TablePreview["sources"]): { file: string; sheets: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const { file, sheet } of sources) groups.set(file, [...(groups.get(file) ?? []), sheet]);
  return [...groups].map(([file, sheets]) => ({ file, sheets }));
}

function TableSummary({ table }: { table: TablePreview }) {
  const periods = formatPeriods(table.periods);
  const units = [...new Set(table.items.map((i) => i.unit).filter((u): u is string => u !== null))];
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        {groupByFile(table.sources).map(({ file, sheets }) => (
          <div key={file} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <FileSpreadsheet className="size-4 shrink-0 text-primary" />
            <b className="break-all">{file}</b>
            <span className="text-muted-foreground">· 시트 {sheets.join(", ")}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {table.categoryNames.length > 0 && (
          <Badge className={`bg-accent text-accent-foreground ${WRAP}`}>
            분류 · {table.categoryNames.join(" › ")} {table.rowCount.toLocaleString("ko-KR")}개
          </Badge>
        )}
        {periods && <Badge className={`bg-accent text-accent-foreground ${WRAP}`}>시점 · {periods}</Badge>}
        {table.items.map((item) => (
          <Badge key={item.name} className={`bg-accent text-accent-foreground ${WRAP}`}>
            항목 · {item.name}
          </Badge>
        ))}
        {units.length > 0 && (
          <Badge variant="secondary" className={WRAP}>
            단위 · {units.join(", ")}
          </Badge>
        )}
      </div>
      {table.sample.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/60">
              <TableRow>
                <TableHead>분류</TableHead>
                <TableHead>시점</TableHead>
                <TableHead>항목</TableHead>
                <TableHead className="text-right">값</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.sample.map((cell, i) => (
                <TableRow key={i}>
                  <TableCell className="whitespace-normal">{cell.path}</TableCell>
                  <TableCell>{cell.period || "-"}</TableCell>
                  <TableCell className="whitespace-normal">{cell.item}</TableCell>
                  <TableCell className="text-right tabular-nums">{cell.value}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
