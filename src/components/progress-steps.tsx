import { cn } from "cn";
import {
  Calculator,
  Check,
  FileInput,
  FileOutput,
  ListChecks,
  ListFilter,
  LoaderCircle,
  Pause,
  TableProperties,
  X,
  type LucideIcon,
} from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PipelineStage } from "@/lib/pipeline";

import { formatElapsed, LLM_STAGES, STAGE_LABELS, STAGES } from "./format";
import type { RunState } from "./run-state";

const TODO_ICONS: Record<PipelineStage, LucideIcon> = {
  read: FileInput,
  structure: TableProperties,
  selection: ListFilter,
  facts: Calculator,
  plan: ListChecks,
  render: FileOutput,
};

type Look = "todo" | "now" | "done" | "stopped" | "fail";

/**
 * 진행 단계 6개 (화면 계획 7장). 진행률 대신 경과 시간을 보여 준다.
 * 멈추면 진행 중이던 단계를 중단됨(회색)이나 실패(빨강)로 바꾸고 나머지는 그대로 둔다
 */
export function ProgressSteps({ run, now }: { run: RunState; now: number }) {
  const elapsed = formatElapsed((run.endedAt ?? now) - run.startedAt);
  const failedStage = run.error?.stage ?? null;
  return (
    <Card className="gap-3 lg:sticky lg:top-24">
      <CardHeader>
        <CardTitle className="text-sm">진행 단계</CardTitle>
        <CardDescription className="text-xs">
          {run.stopped ? `${elapsed}에 중단` : run.endedAt ? `걸린 시간 ${elapsed}` : `경과 ${elapsed}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol>
          {STAGES.map((stage, i) => {
            const status = run.steps[stage];
            let look: Look = status;
            if (run.error && stage === failedStage) look = "fail";
            else if (run.stopped && status === "now") look = "stopped";
            return (
              <Step
                key={stage}
                look={look}
                icon={TODO_ICONS[stage]}
                title={STAGE_LABELS[stage]}
                detail={stepDetail(run, stage, look)}
                last={i === STAGES.length - 1}
              />
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

function Step(props: { look: Look; icon: LucideIcon; title: string; detail: string | null; last: boolean }) {
  const { look, title, detail, last } = props;
  const Icon = look === "done" ? Check : look === "now" ? LoaderCircle : look === "stopped" ? Pause : look === "fail" ? X : props.icon;
  return (
    <li className="relative flex gap-3 py-2.5">
      {!last && (
        <span
          aria-hidden
          className={cn("absolute top-10 -bottom-1.5 left-[13px] w-0.5", look === "done" ? "bg-accent-line" : "bg-border")}
        />
      )}
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-full border bg-muted text-muted-foreground [&_svg]:size-4",
          look === "done" && "border-accent-line bg-accent text-primary",
          look === "now" && "border-primary bg-primary text-primary-foreground",
          look === "fail" && "border-destructive/30 bg-destructive-soft text-destructive",
        )}
      >
        <Icon className={cn(look === "now" && "animate-spin")} />
      </span>
      <div>
        <div
          className={cn(
            "text-sm font-medium",
            (look === "todo" || look === "stopped") && "font-normal text-muted-foreground",
            look === "fail" && "text-destructive",
          )}
        >
          {title}
        </div>
        {detail && <div className="mt-0.5 text-xs text-muted-foreground">{detail}</div>}
      </div>
    </li>
  );
}

function stepDetail(run: RunState, stage: PipelineStage, look: Look): string | null {
  if (look === "fail") return "멈춤";
  if (look === "stopped") return LLM_STAGES.has(stage) ? `${attemptNumber(run, stage)}번째 시도 중 중단됨` : "중단됨";
  if (look === "now") return LLM_STAGES.has(stage) ? attemptText(run, stage) : null;
  if (look !== "done") return null;

  switch (stage) {
    case "read": {
      // 파일이 달라도 시트 이름은 같을 수 있어 파일·시트 짝으로 센다
      const sheets = run.tables
        ? new Set(run.tables.flatMap((t) => t.sources.map((s) => JSON.stringify([s.file, s.sheet])))).size
        : null;
      return sheets ? `파일 ${run.fileCount}개 · 시트 ${sheets}개` : `파일 ${run.fileCount}개`;
    }
    case "structure":
      return run.tables ? `정리된 표 ${run.tables.length}개` : null;
    case "selection":
      return run.selection ? `묶음 ${run.selection.bundles.length}개` : null;
    case "plan": {
      const last = run.lastAttempt.plan;
      return last ? `${last.attempt}번째 시도에서 통과` : null;
    }
    case "render":
      return run.done ? `슬라이드 ${run.done.slideCount}장` : null;
    default:
      return null;
  }
}

// 마지막 시도에서 문제가 나왔으면 다음 시도를 하는 중이다
function attemptNumber(run: RunState, stage: PipelineStage): number {
  const last = run.lastAttempt[stage];
  if (!last) return 1;
  return last.issueCount > 0 ? last.attempt + 1 : last.attempt;
}

function attemptText(run: RunState, stage: PipelineStage): string {
  const last = run.lastAttempt[stage];
  if (!last) return "1번째 시도";
  if (last.issueCount > 0) return `${last.attempt + 1}번째 시도 · ${last.attempt}번째 시도의 문제 ${last.issueCount}개를 고치는 중`;
  return `${last.attempt}번째 시도 확인 중`;
}
