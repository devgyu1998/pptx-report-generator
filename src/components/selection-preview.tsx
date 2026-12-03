import { Check } from "lucide-react";

import type { BundlePreview } from "@/app/api/generate/events";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Checklist } from "@/lib/selection/schema";

import { formatPeriods } from "./format";

const WRAP = "h-auto max-w-full whitespace-normal text-left";

/**
 * 고른 데이터 (설계서 2장). ✓는 그 조건을 실제로 검사한 뒤에만 붙인다 (화면 계획 7장).
 * - 기간·항목·개수: 데이터 선택 검사를 통과해야 이 화면이 오므로 바로 ✓
 * - 차트·질문·시사점 수·장수: 구성안 검증이 끝난 뒤(done)에 ✓, 그 전에는 요청 사항
 * - 비교 범위: 코드가 검사하지 않으므로 글만 보여 준다
 */
export function SelectionPreview(props: { bundles: BundlePreview[]; checklist: Checklist; planVerified: boolean }) {
  const { bundles, checklist, planVerified } = props;
  const confirmed = unique([...checklist.periods, ...checklist.items, ...checklist.counts].map((c) => c.text));
  const requests = unique([
    ...checklist.charts.map((c) => c.text),
    ...checklist.questions,
    ...(checklist.insightCount !== null ? [`시사점 ${checklist.insightCount}개`] : []),
    ...(checklist.slideCount !== null ? [`표지 포함 ${checklist.slideCount}장`] : []),
  ]);
  const scopes = unique(checklist.scopes.map((s) => s.text));

  return (
    <Card>
      <CardHeader>
        <CardTitle>고른 데이터</CardTitle>
        <CardDescription>주제에 답하려고 고른 데이터와 고른 이유입니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {bundles.map((bundle) => (
          <BundleCard key={bundle.id} bundle={bundle} />
        ))}

        <div className="space-y-2.5 pt-2">
          <ChipRow label="확인함" texts={confirmed} checked />
          <ChipRow label={planVerified ? "반영함" : "요청 사항"} texts={requests} checked={planVerified} />
          <ChipRow label="범위" texts={scopes} plain />
        </div>
      </CardContent>
    </Card>
  );
}

function BundleCard({ bundle }: { bundle: BundlePreview }) {
  const periods = formatPeriods(bundle.periods);
  const summary = [periods, `${bundle.rowCount}줄`].filter(Boolean).join(" · ");
  return (
    <div className="rounded-lg border p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <b className="text-sm">{bundle.purpose}</b>
        <Badge className={`bg-accent text-accent-foreground ${WRAP}`}>{summary}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {bundle.reason}
        {bundle.totalRow && ` 비교 기준: ${bundle.totalRow}`}
      </p>
      {bundle.totalCheck === "passed" && (
        <Badge className="mt-2.5 bg-success-soft text-success">
          <Check /> 합계 검산 통과
        </Badge>
      )}
      {bundle.totalCheck === "skipped" && (
        <Badge variant="secondary" className={`mt-2.5 ${WRAP}`}>
          검산 안 함{bundle.totalCheckNote ? ` · ${bundle.totalCheckNote}` : ""}
        </Badge>
      )}
    </div>
  );
}

function ChipRow(props: { label: string; texts: string[]; checked?: boolean; plain?: boolean }) {
  const { label, texts, checked, plain } = props;
  if (texts.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-16 shrink-0 text-xs text-muted-foreground">{label}</span>
      {texts.map((text) =>
        checked ? (
          <Badge key={text} className={`bg-success-soft text-success ${WRAP}`}>
            <Check /> {text}
          </Badge>
        ) : (
          <Badge key={text} variant={plain ? "secondary" : "outline"} className={WRAP}>
            {text}
          </Badge>
        ),
      )}
    </div>
  );
}

function unique(texts: string[]): string[] {
  return [...new Set(texts.map((t) => t.trim()).filter(Boolean))];
}
