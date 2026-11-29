export const XIANGQI_CLOUD_PATH = "/api/xiangqi-cloud";

export const fetchXiangqiCloud = async (
  fen: string | null | undefined,
  action = "queryall",
): Promise<Response> => {
  const headers = { "Content-Type": "text/plain; charset=utf-8" };
  if (action !== "queryall" && action !== "querypv") {
    return new Response("Invalid action", { status: 400, headers });
  }
  if (
    !fen ||
    !/^(?:[rnbakcpRNBAKCP1-9]+\/){9}[rnbakcpRNBAKCP1-9]+ [wb]$/.test(fen) ||
    fen.length > 105
  ) {
    return new Response("Invalid position", { status: 400, headers });
  }
  try {
    const url = new URL("https://chessdb.cn/chessdb.php");
    url.search = new URLSearchParams({ action, board: fen, learn: "0" }).toString();
    const result = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!result.ok) throw new Error(`ChessDB returned ${result.status}`);
    const body = await result.text();
    return new Response(body, {
      headers: { ...headers, "Cache-Control": "public, max-age=60, stale-while-revalidate=300" },
    });
  } catch {
    return new Response("ChessDB unavailable", { status: 502, headers });
  }
};
