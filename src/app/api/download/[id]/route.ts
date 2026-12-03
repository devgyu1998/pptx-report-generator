import { loadResult } from "@/lib/result-store";

/** 생성한 PPTX를 내려받는다. 없거나 보관 시간이 지났으면 404, 읽지 못하면 500 */
export async function GET(_request: Request, ctx: RouteContext<"/api/download/[id]">) {
  const { id } = await ctx.params;
  let pptx: Buffer | null;
  try {
    pptx = await loadResult(id);
  } catch (error) {
    // 원문에 서버 경로가 담길 수 있어 오류 이름만 남긴다
    console.error(`[download] 읽기 실패: ${error instanceof Error ? error.name : "unknown"}`);
    return Response.json({ message: "파일을 읽지 못했습니다. 잠시 뒤 다시 받아 보세요." }, { status: 500 });
  }
  // 만료돼 지워진 파일과 처음부터 없는 파일은 구별할 수 없어 '지났을 수 있다'고 안내한다
  if (!pptx) {
    return Response.json(
      { message: "파일을 찾을 수 없습니다. 보관 시간(1시간)이 지났을 수 있습니다. 같은 입력으로 다시 만들어 주세요." },
      { status: 404 },
    );
  }
  return new Response(new Uint8Array(pptx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": 'attachment; filename="output.pptx"',
      "Cache-Control": "no-store",
    },
  });
}
