import { cn } from "cn";
import { ArrowLeft, RotateCcw, Square, TriangleAlert, Undo2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader } from "@/components/ui/card";

import { STAGE_LABELS } from "./format";
import { ProgressSteps } from "./progress-steps";
import type { RunError, RunState } from "./run-state";
import { SelectionPreview } from "./selection-preview";
import { StructurePreview } from "./structure-preview";

const ERROR_TITLES: Record<RunError["kind"], string> = {
  input: "파일을 읽지 못했습니다",
  structure: "파일 구조를 파악하지 못했습니다",
  selection: "데이터가 부족해서 멈췄습니다",
  plan: "구성안을 만들지 못했습니다",
  model: "모델 호출에 실패했습니다",
  timeout: "시간이 너무 오래 걸려 멈췄습니다",
  other: "생성 중 오류가 났습니다",
  connection: "연결이 끊겼습니다",
};

// 같은 입력으로 다시 해 볼 만한 오류. 나머지는 입력(파일·주제·모델)을 바꿔야 결과가 달라진다 (화면 계획 5장)
const RETRYABLE: ReadonlySet<RunError["kind"]> = new Set(["plan", "timeout", "other", "connection"]);

/**
 * 진행 화면. 중단하거나 오류가 나도 이 화면을 그대로 두고 머리말·현재 단계·버튼만 바꾼다 (화면 계획 1·7장).
 * 받은 구조 미리보기와 고른 데이터는 계속 보여 준다.
 */
export function RunView(props: {
  run: RunState;
  now: number;
  onStop: () => void;
  onBackToInput: () => void;
  onRetry: () => void;
}) {
  const { run, now, onStop, onBackToInput, onRetry } = props;
  const { error } = run;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-10 pb-24 sm:px-8">
      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {error ? (
            <Heading eyebrow="STOPPED" eyebrowClass="text-destructive" title={ERROR_TITLES[error.kind]} />
          ) : run.stopped ? (
            <Heading eyebrow="STOPPED" eyebrowClass="text-muted-foreground" title="생성을 중단했습니다" />
          ) : (
            <Heading eyebrow="IN PROGRESS" eyebrowClass="text-primary" title="보고서를 만드는 중입니다" />
          )}
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{run.topic}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{run.modelLabel}</p>
          {run.stopped && (
            <p className="mt-1 text-sm text-muted-foreground">
              중단 전까지 받은 결과는 아래에 남아 있습니다. 입력도 그대로 남아 있어 고친 뒤 다시 만들 수 있습니다.
            </p>
          )}
        </div>
        {!error && !run.stopped && (
          <Button
            variant="outline"
            size="lg"
            className="border-destructive/40 px-4 text-destructive hover:bg-destructive-soft hover:text-destructive"
            onClick={onStop}
          >
            <Square /> 중단
          </Button>
        )}
        {run.stopped && (
          <Button size="lg" className="px-4" onClick={onBackToInput}>
            <ArrowLeft /> 입력으로 돌아가기
          </Button>
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[280px_1fr]">
        <ProgressSteps run={run} now={now} />

        <div className="min-w-0 space-y-6">
          {error && <ErrorAlert error={error} onBackToInput={onBackToInput} onRetry={onRetry} />}
          {run.tables ? (
            <StructurePreview tables={run.tables} />
          ) : (
            !error &&
            !run.stopped && (
              <Card className="border-dashed bg-muted/40 shadow-none">
                <CardHeader>
                  <CardDescription>파일 구조를 파악하면 여기에 구조 미리보기가 나옵니다.</CardDescription>
                </CardHeader>
              </Card>
            )
          )}
          {run.selection && (
            <SelectionPreview bundles={run.selection.bundles} checklist={run.selection.checklist} planVerified={false} />
          )}
        </div>
      </div>
    </main>
  );
}

function Heading(props: { eyebrow: string; eyebrowClass: string; title: string }) {
  return (
    <>
      <p className={cn("text-xs font-bold tracking-[0.12em]", props.eyebrowClass)}>{props.eyebrow}</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight">{props.title}</h1>
    </>
  );
}

function ErrorAlert(props: { error: RunError; onBackToInput: () => void; onRetry: () => void }) {
  const { error, onBackToInput, onRetry } = props;
  const retryable = RETRYABLE.has(error.kind);
  return (
    <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft px-4 py-3">
      <TriangleAlert />
      <AlertTitle>{error.message}</AlertTitle>
      <AlertDescription>
        {error.stage && <p className="mt-0.5">{STAGE_LABELS[error.stage]} 단계에서 멈췄습니다.</p>}
        {error.issues.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {error.issues.map((issue, i) => (
              <li key={i}>{issue}</li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {retryable && (
            <Button onClick={onRetry}>
              <RotateCcw /> 같은 입력으로 다시 만들기
            </Button>
          )}
          <Button variant={retryable ? "outline" : "default"} onClick={onBackToInput}>
            <Undo2 /> 입력 고치기
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
