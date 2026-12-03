import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** 결과 파일을 보관하는 시간 (설계서 8장: 서버는 결과 파일만 임시로 보관하고 일정 시간 뒤 지운다) */
export const RESULT_TTL_MS = 60 * 60 * 1000;

const STORE_DIR = path.join(tmpdir(), "pptx-report-generator");
// 받은 id를 그대로 파일 경로에 쓰므로, 만든 모양(UUID)이 아니면 받지 않는다
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 생성한 PPTX를 저장하고, 내려받을 때 쓸 id와 만료 시각을 돌려준다 */
export async function saveResult(pptx: Buffer): Promise<{ id: string; expiresAt: string }> {
  await removeExpired();
  await mkdir(STORE_DIR, { recursive: true });
  const id = randomUUID();
  await writeFile(filePath(id), pptx);
  return { id, expiresAt: new Date(Date.now() + RESULT_TTL_MS).toISOString() };
}

/** 저장된 PPTX를 읽는다. 없거나 보관 시간이 지났으면 null. 그 밖에 읽지 못하면 오류를 던진다 */
export async function loadResult(id: string): Promise<Buffer | null> {
  if (!ID_PATTERN.test(id)) return null;
  const file = filePath(id);
  try {
    const info = await stat(file);
    if (isExpired(info.mtimeMs)) {
      // 지우지 못해도 만료는 만료다. 남은 파일은 다음 저장 때 다시 지운다
      await rm(file, { force: true }).catch(() => {});
      return null;
    }
    return await readFile(file);
  } catch (error) {
    // 만료돼 지워졌거나 처음부터 없는 파일만 '없음'으로 본다. 권한·디스크 오류는 서버 문제로 올린다
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

/** 저장한 PPTX를 지운다. 저장 뒤 완료를 알리지 못했을 때 받을 사람이 없는 파일을 남기지 않으려고 쓴다 */
export async function removeResult(id: string): Promise<void> {
  if (!ID_PATTERN.test(id)) return;
  await rm(filePath(id), { force: true });
}

// 따로 도는 정리 작업을 두지 않고, 새 결과를 저장할 때 지난 파일을 지운다
async function removeExpired(): Promise<void> {
  let names: string[];
  try {
    names = await readdir(STORE_DIR);
  } catch {
    return;
  }
  await Promise.all(
    names.map(async (name) => {
      const file = path.join(STORE_DIR, name);
      try {
        if (isExpired((await stat(file)).mtimeMs)) await rm(file, { force: true });
      } catch {
        // 다른 요청이 먼저 지웠으면 그대로 둔다
      }
    }),
  );
}

function isExpired(savedAtMs: number): boolean {
  return Date.now() - savedAtMs > RESULT_TTL_MS;
}

function filePath(id: string): string {
  return path.join(STORE_DIR, `${id}.pptx`);
}
