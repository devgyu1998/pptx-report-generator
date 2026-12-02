import type { DataLayout } from "./schema";

type Frequency = DataLayout["period"]["frequency"];

/**
 * 시점 이름 뒤에 띄어 붙은 표시(예: "2026/10 p)")를 뗀다 (설계서 4.2). 뗀 표시는 그 시점의 값에 기록한다.
 * 띄어 쓰지 않은 글자("2020년", "2026년 10월")는 시점 이름의 일부로 둔다
 */
export function splitPeriodMarker(label: string, frequency: Frequency): { period: string; marker: string | null } {
  const text = label.trim();
  const end = frequency === "other" ? null : periodMatch(text, frequency)?.end;
  if (end === undefined || end === null) return { period: text, marker: null };
  const rest = text.slice(end);
  if (!/^\s/.test(rest) || rest.trim() === "") return { period: text, marker: null };
  return { period: text.slice(0, end).trim(), marker: rest.trim() };
}

/**
 * 시점 순서를 주기에 맞게 정한다 (설계서 4.2). 주기가 other면 나온 순서를 쓴다.
 * 주기대로 읽지 못한 시점이 있으면 순서를 바꾸지 않고 그 시점들을 failed로 돌려준다
 */
export function orderPeriods(labels: string[], frequency: Frequency): { ordered: string[]; failed: string[] } {
  if (frequency === "other" || labels.length <= 1) return { ordered: labels, failed: [] };
  const keyed = labels.map((label) => ({ label, key: periodMatch(label, frequency)?.key ?? null }));
  const failed = keyed.filter((k) => k.key === null).map((k) => k.label);
  if (failed.length > 0) return { ordered: labels, failed };
  return { ordered: keyed.sort((a, b) => (a.key as number) - (b.key as number)).map((k) => k.label), failed: [] };
}

/** 시점 이름(띄어 붙은 표시는 뗀 뒤)을 주기대로 읽을 수 있는지. 주기가 other면 판별할 수 없어 false */
export function isPeriodLabel(label: string, frequency: Frequency): boolean {
  if (frequency === "other") return false;
  return periodMatch(splitPeriodMarker(label, frequency).period, frequency) !== null;
}

/** 시점 이름을 주기에 맞게 읽어 순서 값(key)과 읽은 부분이 끝나는 위치(end)를 낸다. 읽지 못하면 null */
function periodMatch(label: string, frequency: Frequency): { key: number; end: number } | null {
  const year = label.match(/(\d{4})/);
  if (!year) return null;
  const y = Number(year[1]) * 100;
  const yearEnd = (year.index ?? 0) + 4;
  const rest = label.slice(yearEnd);
  const after = (m: RegExpMatchArray) => yearEnd + (m.index ?? 0) + m[0].length;
  if (frequency === "year") return { key: y, end: yearEnd };
  if (frequency === "half") {
    const h2 = rest.match(/하반기|2\s*반기|H2|2\/2/i);
    if (h2) return { key: y + 2, end: after(h2) };
    const h1 = rest.match(/상반기|1\s*반기|H1|1\/2/i);
    return h1 ? { key: y + 1, end: after(h1) } : null;
  }
  if (frequency === "quarter") {
    const q = rest.match(/([1-4])\s*\/\s*4|([1-4])\s*분기|Q\s*([1-4])/i);
    return q ? { key: y + Number(q[1] ?? q[2] ?? q[3]), end: after(q) } : null;
  }
  if (frequency === "month") {
    const m = rest.match(/^\D{0,3}(\d{1,2})/);
    const month = m ? Number(m[1]) : NaN;
    return m && month >= 1 && month <= 12 ? { key: y + month, end: after(m) } : null;
  }
  return null;
}
