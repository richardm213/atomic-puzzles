import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));

import { handler } from "../functions/puzzle-review";
import { createSiteSessionCookie } from "../lib/siteSession";

const authHeaders = (username = "seaside_tiramisu") => ({
  cookie: createSiteSessionCookie(username, {}).split(";")[0],
});

describe("puzzle-review function", () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    vi.stubEnv(
      "SITE_SESSION_SECRET",
      "test-session-secret-that-is-longer-than-thirty-two-characters",
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(["list", "preview"])("requires a signed session for %s", async (action) => {
    const response = await handler({
      httpMethod: "POST",
      body: JSON.stringify({ action }),
    });
    expect(response.statusCode).toBe(401);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("rejects invalid actions before contacting external services", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "delete" }),
    });
    expect(response.statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed review ids before contacting external services", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "approve", id: "4" }),
    });

    expect(response.statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([{ action: "list" }, { action: "reject", id: 4 }])(
    "restricts $action to the reviewer",
    async (input) => {
      const response = await handler({
        httpMethod: "POST",
        headers: authHeaders("someone_else"),
        body: JSON.stringify(input),
      });
      expect(response.statusCode).toBe(403);
      expect(mocks.createClient).not.toHaveBeenCalled();
    },
  );

  it("returns only starting positions for a signed-in player", async () => {
    const preview = { id: 7, fen: "8/8/8/8/8/5k2/8/6K1 b - - 0 1" };
    const idOrder = vi.fn(async () => ({
      data: [{ ...preview, solution: "hidden", explanation: "hidden", position_moves: ["f3e3"] }],
      error: null,
    }));
    const createdOrder = vi.fn(() => ({ order: idOrder }));
    const select = vi.fn(() => ({ order: createdOrder }));
    mocks.createClient.mockReturnValue({ from: vi.fn(() => ({ select })) });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders("someone_else"),
      body: JSON.stringify({ action: "preview" }),
    });

    expect(response.statusCode).toBe(200);
    expect(select).toHaveBeenCalledWith("id, fen");
    expect(JSON.parse(response.body)).toEqual({ puzzles: [preview] });
  });

  it("validates edits before opening a database connection", async () => {
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        action: "update",
        id: 4,
        fen: "bad fen",
        solution: "1. e4",
        explanation: "",
        author: "author",
      }),
    });
    expect(response.statusCode).toBe(400);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("loads the queue for the signed reviewer", async () => {
    const queueOrder = vi.fn(async () => ({ data: [{ id: 7 }], error: null }));
    const queueSelect = vi.fn(() => ({ order: queueOrder }));
    const latestLimit = vi.fn(async () => ({ data: [{ id: 1797 }], error: null }));
    const latestOrder = vi.fn(() => ({ limit: latestLimit }));
    const latestSelect = vi.fn(() => ({ order: latestOrder }));
    const from = vi.fn((table: string) =>
      table === "puzzles_queue" ? { select: queueSelect } : { select: latestSelect },
    );
    mocks.createClient.mockReturnValue({ from });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "list" }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ puzzles: [{ id: 7, next_puzzle_id: 1798 }] });
    expect(from).toHaveBeenCalledWith("puzzles_queue");
    expect(from).toHaveBeenCalledWith("puzzles");
    expect(queueOrder).toHaveBeenCalledWith("created_at", { ascending: true });
    expect(latestOrder).toHaveBeenCalledWith("id", { ascending: false });
  });

  it("does not query puzzle ids when the review queue is empty", async () => {
    const order = vi.fn(async () => ({ data: [], error: null }));
    const select = vi.fn(() => ({ order }));
    const from = vi.fn(() => ({ select }));
    mocks.createClient.mockReturnValue({ from });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "list" }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ puzzles: [] });
    expect(from).toHaveBeenCalledOnce();
    expect(from).toHaveBeenCalledWith("puzzles_queue");
  });

  it("validates and updates a pending puzzle through the service role", async () => {
    const saved = { id: 4, fen: "saved", solution: "1. e4", explanation: "idea" };
    const single = vi.fn(async () => ({ data: saved, error: null }));
    const select = vi.fn(() => ({ single }));
    const firstEq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq: firstEq }));
    const from = vi.fn(() => ({ update }));
    mocks.createClient.mockReturnValue({ from });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        action: "update",
        id: 4,
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        solution: "1. e4",
        whitePlayer: " White ",
        blackPlayer: " Black ",
        explanation: " idea ",
        author: "edited_author",
      }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ puzzle: saved });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        solution: "1. e4",
        players: ["black", "white"],
        white_player: "White",
        black_player: "Black",
        explanation: "idea",
        author: "edited_author",
      }),
    );
    expect(firstEq).toHaveBeenCalledWith("id", 4);
  });

  it("approves through the protected database function", async () => {
    const rpc = vi.fn(async () => ({ data: 42, error: null }));
    mocks.createClient.mockReturnValue({ rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        action: "approve",
        id: 4,
        puzzleId: 42,
        complexityBonus: false,
        explanationBonus: true,
        greatExplanationBonus: true,
      }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ puzzleId: 42 });
    expect(rpc).toHaveBeenCalledWith("approve_queued_puzzle", {
      p_queue_id: 4,
      p_reviewer: "seaside_tiramisu",
      p_puzzle_id: 42,
      p_complexity_bonus: false,
      p_explanation_bonus: true,
      p_great_explanation_bonus: true,
    });
  });

  it("returns a clear conflict when the reserved puzzle id already exists", async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: { message: "Puzzle ID 42 already exists" },
    }));
    mocks.createClient.mockReturnValue({ rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "approve", id: 4, puzzleId: 42 }),
    });

    expect(response.statusCode).toBe(409);
    expect(JSON.parse(response.body)).toEqual({
      error: "Puzzle ID 42 already exists",
      code: "conflict",
    });
  });

  it("explains when the approval database function has not been installed", async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: {
        message:
          "Could not find the function public.approve_queued_puzzle(p_queue_id, p_reviewer) in the schema cache",
      },
    }));
    mocks.createClient.mockReturnValue({ rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "approve", id: 4, puzzleId: 42 }),
    });

    expect(response.statusCode).toBe(503);
    expect(JSON.parse(response.body)).toEqual({
      error: "Puzzle approval is not configured yet. Apply the latest puzzle approval migration.",
      code: "service_unavailable",
    });
  });

  it("explains when stale approval overloads make the database function ambiguous", async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: {
        code: "PGRST203",
        message:
          "Could not choose the best candidate function between overloaded approve_queued_puzzle functions",
      },
    }));
    mocks.createClient.mockReturnValue({ rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "approve", id: 4, puzzleId: 42 }),
    });

    expect(response.statusCode).toBe(503);
    expect(JSON.parse(response.body)).toEqual({
      error:
        "Puzzle approval has a conflicting database function. Run the latest puzzles_queue.sql in Supabase.",
      code: "service_unavailable",
    });
  });

  it("rejects by deleting the puzzle from the queue", async () => {
    const eq = vi.fn(async () => ({ error: null }));
    const deleteRow = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ delete: deleteRow }));
    mocks.createClient.mockReturnValue({ from });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "reject", id: 4 }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ rejected: true });
    expect(from).toHaveBeenCalledWith("puzzles_queue");
    expect(deleteRow).toHaveBeenCalledOnce();
    expect(eq).toHaveBeenCalledWith("id", 4);
  });
});
