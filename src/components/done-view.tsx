"use client";

import { CircleAlert, Clock, Download, LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { formatElapsed, formatTime } from "./format";
import type { DoneEvent, RunState } from "./run-state";
import { SelectionPreview } from "./selection-preview";

/** 완료 화면 (화면 계획 7장): 숫자 카드, 경고 목록, 다운로드, 1시간 보관 안내 */
export function DoneView(props: { run: RunState; done: DoneEvent; onNewReport: () => void }) {
  const { run, done, onNewReport } = props;
  const elapsed = formatElapsed((run.endedAt ?? run.startedAt) - run.startedAt);
  const planAttempts = run.lastAttempt.plan?.attempt ?? null;
  const { downloading, downloadError, download } = useDownload(done.downloadUrl);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-10 pb-24 sm:px-8">
      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-bold tracking-[0.12em] text-success">COMPLETED</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight">보고서가 준비됐습니다</h1>
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{run.topic}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {run.modelLabel} · {elapsed}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="lg" className="px-4" onClick={onNewReport}>
            <Plus /> 새 보고서
          </Button>
          <Button size="lg" className="px-4" disabled={downloading} onClick={download}>
            {downloading ? <LoaderCircle className="animate-spin" /> : <Download />} output.pptx 받기
          </Button>
        </div>
      </div>

      {downloadError && (
        <Alert variant="destructive" className="mb-6 border-destructive/30 bg-destructive-soft px-4 py-3">
          <CircleAlert />
          <AlertTitle>{downloadError}</AlertTitle>
        </Alert>
      )}

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="슬라이드" value={`${done.slideCount}장`} />
        <Stat label="차트" value={`${done.chartCount}개`} />
        <Stat label="구성안 시도" value={planAttempts ? `${planAttempts}회` : "-"} />
        <Stat label="경고" value={`${done.warnings.length}개`} warn={done.warnings.length > 0} />
      </div>

      <div className="space-y-4">
        {done.warnings.length > 0 && (
          <Alert className="border-warning/30 bg-warning-soft px-4 py-3 text-warning">
            <CircleAlert />
            <AlertTitle>확인해 주세요</AlertTitle>
            <AlertDescription className="text-warning/90">
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {done.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        <Alert className="px-4 py-3">
          <Clock />
          <AlertTitle>파일은 서버에 1시간 동안 보관합니다 ({formatTime(done.expiresAt)}까지)</AlertTitle>
          <AlertDescription>시간이 지나면 받을 수 없습니다. &lsquo;새 보고서&rsquo;를 누르면 이번 입력이 남아 있어 다시 만들 수 있습니다.</AlertDescription>
        </Alert>
        {run.selection && (
          <SelectionPreview bundles={run.selection.bundles} checklist={run.selection.checklist} planVerified />
        )}
      </div>
    </main>
  );
}

function Stat(props: { label: string; value: string; warn?: boolean }) {
  return (
    <Card className="gap-1 py-5">
      <div className="px-5 text-sm text-muted-foreground">{props.label}</div>
      <div className={`px-5 text-3xl font-extrabold tracking-tight ${props.warn ? "text-warning" : ""}`}>{props.value}</div>
    </Card>
  );
}

// 링크로 바로 받으면 보관 시간이 지났을 때 오류 JSON이 파일로 저장되므로, 먼저 받아 보고 실패하면 문구를 보여 준다
function useDownload(url: string) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function download() {
    setDownloading(true);
    setDownloadError(null);
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setDownloadError(body?.message ?? "파일을 받지 못했습니다. 잠시 뒤 다시 받아 보세요.");
        return;
      }
      const href = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = href;
      link.download = "output.pptx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      setDownloadError("서버에 연결하지 못했습니다. 잠시 뒤 다시 받아 보세요.");
    } finally {
      setDownloading(false);
    }
  }

  return { downloading, downloadError, download };
}
