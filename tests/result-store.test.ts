import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

import { loadResult, removeResult, RESULT_TTL_MS, saveResult } from "@/lib/result-store";

// 결과 보관 (설계서 8장): 결과 파일만 임시로 두고 보관 시간이 지나면 지운다. 받은 id는 만든 모양일 때만 경로에 쓴다

// result-store.ts와 같은 폴더. 만료를 시험하려고 파일 시각을 직접 바꾼다
const STORE_DIR = path.join(tmpdir(), "pptx-report-generator");
const fileOf = (id: string) => path.join(STORE_DIR, `${id}.pptx`);
const expire = (file: string) => {
  const past = new Date(Date.now() - RESULT_TTL_MS - 60_000);
  return utimes(file, past, past);
};

describe("result-store", () => {
  test("저장한 파일을 id로 읽고, 지우면 더는 읽지 못한다", async () => {
    const pptx = Buffer.from("PK 테스트");
    const { id, expiresAt } = await saveResult(pptx);
    assert.match(id, /^[0-9a-f-]{36}$/);
    const ttl = new Date(expiresAt).getTime() - Date.now();
    assert.ok(ttl > RESULT_TTL_MS - 5_000 && ttl <= RESULT_TTL_MS);
    assert.deepEqual(await loadResult(id), pptx);
    await removeResult(id);
    assert.equal(await loadResult(id), null);
  });

  test("보관 시간이 지난 파일은 없는 것으로 보고 지운다", async () => {
    const { id } = await saveResult(Buffer.from("x"));
    await expire(fileOf(id));
    assert.equal(await loadResult(id), null);
    assert.equal(existsSync(fileOf(id)), false);
  });

  test("새 결과를 저장할 때 보관 시간이 지난 다른 파일을 지운다", async () => {
    await mkdir(STORE_DIR, { recursive: true });
    const old = path.join(STORE_DIR, "00000000-0000-4000-8000-00000000dead.pptx");
    await writeFile(old, "x");
    await expire(old);
    const { id } = await saveResult(Buffer.from("y"));
    assert.equal(existsSync(old), false);
    await removeResult(id);
  });

  test("만든 모양(UUID)이 아닌 id는 경로에 쓰지 않는다", async () => {
    await mkdir(STORE_DIR, { recursive: true });
    const outside = path.join(tmpdir(), "result-store-outside.pptx");
    await writeFile(outside, "밖의 파일");
    for (const id of ["../result-store-outside", "..\\result-store-outside", "", "ABC"]) {
      assert.equal(await loadResult(id), null);
      await removeResult(id);
    }
    assert.equal(existsSync(outside), true, "폴더 밖 파일을 지우면 안 됨");
    await rm(outside, { force: true });
  });
});
