import type { RawFile, RawSheet } from "@/lib/read/types";

// 설계서 4.2: 시트마다 앞부분 몇십 행, 끝부분 몇 행, 병합 셀 정보를 보낸다.
// 수치를 옮기는 일이 아니라 읽는 법을 설명하는 일이라 일부만 보내도 된다.
const HEAD_ROWS = 30;
const TAIL_ROWS = 5;
// 칸 글자는 자르지 않는다. 모델은 헤더·항목 이름을 원문 그대로 label에 돌려줘야 하는데,
// 이 시점에는 어느 칸이 헤더인지 모르고, 단위·산식이 긴 헤더 끝에 붙어 있을 수 있다

/** 구조 파악 LLM에 주는 지시문 */
export const STRUCTURE_INSTRUCTIONS = `당신은 통계표의 구조를 설명하는 역할입니다.
사용자가 올린 표 파일의 일부를 보고, 코드가 파일 전체를 정리할 수 있도록 "표를 읽는 법"을 정해진 JSON으로 답합니다.
숫자를 옮겨 적거나 계산하지 마세요. 위치(행·열 번호), 이름, 단위, 집계 방식만 답합니다.

## 추측하지 않기 (가장 중요)
- 받은 칸에 적힌 글자를 근거로만 답합니다. 통계에 대한 일반 지식, 항목 이름의 뜻, "보통 그렇다"는 짐작으로 채우지 않습니다.
- 단위: 헤더·제목·주석 칸이나 값 칸의 숫자 뒤에 단위가 글자로 적혀 있을 때만 씁니다. 항목 이름에서 짐작하지 않습니다
  (예: 이름이 "가구 수"라도 단위가 적혀 있지 않으면 null).
- 비율(ratio): 헤더·주석에 산식이 적혀 있거나(예: "A÷B×100"), 분자·분모가 무엇인지 글자로 확인될 때만 ratio로 합니다.
  확인되지 않으면 other로 합니다. multiplier도 산식이나 단위(%)로 확인되는 값만 씁니다.
- 생략된 행(앞부분과 끝부분 사이)의 내용을 짐작해서 적지 않습니다.
- 근거가 없는 칸은 null(또는 other, 빈 배열)로 둡니다. 코드가 확인해서 부족한 것을 사용자에게 알립니다.

## 입력 형식
- 행 번호는 r0부터, 열 번호는 c0부터 셉니다. 답에 쓰는 행·열 번호도 같은 번호입니다.
- 각 행에는 비어 있지 않은 칸만 적습니다. 적히지 않은 열은 빈 칸입니다.
- 칸의 글자는 JSON 문자열로 적습니다. 앞쪽 공백(들여쓰기)도 그대로 보입니다.

## 답하는 법
- sheets: 받은 모든 파일의 모든 시트를 하나씩 적습니다. file과 sheet는 받은 이름을 그대로 씁니다.
- kind: 값이 든 통계표는 data, 통계표명·출처·주석 같은 설명만 있으면 meta, 비었으면 empty. data가 아니면 layout은 null입니다.
- headerRows: 헤더 행 번호들. dataStartRow: 첫 데이터 행. dataEndRow: 마지막 데이터 행(아래에 주석 줄이 있으면 그 앞 행, 시트 끝까지면 null).
- categories: 분류가 든 열을 상위에서 하위 순서로. 한 열 안에서 앞 공백(들여쓰기)으로 상위·하위를 나타내는 표는 그 열 하나만 적습니다.
  빈 칸과 들여쓰기는 코드가 처리하므로 따로 답하지 않습니다.
  열에 줄마다 나열된 이름(지역, 국가, 품목, 연령 등)은 열 이름에 "항목"이라는 말이 들어 있어도 분류입니다.
  분류가 없는 표(예: 연도와 값 열만 있는 표)는 categories를 빈 배열 []로 둡니다. 시점 열은 분류로 넣지 않습니다.
- period(시점): 헤더 행에 있으면 where=header와 row, 열에 있으면 where=column과 column, 없으면 where=none.
  frequency는 year, half, quarter, month 중 하나이고 해당이 없으면 other.
- item(항목): 항목은 단위가 붙는 측정값의 종류입니다(예: 1인가구비율(%), 가구 수, 인구). 항목은 헤더 행에서만 읽습니다.
  헤더 행에 항목 이름이 있으면 where=header와 row.
  헤더에 항목 이름이 없고 값이 한 종류뿐이면 where=none, onlyItem에 그 항목의 label(통계표명·제목 칸에 적힌 글자).
- valueStartCol, valueEndCol: 값이 든 열의 범위. 값이 한 열뿐이면 둘이 같습니다.
- unitColumn: 줄마다 단위가 적힌 열(예: 헤더가 "단위"인 열)이 있으면 그 열 번호, 없으면 null. 그 열의 단위는 코드가 줄마다 읽습니다.
- 헤더에서 병합으로 오른쪽 칸이 비어 있으면 왼쪽 칸의 이름을 이어 받는 것으로 코드가 처리합니다.
- items: 표에 나오는 항목을 모두 적습니다.
  - label: 헤더에 적힌 글자를 공백·기호까지 그대로. 항목이 하나뿐인 표는 onlyItem과 같은 글자.
  - name: 보고서에 쓸 짧은 이름. 단위, 산식, 기호 표시는 뺍니다.
  - unit: 단위(예: %, 가구, 명, 원, 천 명). 그 시트의 헤더·제목 칸과 같은 파일의 주석·메타 시트에서 찾고, 없으면 null.
    다른 파일에서 가져오지 않습니다. 같은 이름의 항목이 다른 파일에 있으면 코드가 맞춰 봅니다.
    값 칸의 숫자 뒤에 단위가 붙어 있으면(예: "12.3 (cubic meters)") 그 글자를 괄호 없이 그대로 적습니다.
  - aggregation: 더할 수 있는 값(수, 금액)은 additive.
    표에 있는 다른 두 항목으로 계산되는 비율은 ratio이고 numerator, denominator에 그 항목의 name, multiplier에 곱하는 수(백분율이면 100, 그대로면 1).
    분자·분모가 표에 없는 비율, 평균, 지수는 other.
- 값 칸의 결측 기호(예: "-", "X")와 숫자 뒤 표시(예: 잠정치 "p")는 코드가 처리하므로 답하지 않습니다.`;

/** 시트 내용을 LLM에 보낼 글로 바꾼다 (앞부분·끝부분·병합 정보) */
export function buildStructurePrompt(files: RawFile[]): string {
  const parts = files.flatMap((file) => file.sheets.map((sheet) => describeSheet(file.name, sheet)));
  return `다음 파일들의 모든 시트에 대해 구조를 설명하세요.\n\n${parts.join("\n\n")}`;
}

function describeSheet(fileName: string, sheet: RawSheet): string {
  const rowCount = sheet.rows.length;
  const colCount = Math.max(0, ...sheet.rows.map((r) => r.length));
  const lines = [`### 파일 ${JSON.stringify(fileName)} / 시트 ${JSON.stringify(sheet.name)} (${rowCount}행 × ${colCount}열)`];
  if (sheet.merges.length > 0) {
    const merges = sheet.merges.map((m) => `r${m.startRow}c${m.startCol}~r${m.endRow}c${m.endCol}`);
    lines.push(`병합: ${merges.join(", ")}`);
  }
  if (rowCount === 0) {
    lines.push("(빈 시트)");
    return lines.join("\n");
  }
  const head = Math.min(rowCount, HEAD_ROWS);
  for (let r = 0; r < head; r += 1) lines.push(describeRow(sheet.rows[r], r));
  const tailStart = Math.max(head, rowCount - TAIL_ROWS);
  if (tailStart > head) lines.push(`… (r${head}~r${tailStart - 1} 생략) …`);
  for (let r = tailStart; r < rowCount; r += 1) lines.push(describeRow(sheet.rows[r], r));
  return lines.join("\n");
}

function describeRow(row: string[], r: number): string {
  const cells = row
    .map((cell, c) => ({ cell, c }))
    .filter(({ cell }) => cell !== "")
    .map(({ cell, c }) => `c${c}=${JSON.stringify(cell)}`);
  return `r${r}: ${cells.length > 0 ? cells.join(" | ") : "(빈 행)"}`;
}

/** 확인에 걸렸을 때 다시 보내는 글 (설계서 4.2: 맞지 않는 곳을 보여 주고 다시 설명을 받는다) */
export function buildFeedbackPrompt(issues: string[]): string {
  return `위 구조 설명을 실제 파일 전체에 적용했더니 다음 문제가 있었습니다.\n${issues
    .map((issue) => `- ${issue}`)
    .join("\n")}\n\n문제를 고친 구조 설명 전체를 다시 답하세요.`;
}
