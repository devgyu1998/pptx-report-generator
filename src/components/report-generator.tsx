"use client";

import { useEffect, useReducer, useRef, useState } from "react";

import { DoneView } from "./done-view";
import { type InputValues, InputForm, type ModelSummary } from "./input-form";
import { readSse } from "./read-sse";
import { type RunError, runReducer } from "./run-state";
import { RunView } from "./run-view";

const CONNECTION_ERROR: Omit<RunError, "stage"> = {
  kind: "connection",
  message: "서버와 연결이 끊겨 결과를 받지 못했습니다. 다시 만들어 주세요.",
  issues: [],
};

/**
 * 보고서 생성 화면 전체 (화면 계획 1장).
 * 서버는 요청 사이에 아무것도 기억하지 않으므로, 다시 만들기는 화면에 남은 입력으로 보내는 새 요청이다.
 */
export function ReportGenerator() {
  const [values, setValues] = useState<InputValues>({ topic: "", audience: "", modelId: null, files: [] });
  const [models, setModels] = useState<ModelSummary[] | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [view, setView] = useState<"input" | "run">("input");
  const [run, dispatch] = useReducer(runReducer, null);
  // 현재 시각은 미리 렌더링할 때 굳지 않도록 생성을 시작할 때 처음 넣는다
  const [now, setNow] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  // 모델 목록은 키가 등록된 것만 서버에서 받는다 (화면 계획 2장)
  useEffect(() => {
    let cancelled = false;
    fetch("/api/models")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { models: ModelSummary[]; defaultModelId: string | null }) => {
        if (cancelled) return;
        setModels(data.models);
        setValues((v) => ({ ...v, modelId: v.modelId ?? data.defaultModelId }));
        if (data.models.length === 0) setModelsError("API 키가 등록된 모델이 없습니다. .env에 키를 넣고 서버를 다시 실행해 주세요.");
      })
      .catch(() => {
        if (cancelled) return;
        setModels([]);
        setModelsError("모델 목록을 불러오지 못했습니다. 새로 고침해 주세요.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 진행 중에만 경과 시간을 1초마다 다시 그린다
  const running = view === "run" && run !== null && run.endedAt === null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  // 화면이 바뀌면 머리말부터 보이게 맨 위로 올린다 (진행 화면을 내려 보다가 완료·오류가 와도 결과를 놓치지 않게)
  const screen = view === "input" || !run ? "input" : run.done ? "done" : run.error ? "error" : run.stopped ? "stopped" : "run";
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);

  // 화면을 떠나면 진행 중인 요청도 끊어 서버가 LLM 호출을 멈추게 한다
  useEffect(() => () => abortRef.current?.abort(), []);

  async function start() {
    const modelLabel = models?.find((m) => m.id === values.modelId)?.label ?? values.modelId ?? "";
    const form = new FormData();
    form.append(
      "meta",
      JSON.stringify({
        topic: values.topic,
        audience: values.audience,
        modelId: values.modelId,
        sources: values.files.map((f) => f.source),
      }),
    );
    for (const f of values.files) form.append("files", f.file, f.file.name);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setServerErrors([]);
    setNow(Date.now());
    dispatch({ type: "start", topic: values.topic.trim(), modelLabel, fileCount: values.files.length, at: Date.now() });
    setView("run");

    let stage: RunError["stage"] = null;
    try {
      const res = await fetch("/api/generate", { method: "POST", body: form, signal: controller.signal });
      if (res.status === 400) {
        const body = (await res.json().catch(() => null)) as { errors?: string[] } | null;
        setServerErrors(body?.errors ?? ["입력을 확인해 주세요."]);
        setView("input");
        return;
      }
      if (!res.ok || !res.body) {
        dispatch({ type: "fail", error: { ...CONNECTION_ERROR, stage }, at: Date.now() });
        return;
      }
      let finished = false;
      for await (const event of readSse(res.body)) {
        if (event.type === "progress" || event.type === "attempt") stage = event.stage;
        if (event.type === "done" || event.type === "error") finished = true;
        dispatch({ type: "event", event, at: Date.now() });
      }
      // done·error 없이 스트림이 닫히면 연결이 끊긴 것이다 (화면 계획 5장)
      if (!finished) dispatch({ type: "fail", error: { ...CONNECTION_ERROR, stage }, at: Date.now() });
    } catch {
      // 중단은 stop에서 이미 화면에 반영했다
      if (controller.signal.aborted) return;
      dispatch({ type: "fail", error: { ...CONNECTION_ERROR, stage }, at: Date.now() });
    }
  }

  function stop() {
    abortRef.current?.abort();
    dispatch({ type: "stop", at: Date.now() });
  }

  if (view === "run" && run) {
    if (run.done) return <DoneView run={run} done={run.done} onNewReport={() => setView("input")} />;
    return <RunView run={run} now={now} onStop={stop} onBackToInput={() => setView("input")} onRetry={start} />;
  }
  return (
    <InputForm
      values={values}
      models={models}
      modelsError={modelsError}
      serverErrors={serverErrors}
      onChange={setValues}
      onSubmit={start}
    />
  );
}
