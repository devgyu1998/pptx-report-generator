"use client";

import { cn } from "cn";
import { ArrowRight, CircleAlert, FileSpreadsheet, FileText, Upload, X } from "lucide-react";
import { useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  detectFormat,
  MAX_AUDIENCE_LENGTH,
  MAX_FILE_SIZE,
  MAX_FILES,
  MAX_SOURCE_LENGTH,
  MAX_TOPIC_LENGTH,
  MAX_TOTAL_SIZE,
} from "@/lib/read/limits";

import { formatBytes } from "./format";

/** 올린 파일 하나와 그 출처. 같은 이름도 목록에는 넣고, 고치라고 알린다 */
export interface FileEntry {
  id: string;
  file: File;
  source: string;
}

export interface ModelSummary {
  id: string;
  label: string;
}

export interface InputValues {
  topic: string;
  audience: string;
  modelId: string | null;
  files: FileEntry[];
}

const ACCEPT = ".xlsx,.xls,.csv,.txt";

/**
 * 입력 화면 (화면 계획 1·3장). 서버와 같은 제한 상수로 먼저 막고, 고칠 것이 남으면 만들기 버튼을 막는다.
 * 서버가 400으로 돌려준 문제는 serverErrors로 받아 위에 보여 준다.
 */
export function InputForm(props: {
  values: InputValues;
  models: ModelSummary[] | null;
  modelsError: string | null;
  serverErrors: string[];
  onChange: (values: InputValues) => void;
  onSubmit: () => void;
}) {
  const { values, models, modelsError, serverErrors, onChange, onSubmit } = props;
  const check = checkInput(values);
  const totalSize = values.files.reduce((sum, f) => sum + f.file.size, 0);

  const set = (patch: Partial<InputValues>) => onChange({ ...values, ...patch });
  const addFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const added = Array.from(list, (file) => ({ id: crypto.randomUUID(), file, source: "" }));
    set({ files: [...values.files, ...added] });
  };
  const updateFile = (id: string, source: string) =>
    set({ files: values.files.map((f) => (f.id === id ? { ...f, source } : f)) });
  const removeFile = (id: string) => set({ files: values.files.filter((f) => f.id !== id) });

  return (
    <main>
      <section className="bg-[radial-gradient(1200px_380px_at_50%_0%,var(--brand-soft)_0%,transparent_70%)] px-4 pt-16 pb-10 text-center">
        <p className="mb-3 text-xs font-bold tracking-[0.12em] text-primary">REPORT GENERATOR</p>
        <h1 className="mb-3 text-3xl leading-tight font-extrabold tracking-tight sm:text-[42px]">
          주제와 데이터만 넣으면
          <br />
          <span className="text-primary">편집 가능한 보고서</span>를 만듭니다
        </h1>
        <p className="text-muted-foreground">차트·표·글 모두 PowerPoint와 한쇼에서 바로 고칠 수 있습니다.</p>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-8">
        {serverErrors.length > 0 && (
          <Alert variant="destructive" className="mb-6 border-destructive/30 bg-destructive-soft">
            <CircleAlert />
            <AlertTitle>입력을 확인해 주세요</AlertTitle>
            <AlertDescription>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {serverErrors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[1.1fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>무엇을 보고서로 만들까요</CardTitle>
              <CardDescription>주제에 기간·비교 대상을 적으면 그에 맞는 데이터를 고릅니다.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <Field
                id="topic"
                label="주제"
                hint={`${values.topic.trim().length} / ${MAX_TOPIC_LENGTH}자`}
                error={check.topicError}
              >
                <Textarea
                  id="topic"
                  className="min-h-28"
                  placeholder="예: 2015~2024년 한국의 1인 가구 비중은 어떻게 변했고, 2024년에는 어느 시도에서 가장 높았나요?"
                  value={values.topic}
                  aria-invalid={check.topicError ? true : undefined}
                  onChange={(e) => set({ topic: e.target.value })}
                />
              </Field>

              <Field
                id="audience"
                label="대상 독자"
                hint={`선택 · ${values.audience.trim().length} / ${MAX_AUDIENCE_LENGTH}자`}
                error={check.audienceError}
              >
                <Input
                  id="audience"
                  placeholder="예: 지역 생활서비스 기획자"
                  value={values.audience}
                  aria-invalid={check.audienceError ? true : undefined}
                  onChange={(e) => set({ audience: e.target.value })}
                />
              </Field>

              <Field id="model" label="모델" error={modelsError}>
                <ModelSelect models={models} value={values.modelId} onChange={(modelId) => set({ modelId })} />
                {!modelsError && <p className="mt-1.5 text-xs text-muted-foreground">API 키가 등록된 모델만 보입니다.</p>}
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>데이터 파일</CardTitle>
              <CardDescription>XLSX · XLS · CSV · TXT. 파일마다 출처를 적어 주세요.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <DropZone onFiles={addFiles} />

              {values.files.map((entry) => (
                <FileItem
                  key={entry.id}
                  entry={entry}
                  duplicate={check.duplicateIds.has(entry.id)}
                  errors={check.fileErrors.get(entry.id) ?? []}
                  onSourceChange={(source) => updateFile(entry.id, source)}
                  onRemove={() => removeFile(entry.id)}
                />
              ))}

              <p className="text-xs text-muted-foreground">
                {values.files.length} / {MAX_FILES}개 · {formatBytes(totalSize)} / {formatBytes(MAX_TOTAL_SIZE)}
              </p>
              {check.filesError && <p className="text-xs text-destructive">{check.filesError}</p>}
            </CardContent>
          </Card>
        </div>

        <div className="mt-8 flex flex-col items-center gap-2">
          <Button size="lg" className="h-11 px-8 text-base" disabled={!check.ready} onClick={onSubmit}>
            보고서 만들기 <ArrowRight />
          </Button>
          {check.blockers.length > 0 &&
            (check.untouched ? (
              <p className="text-xs text-muted-foreground">주제와 데이터 파일을 넣으면 만들 수 있습니다.</p>
            ) : (
              <p className="text-center text-xs text-destructive">만들려면 고쳐야 할 것: {check.blockers.join(", ")}</p>
            ))}
        </div>
      </section>
    </main>
  );
}

function Field(props: { id: string; label: string; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <Label htmlFor={props.id}>{props.label}</Label>
        {props.hint && <span className="text-xs text-muted-foreground">{props.hint}</span>}
      </div>
      {props.children}
      {props.error && <p className="mt-1.5 text-xs text-destructive">{props.error}</p>}
    </div>
  );
}

function ModelSelect(props: { models: ModelSummary[] | null; value: string | null; onChange: (id: string) => void }) {
  const { models, value, onChange } = props;
  if (models === null) {
    return <div className="h-8 animate-pulse rounded-lg bg-muted" />;
  }
  const items = models.map((m) => ({ value: m.id, label: m.label }));
  return (
    <Select items={items} value={value} onValueChange={(v) => v && onChange(v)} disabled={models.length === 0}>
      <SelectTrigger id="model" className="w-full">
        <SelectValue placeholder="모델을 고르세요" />
      </SelectTrigger>
      <SelectContent>
        {models.map((m) => (
          <SelectItem key={m.id} value={m.id}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function DropZone({ onFiles }: { onFiles: (list: FileList | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      className={cn(
        "w-full cursor-pointer rounded-lg border border-dashed bg-muted/50 px-6 py-7 text-center transition-colors hover:bg-accent",
        over && "border-primary bg-accent",
      )}
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(e.dataTransfer.files);
      }}
    >
      <Upload className="mx-auto size-6 text-primary" />
      <span className="mt-2 block text-sm font-medium">
        파일을 끌어 놓거나 <span className="text-primary">찾아보기</span>
      </span>
      <span className="mt-1.5 block text-xs text-muted-foreground">
        파일 하나 {formatBytes(MAX_FILE_SIZE)} · 최대 {MAX_FILES}개 · 합계 {formatBytes(MAX_TOTAL_SIZE)}
      </span>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          onFiles(e.target.files);
          // 같은 파일을 지웠다가 다시 고를 수 있게 비운다
          e.target.value = "";
        }}
      />
    </button>
  );
}

function FileItem(props: {
  entry: FileEntry;
  duplicate: boolean;
  errors: string[];
  onSourceChange: (source: string) => void;
  onRemove: () => void;
}) {
  const { entry, duplicate, errors, onSourceChange, onRemove } = props;
  const format = detectFormat(entry.file.name);
  const Icon = format === "csv" || format === "txt" ? FileText : FileSpreadsheet;
  const sourceInvalid = !duplicate && errors.length > 0;
  return (
    <div className={cn("rounded-lg border p-3", errors.length > 0 && "border-destructive/40")}>
      <div className="flex items-center gap-2 text-sm">
        <Icon className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate font-medium">{entry.file.name}</span>
        <span className="text-xs text-muted-foreground">{formatBytes(entry.file.size)}</span>
        <Button variant="ghost" size="icon-xs" aria-label={`${entry.file.name} 빼기`} onClick={onRemove}>
          <X />
        </Button>
      </div>
      {/* 같은 이름이면 어느 파일의 출처인지 가릴 수 없어 출처 칸을 두지 않는다 */}
      {!duplicate && (
        <Input
          className="mt-2.5"
          placeholder="출처 (예: 통계청, 「가계동향조사」, KOSIS)"
          value={entry.source}
          aria-label={`${entry.file.name} 출처`}
          aria-invalid={sourceInvalid ? true : undefined}
          onChange={(e) => onSourceChange(e.target.value)}
        />
      )}
      {errors.map((e) => (
        <p key={e} className="mt-1.5 text-xs text-destructive">
          {e}
        </p>
      ))}
    </div>
  );
}

interface InputCheck {
  topicError: string | null;
  audienceError: string | null;
  filesError: string | null;
  fileErrors: Map<string, string[]>;
  duplicateIds: Set<string>;
  /** 만들기 버튼 아래에 보여 줄 고칠 것 요약 */
  blockers: string[];
  /** 아직 아무것도 넣지 않았으면 빨간 글 대신 안내만 보여 준다 */
  untouched: boolean;
  ready: boolean;
}

// 서버의 validateInput과 같은 상수·규칙을 쓰되, 화면은 파일 아래·칸 아래에 나눠 보여 주려고 따로 모은다
function checkInput(values: InputValues): InputCheck {
  const topic = values.topic.trim();
  const audience = values.audience.trim();
  const blockers: string[] = [];

  let topicError: string | null = null;
  if (!topic) blockers.push("주제 입력");
  else if (topic.length > MAX_TOPIC_LENGTH) {
    topicError = `주제는 ${MAX_TOPIC_LENGTH}자까지 입력할 수 있습니다.`;
    blockers.push(`주제 길이(${MAX_TOPIC_LENGTH}자)`);
  }
  let audienceError: string | null = null;
  if (audience.length > MAX_AUDIENCE_LENGTH) {
    audienceError = `대상 독자는 ${MAX_AUDIENCE_LENGTH}자까지 입력할 수 있습니다.`;
    blockers.push(`대상 독자 길이(${MAX_AUDIENCE_LENGTH}자)`);
  }
  if (!values.modelId) blockers.push("모델 선택");

  const counts = { noSource: 0, longSource: 0, duplicate: 0, format: 0, empty: 0, large: 0 };
  const fileErrors = new Map<string, string[]>();
  const duplicateIds = new Set<string>();
  const seen = new Set<string>();
  for (const { id, file, source } of values.files) {
    const errors: string[] = [];
    if (seen.has(file.name)) {
      duplicateIds.add(id);
      counts.duplicate++;
      errors.push("같은 이름의 파일이 이미 있습니다. 파일 이름을 바꿔 다시 올려 주세요.");
    }
    seen.add(file.name);
    if (!detectFormat(file.name)) {
      counts.format++;
      errors.push("지원하지 않는 형식입니다. XLSX, XLS, CSV, TXT만 받습니다.");
    }
    if (file.size === 0) {
      counts.empty++;
      errors.push("빈 파일입니다.");
    } else if (file.size > MAX_FILE_SIZE) {
      counts.large++;
      errors.push(`파일 하나는 ${formatBytes(MAX_FILE_SIZE)}까지 올릴 수 있습니다.`);
    }
    if (!duplicateIds.has(id)) {
      const trimmed = source.trim();
      if (!trimmed) {
        counts.noSource++;
        errors.push("출처를 입력해야 생성할 수 있습니다.");
      } else if (trimmed.length > MAX_SOURCE_LENGTH) {
        counts.longSource++;
        errors.push(`출처는 ${MAX_SOURCE_LENGTH}자까지 입력할 수 있습니다. (지금 ${trimmed.length}자)`);
      }
    }
    if (errors.length > 0) fileErrors.set(id, errors);
  }

  let filesError: string | null = null;
  const totalSize = values.files.reduce((sum, f) => sum + f.file.size, 0);
  if (values.files.length === 0) blockers.push("데이터 파일 추가");
  else if (values.files.length > MAX_FILES) {
    filesError = `데이터 파일은 ${MAX_FILES}개까지 올릴 수 있습니다.`;
    blockers.push(`파일 개수(최대 ${MAX_FILES}개)`);
  }
  if (totalSize > MAX_TOTAL_SIZE) {
    filesError = filesError ?? `파일 합계는 ${formatBytes(MAX_TOTAL_SIZE)}까지 올릴 수 있습니다.`;
    blockers.push(`파일 합계(${formatBytes(MAX_TOTAL_SIZE)})`);
  }
  const labels: [keyof typeof counts, string][] = [
    ["noSource", "출처 없는 파일"],
    ["longSource", "출처가 긴 파일"],
    ["duplicate", "이름이 같은 파일"],
    ["format", "형식이 맞지 않는 파일"],
    ["empty", "빈 파일"],
    ["large", "너무 큰 파일"],
  ];
  for (const [key, label] of labels) if (counts[key] > 0) blockers.push(`${label} ${counts[key]}개`);

  return {
    topicError,
    audienceError,
    filesError,
    fileErrors,
    duplicateIds,
    blockers,
    untouched: !topic && values.files.length === 0,
    ready: blockers.length === 0,
  };
}
