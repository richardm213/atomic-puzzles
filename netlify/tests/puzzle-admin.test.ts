import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PuzzleAdminRepository } from "../features/puzzles/admin/repository";
import { PuzzleAdminService } from "../features/puzzles/admin/service";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));

import { handler } from "../functions/puzzle-admin";
import { createSiteSessionCookie } from "../lib/siteSession";

const authHeaders = (username: string) => ({
  cookie: createSiteSessionCookie(username, {}).split(";")[0],
});

describe("puzzle-admin function", () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    vi.stubEnv(
      "SITE_SESSION_SECRET",
      "test-session-secret-that-is-longer-than-thirty-two-characters",
    );
  });

  afterEach(() => vi.unstubAllEnvs());

  it("saves a solution without reassigning a puzzle whose set has separate participants", async () => {
    const fen = "4k3/8/8/2pp4/2PP4/8/R4p2/5K2 w - - 0 1";
    const puzzle = {
      id: 42,
      fen,
      author: null,
      opening_intro_set_id: 39,
      white_player: "",
      black_player: null,
      players: ["alice", "bob"],
      deleted_at: null,
    };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({ data: puzzle })
        .mockResolvedValue({ data: null }),
      update: vi.fn((patch: object) => ({
        ...query,
        maybeSingle: async () => ({ data: { ...puzzle, ...patch } }),
      })),
    };
    mocks.createClient.mockReturnValue({
      from: (table: string) =>
        table === "puzzles"
          ? query
          : {
              ...query,
              limit: async () => ({ data: [] }),
            },
    });
    const save = (solution: string, whitePlayer = "") =>
      handler({
        httpMethod: "POST",
        headers: authHeaders("seaside_tiramisu"),
        body: JSON.stringify({
          action: "update",
          puzzleId: 42,
          fen,
          solution,
          author: "",
          whitePlayer,
        }),
      });
    const solution = "1. Ra7 (1. Re2+?) Kd8 2. Rc7";
    const response = await save(`[Variant "Atomic"]\n[FEN "${fen}"]\n\n${solution}`);
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).puzzle).toMatchObject({ solution, players: puzzle.players });
    expect(query.update.mock.calls[0]?.[0]).not.toHaveProperty("players");
    expect(query.update.mock.calls[0]?.[0]).not.toHaveProperty("author");

    query.maybeSingle.mockResolvedValueOnce({ data: puzzle });
    const changed = await save(solution, "Carol");
    expect(changed.statusCode).toBe(200);
    expect(query.update).toHaveBeenLastCalledWith(expect.objectContaining({ players: ["Carol"] }));

    query.maybeSingle.mockResolvedValueOnce({
      data: { ...puzzle, solution: "", complete_on_any_move: true },
    });
    expect((await save("")).statusCode).toBe(200);
    query.maybeSingle.mockResolvedValueOnce({
      data: { ...puzzle, opening_intro_set_id: null, author: "creator" },
    });
    expect((await save("")).statusCode).toBe(400);
    expect(query.update).toHaveBeenCalledTimes(3);
  });

  it("returns a validation error before writing an illegal solution", async () => {
    const from = vi.fn();
    mocks.createClient.mockReturnValue({ from });
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders("seaside_tiramisu"),
      body: JSON.stringify({
        action: "update",
        puzzleId: 42,
        fen: "4k3/8/8/2pp4/2PP4/8/R4p2/5K2 w - - 0 1",
        solution: "1. e4",
        author: "creator",
      }),
    });
    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).error).toMatch(/legal atomic line/);
    expect(from).not.toHaveBeenCalled();
  });

  it("does not let other signed-in users penalize a tag vote", async () => {
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders("someone_else"),
      body: JSON.stringify({ action: "mark-tag-vote-incorrect", puzzleId: 42, voteId: 17 }),
    });

    expect(response.statusCode).toBe(403);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("marks only the selected vote using the authenticated administrator", async () => {
    const reviewedAt = "2026-11-07T18:00:00Z";
    const rpc = vi.fn(async () => ({ data: reviewedAt, error: null }));
    mocks.createClient.mockReturnValue({ rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders("seaside_tiramisu"),
      body: JSON.stringify({ action: "mark-tag-vote-incorrect", puzzleId: 42, voteId: 17 }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ reviewedAt });
    expect(rpc).toHaveBeenCalledWith("mark_puzzle_tag_vote_incorrect", {
      p_puzzle_id: 42,
      p_vote_id: 17,
      p_reviewer: "seaside_tiramisu",
    });
  });

  it("passes the authenticated administrator into reversible deletion", async () => {
    const deletePuzzle = vi.fn(async () => undefined);
    const getPuzzle = vi.fn(async () => ({ puzzle: { id: 42 } }));
    const repository = {
      delete: deletePuzzle,
      get: getPuzzle,
    } as unknown as PuzzleAdminRepository;
    const service = new PuzzleAdminService(repository, "seaside_tiramisu");

    await expect(service.execute({ action: "delete", puzzleId: 42 })).resolves.toEqual({
      puzzle: { id: 42 },
    });
    expect(deletePuzzle).toHaveBeenCalledWith(42, "seaside_tiramisu");
    expect(getPuzzle).toHaveBeenCalledWith(42, "exact");
  });
});
