import { expect, test } from "@playwright/test";

const openingMoves = [
  "c0e2",
  "g0e2",
  "b2f2",
  "h2d2",
  "h2e2",
  "b2e2",
  "b0c2",
  "h0g2",
  "a3a4",
  "c3c4",
  "e3e4",
  "g3g4",
  "i3i4",
];

test("shows a batch of scored Xiangqi moves with optional ChessDB continuations", async ({
  page,
}) => {
  await page.route("**/engines/pikafish-0.1.0/worker.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "Cross-Origin-Embedder-Policy": "require-corp" },
      body: `
        let count = 1;
        const send = (line) => postMessage({ type: "line", line });
        onmessage = ({ data: { type, command } }) => {
          if (type === "init") postMessage({ type: "ready" });
          else if (command === "uci") send("uciok");
          else if (command === "isready") send("readyok");
          else if (command.startsWith("setoption name MultiPV value ")) count = Number(command.split(" ").at(-1));
          else if (command.includes(" searchmoves ")) {
            const moves = command.split(" searchmoves ")[1].split(" ").slice(0, count);
            moves.forEach((move, i) => send("info depth 10 multipv " + (i + 1) + " score cp 123 pv " + move));
            send("bestmove " + moves[0]);
          }
        };
      `,
    }),
  );
  await page.route("**/api/xiangqi-cloud?*", (route) => {
    const { searchParams } = new URL(route.request().url());
    return route.fulfill({
      contentType: "text/plain",
      body:
        searchParams.get("action") === "querypv"
          ? "score:2,depth:39,pv:c0e2|h7f7|h2f2|h9g7\0"
          : openingMoves.map((move) => `move:${move},score:50,rank:2`).join("|"),
    });
  });
  await page.goto("/analysis/xiangqi");

  const analysis = page.getByRole("region", { name: "Move evaluations" });
  const rows = analysis.getByRole("listitem");
  await expect(rows.first().getByRole("button")).toHaveCount(3);
  await expect(
    analysis.getByRole("link", { name: "Open this position on ChessDB" }),
  ).toHaveAttribute(
    "href",
    "https://chessdb.cn/query_en/?rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR%20w",
  );

  await analysis.getByRole("button", { name: "Engine settings" }).click();
  await page.getByRole("checkbox", { name: "Show follow-up moves" }).uncheck();
  await page.getByRole("slider", { name: "Multiple lines" }).press("End");
  await expect(rows).toHaveCount(12);
  await expect(rows.getByRole("button")).toHaveCount(12);
  await expect(rows.nth(4)).toHaveAccessibleName(/Evaluation \+0\.5/);
  await expect(rows.nth(5)).toHaveAccessibleName(/Evaluation \+1\.2/);

  await page.keyboard.press("Escape");
  const board = page.getByRole("group", { name: "Xiangqi board" });
  await board.getByRole("button", { name: "c1 red elephant" }).click();
  await board.getByRole("button", { name: "e3", exact: true }).click();
  const movedPiece = board.getByRole("button", { name: "e3 red elephant" });
  await expect(movedPiece).toBeFocused();
  await expect(board.getByRole("button", { name: "c1", exact: true })).toHaveAttribute(
    "data-last",
    "from",
  );
  await expect(movedPiece).toHaveAttribute("data-last", "to");
  await expect
    .poll(() => movedPiece.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await page.keyboard.press("ArrowUp");
  await expect(board.getByRole("button", { name: "e3", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(board.getByRole("button", { name: "e3 red elephant" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(board.getByRole("button", { name: "e3", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(board.getByRole("button", { name: "e3 red elephant" })).toBeFocused();
  await page.keyboard.press("Shift+ArrowUp");
  await expect(board.getByRole("button", { name: "e4 red pawn" })).toBeFocused();

  await page.keyboard.press("Home");
  await board.getByRole("button", { name: "e4 red pawn" }).click();
  await board.getByRole("button", { name: "e5", exact: true }).click();
  await expect(board.getByRole("button", { name: "e5 red pawn" })).toBeVisible();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(board.getByRole("button", { name: "e5 red pawn" })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(board.getByRole("button", { name: "e3 red elephant" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(board).toBeInViewport({ ratio: 1 });
});
