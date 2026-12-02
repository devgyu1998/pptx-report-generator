import path from "node:path";

import type JSZip from "jszip";

// 한쇼 2024에서 PptxGenJS 4.0.1 결과를 열어 확인한 두 문제를 파일을 쓴 뒤에 바로잡는다.
// 1) 연결 정보(.rels)의 절대 경로("/ppt/charts/chart1.xml")를 한쇼가 따라가지 못해 차트가 빈 슬라이드가 된다.
// 2) 노트 마스터가 슬라이드 마스터와 같은 테마를 함께 쓰면, 차트가 있을 때 한쇼가 손상된 문서로 본다.
// 두 가지 모두 PowerPoint가 저장하는 방식(상대 경로, 노트용 테마 분리)으로 맞추며, PowerPoint에서도 그대로 열린다.

const THEME_TYPE = "application/vnd.openxmlformats-officedocument.theme+xml";

/** 연결 정보 파일 경로에서 그 연결의 기준 폴더를 구한다. 예: ppt/slides/_rels/slide1.xml.rels → ppt/slides */
function relsBaseDir(relsPath: string): string {
  return path.posix.dirname(path.posix.dirname(relsPath));
}

/** 절대 경로 Target을 같은 파일을 가리키는 상대 경로로 바꾼다 */
async function makeTargetsRelative(zip: JSZip) {
  for (const name of Object.keys(zip.files)) {
    if (!name.endsWith(".rels") || zip.files[name].dir) continue;
    const xml = await zip.file(name)!.async("string");
    const base = relsBaseDir(name);
    const fixed = xml.replace(/<Relationship\b[^>]*>/g, (tag) => {
      if (/TargetMode="External"/.test(tag)) return tag;
      return tag.replace(/Target="\/([^"]+)"/, (_, target: string) => {
        return `Target="${path.posix.relative(base === "." ? "" : base, target)}"`;
      });
    });
    if (fixed !== xml) zip.file(name, fixed);
  }
}

/** 노트 마스터가 슬라이드 마스터와 같은 테마를 쓰면, 테마를 복사해 노트 마스터 전용으로 연결한다 */
async function separateNotesTheme(zip: JSZip) {
  const themeTarget = /Type="[^"]*\/relationships\/theme"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Type="[^"]*\/relationships\/theme"/;
  const themeOf = async (relsPath: string) => {
    const file = zip.file(relsPath);
    if (!file) return undefined;
    const m = (await file.async("string")).match(themeTarget);
    const target = m?.[1] ?? m?.[2];
    return target ? path.posix.join(relsBaseDir(relsPath), target) : undefined;
  };

  const slideMasterThemes = new Set<string>();
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slideMasters\/_rels\/.+\.rels$/.test(n))) {
    const theme = await themeOf(name);
    if (theme) slideMasterThemes.add(theme);
  }

  for (const relsPath of Object.keys(zip.files).filter((n) => /^ppt\/notesMasters\/_rels\/.+\.rels$/.test(n))) {
    const shared = await themeOf(relsPath);
    if (!shared || !slideMasterThemes.has(shared)) continue;

    let n = 1;
    while (zip.file(`ppt/theme/theme${n}.xml`)) n += 1;
    const newTheme = `ppt/theme/theme${n}.xml`;
    zip.file(newTheme, await zip.file(shared)!.async("nodebuffer"));

    const types = await zip.file("[Content_Types].xml")!.async("string");
    zip.file(
      "[Content_Types].xml",
      types.replace("</Types>", `<Override PartName="/${newTheme}" ContentType="${THEME_TYPE}"/></Types>`),
    );

    const relsXml = await zip.file(relsPath)!.async("string");
    const oldTarget = path.posix.relative(relsBaseDir(relsPath), shared);
    const newTarget = path.posix.relative(relsBaseDir(relsPath), newTheme);
    zip.file(relsPath, relsXml.replace(`Target="${oldTarget}"`, `Target="${newTarget}"`));
  }
}

/** PptxGenJS가 만든 PPTX를 한쇼에서도 차트까지 열리도록 고친다 */
export async function applyHancomCompat(zip: JSZip) {
  await makeTargetsRelative(zip);
  await separateNotesTheme(zip);
}
