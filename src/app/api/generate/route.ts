import { AISDKError, APICallError, RetryError } from "ai";

import { getAvailableModels } from "@/lib/llm/models";
import { PlanError } from "@/lib/plan/generate-plan";
import { type PipelineStage, runPipeline } from "@/lib/pipeline";
import { MAX_TOTAL_SIZE, validateInput } from "@/lib/read/limits";
import { InputError } from "@/lib/read/types";
import { removeResult, saveResult } from "@/lib/result-store";
import { SelectionError } from "@/lib/selection/select-data";
import { StructureError } from "@/lib/structure/describe-structure";

import {
  encodeEvent,
  type ErrorKind,
  type GenerateEvent,
  generateMetaSchema,
  toBundlePreviews,
  toTablePreviews,
} from "./events";

/** 요청 하나가 쓸 수 있는 최대 시간. 응답 없이 멈춘 LLM 호출이 연결을 계속 붙잡지 않게 한다 */
const REQUEST_TIMEOUT_MS = 60 * 60 * 1000;
/** 연결 유지 신호 간격. 흔한 프록시 끊김 기준(60초)보다 넉넉히 짧게 둔다 */
const PING_INTERVAL_MS = 30 * 1000;
/** 본문을 읽기 전에 막는 요청 크기. 파일 합계 제한에 meta와 multipart 경계 몫을 더한다 */
const MAX_REQUEST_BYTES = MAX_TOTAL_SIZE + 1024 * 1024;

/**
 * 주제와 파일을 받아 끝까지 생성하고, 진행 상황을 SSE로 보낸다 (설계서 8장).
 * 입력이 틀리면 스트림을 열지 않고 400으로 문제 목록을 돌려준다.
 */
export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length"));
  if (contentLength > MAX_REQUEST_BYTES) {
    return Response.json({ errors: ["파일 합계가 너무 큽니다. 합계 20MB까지 올릴 수 있습니다."] }, { status: 400 });
  }
  const parsed = await parseRequest(request);
  if ("errors" in parsed) return Response.json({ errors: parsed.errors }, { status: 400 });
  const { meta, files } = parsed;

  // 설계서 10장: 화면의 중단·연결 끊김(요청 신호), 스트림을 더 쓸 수 없음(서버 신호), 시간 초과(시간 신호)
  // 중 하나라도 오면 LLM 호출과 저장까지 멈춘다
  const serverAbort = new AbortController();
  const signal = AbortSignal.any([request.signal, serverAbort.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // 쓰지 못하면 받을 사람이 없는 것이므로 생성도 멈춘다
      const write = (text: string): boolean => {
        if (closed) return false;
        try {
          controller.enqueue(encoder.encode(text));
          return true;
        } catch {
          closed = true;
          serverAbort.abort();
          return false;
        }
      };
      const send = (event: GenerateEvent) => write(encodeEvent(event));
      // LLM 호출 하나가 오래 아무것도 보내지 않아도 중간 프록시가 연결을 끊지 않게 한다. ':' 줄은 SSE 규칙상 무시된다
      const ping = setInterval(() => write(": ping\n\n"), PING_INTERVAL_MS);
      let stage: PipelineStage | null = null;
      let tables: Parameters<typeof toTablePreviews>[0] = [];

      try {
        const result = await runPipeline({
          topic: meta.topic.trim(),
          audience: meta.audience.trim() || null,
          files: files.map((f) => ({ name: f.name, data: f.data })),
          sources: Object.fromEntries(files.map((f, i) => [f.name, meta.sources[i].trim()])),
          modelId: meta.modelId,
          generatedAt: todayInSeoul(),
          abortSignal: signal,
          onProgress: (progress) => {
            stage = progress.stage;
            if (progress.status === "attempt") {
              send({ type: "attempt", stage: progress.stage, attempt: progress.attempt.attempt, issueCount: progress.attempt.issues.length });
            } else {
              send({ type: "progress", stage: progress.stage, status: progress.status });
            }
          },
          onStructure: (built) => {
            tables = built;
            send({ type: "structure", tables: toTablePreviews(built) });
          },
          onSelection: (selection, totalChecks) => {
            send({ type: "selection", bundles: toBundlePreviews(selection, totalChecks, tables), checklist: selection.checklist });
          },
        });

        signal.throwIfAborted();
        const saved = await saveResult(result.pptx);
        const slides = result.input.plan.slides;
        const sent =
          !signal.aborted &&
          send({
            type: "done",
            downloadUrl: `/api/download/${saved.id}`,
            expiresAt: saved.expiresAt,
            slideCount: slides.length,
            chartCount: slides.filter((s) => s.type === "chart").length,
            warnings: result.warnings,
          });
        // 완료를 알리지 못했으면 아무도 받지 못할 파일이므로 지운다. 알린 뒤에는 보관 시간 동안 둔다
        if (!sent) {
          await removeResult(saved.id);
          signal.throwIfAborted();
        }
      } catch (error) {
        if (signal.aborted) {
          // 화면이 중단했거나 연결이 끊긴 경우는 알릴 곳이 없다. 시간 초과만 알린다
          if (isTimeout(signal.reason)) {
            console.error(`[generate] ${stage ?? "start"} 단계 시간 초과`);
            send(makeError("timeout", stage, "생성이 1시간 안에 끝나지 않아 멈췄습니다. 다시 만들거나 다른 모델로 바꿔 보세요."));
          }
        } else {
          // AGENTS.md 7장: 데이터 내용은 남기지 않고 단계와 오류 이름만 남긴다
          console.error(`[generate] ${stage ?? "start"} 단계 실패: ${error instanceof Error ? error.name : "unknown"}`);
          send(toErrorEvent(error, stage));
        }
      } finally {
        clearInterval(ping);
        closed = true;
        try {
          controller.close();
        } catch {
          // 연결이 이미 끊겼으면 닫을 것이 없다
        }
      }
    },
    cancel() {
      closed = true;
      serverAbort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

type ParsedRequest =
  | { meta: ReturnType<typeof generateMetaSchema.parse>; files: { name: string; data: Uint8Array }[] }
  | { errors: string[] };

async function parseRequest(request: Request): Promise<ParsedRequest> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { errors: ["요청 형식이 올바르지 않습니다."] };
  }
  const metaText = form.get("meta");
  let metaJson: unknown;
  try {
    metaJson = typeof metaText === "string" ? JSON.parse(metaText) : null;
  } catch {
    metaJson = null;
  }
  const meta = generateMetaSchema.safeParse(metaJson);
  if (!meta.success) return { errors: ["요청 형식이 올바르지 않습니다."] };

  const uploads = form.getAll("files").filter((v): v is File => v instanceof File);
  if (uploads.length !== meta.data.sources.length) return { errors: ["파일과 출처의 개수가 맞지 않습니다."] };

  // 설계서 10장: 화면에서 막지만 서버에서도 같은 제한을 다시 본다
  const errors = validateInput({
    topic: meta.data.topic,
    audience: meta.data.audience,
    files: uploads.map((file, i) => ({ name: file.name, size: file.size, source: meta.data.sources[i] })),
  });
  if (!getAvailableModels().some((m) => m.id === meta.data.modelId)) {
    errors.push("고를 수 없는 모델입니다. API 키가 등록된 모델을 골라 주세요.");
  }
  if (errors.length > 0) return { errors };

  const files = await Promise.all(uploads.map(async (file) => ({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) })));
  return { meta: meta.data, files };
}

function makeError(kind: ErrorKind, stage: PipelineStage | null, message: string, issues: string[] = []): GenerateEvent {
  return { type: "error", kind, stage, message, issues };
}

function toErrorEvent(error: unknown, stage: PipelineStage | null): GenerateEvent {
  if (error instanceof InputError) return makeError("input", stage, error.message);
  if (error instanceof StructureError) return makeError("structure", stage, error.message, error.issues);
  if (error instanceof SelectionError) return makeError("selection", stage, error.message, error.issues);
  if (error instanceof PlanError) return makeError("plan", stage, error.message, error.issues);
  // 키·연결·제공사 오류. 제공사 응답 원문 대신 상태 코드만 보여 준다 (설계서 10장: 다른 모델을 안내한다)
  if (AISDKError.isInstance(error)) {
    const status = httpStatusOf(error);
    return makeError(
      "model",
      stage,
      "모델 호출에 실패했습니다. API 키·연결을 확인하거나 다른 모델로 바꿔 보세요.",
      status ? [`HTTP 상태 코드 ${status}`] : [],
    );
  }
  // 저장 실패, 코드 오류 등. 원문에 서버 경로가 들어갈 수 있어 보내지 않는다
  return makeError("other", stage, "생성 중 오류가 났습니다. 다시 만들어 주세요.");
}

// 재시도 끝에 실패하면 RetryError가 마지막 호출 오류를 감싸므로 그 안에서도 찾는다
function httpStatusOf(error: unknown): number | null {
  if (APICallError.isInstance(error)) return error.statusCode ?? null;
  if (RetryError.isInstance(error) && APICallError.isInstance(error.lastError)) return error.lastError.statusCode ?? null;
  return null;
}

function isTimeout(reason: unknown): boolean {
  return reason instanceof DOMException && reason.name === "TimeoutError";
}

// 표지 생성일은 사용자가 보는 한국 날짜로 적는다. 서버 시간대(UTC)로 적으면 오전 9시 전에는 전날이 된다
function todayInSeoul(): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
