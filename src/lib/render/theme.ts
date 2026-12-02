// 설계서 7장 디자인 기준. 치수는 기준 PPT에서 잰 값이다 (인치, pt).

/** 색상 (설계서 7.3) */
export const COLORS = {
  background: "0E1116",
  card: "1A1F26",
  line: "2A2F36",
  text: "E8E6E1",
  sub: "C9C5BE",
  muted: "8A857E",
  faint: "5C5852",
  accent: "E63946",
  accent2: "F4A261",
} as const;

/** 차트에서 강조하지 않는 항목에 쓰는 회색 계열 (밝은 것부터) */
export const CHART_GRAYS = ["C9C5BE", "8A857E", "5C5852", "3E434A", "2A2F36"] as const;

/** 글꼴 (설계서 7.4): 한글은 Pretendard, 큰 숫자·로마 숫자·쪽 번호는 Cambria */
export const FONTS = {
  body: "Pretendard",
  number: "Cambria",
} as const;

/** 슬라이드 크기: 와이드 13.33 × 7.5인치 (설계서 7.5) */
export const SLIDE = { width: 13.333, height: 7.5 } as const;

/** 좌우 여백과 본문 폭 */
export const MARGIN_X = 0.62;
export const CONTENT_W = 12.08;

/** 공통 틀 위치 (기준 PPT 2~8쪽) */
export const FRAME = {
  header: { x: 0.61, y: 0.49, w: 8, h: 0.18, size: 8.25 },
  headerRule: { x: 0.63, y: 0.75, w: 1.46 },
  title: { x: 0.6, y: 1.0, w: 12.1, h: 0.47, size: 21 },
  subtitle: { x: 0.61, y: 1.46, w: 12.1, h: 0.23, size: 10.5 },
  bottomRule: { x: 0.63, y: 7.08, w: CONTENT_W },
  footer: { x: 0.61, y: 7.2, w: 10.5, h: 0.17, size: 7.5 },
  page: { x: 11.87, y: 7.2, w: 0.84, h: 0.17, size: 7.5 },
} as const;

/** 본문 영역 (부제 아래부터 하단 선 위까지) */
export const BODY = { top: 1.98, bottom: 6.9 } as const;

/** 가는 선 두께 (인치). 기준 PPT의 구분선은 높이 0.01인치 사각형이다 */
export const RULE = 0.01;
