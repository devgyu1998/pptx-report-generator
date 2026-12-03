# pptx-report-generator

통계표를 올리고 비교하고 싶은 내용을 적으면 **차트와 발표자 노트가 담긴 한국어 PowerPoint 보고서**를 만드는 웹 애플리케이션입니다. AI가 주제에 맞는 데이터와 슬라이드 구성을 고르면, 코드가 원본 값으로 수치와 차트를 채웁니다.

내려받은 보고서에서 텍스트·표 셀·도형을 수정할 수 있습니다. PowerPoint에서 차트를 선택하고 **데이터 편집**으로 값을 바꾸면 그래프에도 반영됩니다.

[1인 가구 보고서 열기 (.pptx)](examples/households/report.pptx) · [GDP 보고서 열기 (.pptx)](examples/gdp/report.pptx) · [Docker로 실행하기](#빠른-실행-docker)

## 목차

- [결과 화면](#결과-화면)
- [빠른 실행 (Docker)](#빠른-실행-docker)
- [Pretendard 글꼴 설치](#pretendard-글꼴-설치)
- [로컬 개발 실행](#로컬-개발-실행)
- [사용 방법](#사용-방법)
- [지원 모델](#지원-모델)
- [처리 흐름](#처리-흐름)
- [숫자 정확성을 지키는 방법](#숫자-정확성을-지키는-방법)
- [예시](#예시)
- [테스트](#테스트)
- [프로젝트 구조](#프로젝트-구조)
- [설계 문서](#설계-문서)
- [알려진 한계](#알려진-한계)

## 결과 화면

2015~2024년 한국의 1인 가구 비중 추이와 2024년 17개 시도의 차이를 6장으로 정리한 예시입니다. 생성에 사용한 모델은 Claude Sonnet 5.5입니다.

| 입력 | 진행 | 완료 |
|---|---|---|
| <img src="docs/screenshots/01-input.png" width="280" alt="입력 화면"> | <img src="docs/screenshots/02-progress.png" width="280" alt="진행 화면"> | <img src="docs/screenshots/03-done.png" width="280" alt="완료 화면"> |

진행 중에는 단계별 상태와 함께 **구조 미리보기**(파일을 어떻게 읽었는지)와 **고른 데이터**(비교 대상과 고른 이유)가 나옵니다. 틀린 점이 보이면 중단하고 입력을 고쳐 다시 만들 수 있습니다.

완성된 보고서를 PowerPoint에서 열면 다음과 같습니다.

| | |
|---|---|
| <img src="docs/screenshots/slide-1.png" width="420" alt="1 표지"> | <img src="docs/screenshots/slide-2.png" width="420" alt="2 요약"> |
| <img src="docs/screenshots/slide-3.png" width="420" alt="3 목차"> | <img src="docs/screenshots/slide-4.png" width="420" alt="4 전국 추이 차트"> |
| <img src="docs/screenshots/slide-5.png" width="420" alt="5 시도별 비교 차트"> | <img src="docs/screenshots/slide-6.png" width="420" alt="6 시사점"> |

## 빠른 실행 (Docker)

필요한 것: Docker, OpenAI 또는 Anthropic API 키 (하나만 있어도 됩니다)

```sh
cp .env.example .env   # ANTHROPIC_API_KEY, OPENAI_API_KEY 중 가진 키를 적는다
docker compose up --build
```

브라우저에서 http://localhost:3100 을 엽니다.

- 3100 포트를 이미 쓰고 있으면 `.env`에 `APP_PORT=다른번호`를 적습니다.
- 키가 없어도 화면은 뜨지만 고를 모델이 없어 생성할 수 없습니다.
- `.env`는 이미지에 들어가지 않고 실행할 때만 읽습니다. 컨테이너는 root가 아닌 사용자로 실행됩니다.

## Pretendard 글꼴 설치

슬라이드의 한글 글꼴은 **Pretendard**입니다. PPTX를 열 PC에 설치하면 원래 줄바꿈과 글자 폭으로 볼 수 있습니다. 글꼴이 없으면 PowerPoint가 대체 글꼴을 사용합니다.

글꼴 파일은 저장소의 [`assets/fonts/`](assets/fonts)에 있습니다 (SIL Open Font License, [`LICENSE.txt`](assets/fonts/LICENSE.txt)).

- **Windows:** `Pretendard-Regular.otf`와 `Pretendard-Bold.otf`를 각각 더블클릭하고 **설치**를 누릅니다.
- **macOS:** 두 파일을 더블클릭해 서체 관리자에서 **서체 설치**를 누릅니다.

설치한 뒤에는 PowerPoint를 다시 엽니다. 숫자에 쓰는 Cambria는 Office 기본 글꼴이라 따로 설치하지 않아도 됩니다.

## 로컬 개발 실행

필요한 것: Node.js 26

```sh
npm install
cp .env.example .env   # API 키 입력
npm run dev
```

http://localhost:3000 을 엽니다.

## 사용 방법

1. **모델**을 고릅니다. API 키가 등록된 회사의 모델만 목록에 나옵니다.
2. **주제**를 입력합니다 (1000자까지). 기간, 비교 대상, 원하는 차트, 장수를 적을 수 있습니다. 장수를 지정하면 그 수에 맞추고, 생략하면 표지 포함 6장을 기본으로 구성합니다.
3. **데이터 파일**을 올리고 파일마다 **출처**를 적습니다. 출처는 슬라이드 하단에 그대로 들어갑니다.
   - 형식: XLSX, XLS, CSV, TXT (KOSIS 등에서 내려받은 통계표)
   - 제한: 파일 하나 10MB, 최대 5개, 합계 20MB, 파일당 시트 10개, 전체 10만 행
4. 필요하면 **대상 독자**를 적습니다 (선택).
5. **보고서 만들기**를 누르면 끝까지 자동으로 진행되고, 완료되면 PPTX를 내려받습니다.

이럴 때는 만들지 않고 이유를 보여 줍니다.

- 출처가 없거나 형식·크기 제한을 넘는 입력
- 주제가 요구하는 데이터가 파일에 없는 경우 (예: 파일에 없는 연도, 지역)
- 구성안이 검증을 3번 시도 안에 통과하지 못한 경우 (어떤 항목이 걸렸는지 함께 보여 줌)
- 모델 호출 실패 (키·연결 확인 또는 다른 모델 선택 안내)

다운로드 링크는 생성 후 **1시간** 동안 유효합니다. API 키는 서버에서만 사용합니다.

## 지원 모델

| 회사 | 모델 |
|---|---|
| Anthropic | Claude Fable 5.2, Claude Opus 5.5, **Claude Sonnet 5.5 (기본)**, Claude Haiku 5.5 |
| OpenAI | GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Terra, GPT-6 Luna |

OpenAI 키만 등록하면 GPT-6.2 Sol이 기본으로 선택됩니다. [모델 설정](src/lib/llm/models.ts)

## 처리 흐름

```
입력 (주제 + 데이터 파일 + 출처 + 옵션)        ※ 단계마다 진행 상황을 화면에 실시간으로 보낸다 (SSE)
  ▼ ① 읽기 .............. 코드      입력을 검사하고 파일을 셀 그대로 읽는다
  ▼ ② 구조 파악·정리 .... LLM+코드  LLM이 표 읽는 법을 설명하고, 코드가 파일 전체를 정리·확인한다
  ▼ ③ 데이터 선택 ....... LLM+코드  LLM이 주제에 맞는 데이터를 고르고, 코드가 값·개수·합계로 확인한다
  ▼ ④ 계산 .............. 코드      고른 데이터로 근거 값(fact)을 계산한다
  ▼ ⑤ 구성안 생성 ....... LLM       슬라이드 구성, 문장, 차트 지정, 발표자 노트 (숫자 자리에는 근거 번호)
  ▼ ⑥ 검증 .............. 코드      규칙을 확인하고, 실패하면 ⑤를 다시 받고, 통과하면 숫자를 채운다
  ▼ ⑦ 렌더링 ............ 코드      편집 가능한 PPTX를 만든다 (차트 값은 고른 데이터에서)
출력 (PPTX)
```

파일 모양이 달라도 ②가 끝나면 항상 같은 모양의 정리된 표가 되므로, ③부터는 파일 형식을 몰라도 됩니다. LLM을 부르는 단계(②③⑤)는 검증에 걸리면 무엇이 틀렸는지 알려 주고 다시 받으며, 첫 호출을 포함해 최대 3번 시도합니다.

## 숫자 정확성을 지키는 방법

- **숫자는 코드가 계산합니다.** 시작값·최신값, 변화량·증감률, 순위, 1위와 다음 순위의 차이, 전국 등 기준값과의 차이, 연속 구간별 추세를 데이터 모양에 따라 계산합니다. LLM은 문장에 숫자 대신 `{fact:id}` 같은 근거 번호를 쓰고, 검증을 통과하면 코드가 표기 값(`36.1%`, `+8.9%p`)으로 바꿉니다.
- **고른 데이터를 숫자로 확인합니다.** 고른 줄에 값이 다 있는지, 겹치지 않는지, 요청한 개수와 맞는지, 합계 줄과 더한 값이 맞는지 봅니다.
- **추세는 구간별로 검증합니다.** 예를 들어 "매년 상승"이라고 쓰려면 모든 연속 구간에서 값이 오른 근거가 있어야 합니다. 중간에 하락한 해가 있으면 구성안을 다시 요청합니다.
- **채운 뒤에도 다시 봅니다.** 근거가 아닌 수치, 증감 방향이 실제와 반대인 문장, 요청한 차트·질문·장수 누락, 같은 내용 반복, 칸을 넘는 글자를 검사합니다.
- **차트에는 원본 값을 담습니다.** 구성안이 지정한 데이터 묶음과 항목에서 차트 값을 읽어 PPTX에 포함합니다.

## 예시

[`examples/`](examples)에 두 보고서의 입력과 결과가 있습니다. 두 보고서 모두 Claude Sonnet 5.5로 만들었습니다.

| 예시 | 입력 | 결과 |
|---|---|---|
| 한국 1인 가구 비중 (2015~2024년 추이, 2024년 17개 시도 비교) | [주제](examples/households/topic.txt) · [XLSX](examples/households/households.xlsx) · [출처](examples/households/sources.json) | [6장 PPTX](examples/households/report.pptx) |
| 한국·미국·일본 명목 GDP (2020~2024년) | [주제](examples/gdp/topic.txt) · [CSV](examples/gdp/gdp.csv) · [출처](examples/gdp/sources.json) | [5장 PPTX](examples/gdp/report.pptx) |

원자료에서 확인할 답과 다시 만드는 방법은 [`examples/README.md`](examples/README.md)에 있습니다. 두 예시는 파일 형식(XLSX·CSV), 항목 이름, 단위(%·백만달러), 장수가 서로 다릅니다.

## 테스트

```sh
npm test           # 자동 테스트 (LLM 호출 없음)
npm run test:e2e   # 실제 모델로 처음부터 PPTX까지 생성 (API 키 필요)
```

자동 테스트는 데이터 처리와 숫자 검증부터 PPTX 차트와 내장 엑셀 값의 일치까지 확인합니다. 실제 모델 테스트는 1인 가구와 GDP 보고서를 생성하고, 원본에 없는 연도를 요청했을 때 중단하는지도 확인합니다. `E2E_MODEL`로 모델을 고르고 `E2E_OUT_DIR`로 결과를 저장할 수 있습니다.

2026-12-03 실행 기록에서는 자동 테스트 234개가 통과했습니다. 실제 모델 8개 중 7개는 세 시나리오를 모두 통과했고, Claude Haiku 5.5는 GDP 보고서의 문장 검증에서 멈췄습니다. [모델별 결과와 테스트 범위](docs/plan/test-plan.md)

## 프로젝트 구조

```
src/
  app/                  Next.js 화면과 API (생성 /api/generate, 다운로드 /api/download/[id], 모델 목록 /api/models)
  components/           입력 폼, 진행 단계, 구조·데이터 미리보기, 완료 화면
  lib/
    read/               ① 입력 검사와 파일 읽기 (XLSX·XLS·CSV·TXT)
    structure/          ② 표 구조 설명 받기, 정리된 표 만들기, 여러 시트 합치기
    selection/          ③ 데이터 선택 받기와 확인
    facts/              ④ 근거 값 계산과 표기
    plan/               ⑤ 구성안 받기 (프롬프트, 형식)
    validation/         ⑥ 구성안 검증, 숫자 채우기, 글자 폭 검사
    render/             ⑦ PPTX 렌더링 (슬라이드 종류별, 차트, 테마)
    llm/                모델 목록과 키 확인
    pipeline.ts         ①~⑦을 순서대로 실행
    result-store.ts     생성된 PPTX 임시 보관 (1시간)
assets/                 표지 배경 이미지, Pretendard 글꼴
examples/               예시 입력과 결과 PPTX
scripts/                단계별로 따로 돌려 보는 명령 (npm run generate:example 등)
tests/                  자동 테스트, 실제 모델 시험(e2e), 시험용 데이터
docs/                   설계서, 단계별 계획, 화면 시안, README 캡처
```

기술 스택: Next.js 16, TypeScript, PptxGenJS (PPTX), Vercel AI SDK (OpenAI·Anthropic), zod (LLM 응답 형식), SheetJS·Papa Parse (파일 읽기)

## 설계 문서

- 데이터 처리, 숫자 검증, 슬라이드 구성과 오류 처리 원칙은 [설계서](docs/design.md)에 정리했습니다.
- [`docs/plan/`](docs/plan): 단계별 구현 계획과 확인 결과. 무엇을 왜 그렇게 정했는지, 어떤 대안을 버렸는지 적었습니다.
  - [구조 파악](docs/plan/structure-plan.md) · [데이터 선택](docs/plan/selection-plan.md) · [근거 값 계산](docs/plan/facts-plan.md) · [구성안과 검증](docs/plan/slide-plan.md) · [렌더러](docs/plan/renderer-plan.md) · [LLM 연결](docs/plan/llm-plan.md) · [웹 화면](docs/plan/web-plan.md) · [테스트](docs/plan/test-plan.md)
- [`docs/화면-시안.html`](docs/화면-시안.html): 웹 화면 시안

## 알려진 한계

- **차트 편집 환경.** PowerPoint와 한쇼 2024에서 차트 값을 수정할 수 있습니다. Google 슬라이드로 가져온 예시에서는 차트가 이미지로 변환되어 값을 편집할 수 없었습니다.
- **문장 검증.** “증가율을 살펴봅니다”처럼 지표 이름만 언급한 안내도 근거가 필요한 주장으로 판정되어 생성이 멈출 수 있습니다. 반대로 낱말 검사만으로는 해석이 틀린 문장을 모두 찾기 어렵습니다.
- **비교 대상 선택.** 모델이 비교 범위와 합계 행을 함께 잘못 고르면 수치 검산을 통과할 수 있습니다. 생성 중 **고른 데이터**에서 어떤 대상을 선택했는지 확인할 수 있습니다.
