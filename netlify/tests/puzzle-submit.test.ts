import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  queryArchiveResource: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));
vi.mock("../archive/queries", () => ({
  queryArchiveResource: mocks.queryArchiveResource,
}));

vi.mock("../archive/aliases", () => ({
  resolveCanonicalArchiveUsername: async (username: string) =>
    username === "alice_alt" ? "alice" : username.toLowerCase(),
}));

import { handler } from "../functions/puzzle-submit";
import { createSiteSessionCookie } from "../lib/siteSession";

const authHeaders = (username = "submitter") => ({
  cookie: createSiteSessionCookie(username, {}).split(";")[0],
});

describe("puzzle-submit function", () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
    mocks.queryArchiveResource.mockReset();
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

  const linkedPuzzle = {
    fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1",
    solution: "1. Nf3",
    explanation: "",
    lichessGameUrl: "https://lichess.org/AbCd1234/black#2",
    whitePlayer: "spoofed",
  };
  const exportedGame = {
    id: "AbCd1234",
    variant: "atomic",
    status: "resign",
    moves: "e4 e5 Nf3 Nc6",
    createdAt: Date.UTC(2026, 11, 20),
    players: {
      white: { user: { id: "alice_alt" } },
      black: { user: { id: "Bob" } },
    },
  };

  it.each(["submitter", "wolfram_ep"])(
    "stores verified full and lead-up game moves for %s",
    async (username) => {
      const queue = username === "submitter";
      const fetchGame = vi.fn(async () => Response.json(exportedGame));
      vi.stubGlobal("fetch", fetchGame);
      const rpc = vi.fn(() =>
        queue
          ? { single: async () => ({ data: { id: 4 }, error: null }) }
          : Promise.resolve({ data: [1801], error: null }),
      );
      mocks.createClient.mockReturnValue({
        from: vi.fn(() => ({ upsert: async () => ({ error: null }) })),
        rpc,
      });
      const response = await handler({
        httpMethod: "POST",
        headers: authHeaders(username),
        body: JSON.stringify(linkedPuzzle),
      });
      expect(response.statusCode).toBe(201);
      expect(fetchGame).toHaveBeenCalledExactlyOnceWith(
        "https://lichess.org/game/export/AbCd1234?clocks=false&evals=false&opening=false",
        expect.objectContaining({ redirect: "error" }),
      );
      const saved = expect.objectContaining({
        gameId: "AbCd1234",
        gameMoves: ["e4", "e5", "Nf3", "Nc6"],
        positionMoves: ["e4", "e5"],
        solution: "2. Nf3",
        whitePlayer: "alice",
        blackPlayer: "bob",
        players: ["alice", "bob"],
        eventDate: "2026-12-20",
      });
      expect(rpc).toHaveBeenCalledWith(
        queue ? "enqueue_puzzle_with_position_history" : "publish_approved_puzzle_batch",
        expect.objectContaining(queue ? { p_puzzle: saved } : { p_puzzles: [saved] }),
      );
    },
  );

  it("imports a custom starting position and strips a private game suffix", async () => {
    const initialFen = "4k1n1/8/8/8/8/8/8/4K1N1 w - - 0 15";
    const fetchGame = vi.fn(async () =>
      Response.json({ ...exportedGame, initialFen, moves: "Nf3 Nf6 Ng5" }),
    );
    vi.stubGlobal("fetch", fetchGame);
    const rpc = vi.fn(() => ({ single: async () => ({ data: { id: 4 }, error: null }) }));
    mocks.createClient.mockReturnValue({
      from: vi.fn(() => ({ upsert: async () => ({ error: null }) })),
      rpc,
    });
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        ...linkedPuzzle,
        lichessGameUrl: "lichess.org/AbCd1234WXYZ#2",
        fen: "4k3/8/5n2/8/8/5N2/8/4K3 w - - 0 1",
        solution: "1. Ng5",
      }),
    });
    expect(response.statusCode).toBe(201);
    expect(fetchGame).toHaveBeenCalledExactlyOnceWith(
      "https://lichess.org/game/export/AbCd1234?clocks=false&evals=false&opening=false",
      expect.anything(),
    );
    expect(rpc).toHaveBeenCalledWith(
      "enqueue_puzzle_with_position_history",
      expect.objectContaining({
        p_puzzle: expect.objectContaining({
          gameInitialFen: initialFen,
          positionMoves: ["Nf3", "Nf6"],
          gameMoves: ["Nf3", "Nf6", "Ng5"],
          solution: "16. Ng5",
        }),
      }),
    );
  });

  it("rejects an ambiguous repeated position rather than guessing its lead-up", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ...exportedGame,
          moves: "Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8",
        }),
      ),
    );
    const rpc = vi.fn();
    mocks.createClient.mockReturnValue({ rpc });
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        ...linkedPuzzle,
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 1 99",
        solution: "99. Nf3",
      }),
    });
    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).error).toMatch(/unique position/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "untrusted URL",
      url: "https://lichess.org.evil.test/AbCd1234",
      status: 400,
      fetch: false,
    },
    {
      label: "analysis URL",
      url: "https://lichess.org/analysis/atomic",
      status: 400,
      fetch: false,
    },
    { label: "wrong variant", game: { variant: "standard" }, status: 400 },
    { label: "ongoing game", game: { status: "started" }, status: 400 },
    { label: "unmatched position", game: { moves: "d4 d5" }, status: 400 },
    { label: "invalid game moves", game: { moves: "e4 e5 garbage" }, status: 502 },
    { label: "missing game", http: 404, status: 400 },
    { label: "rate limit", http: 429, status: 503 },
  ])(
    "rejects $label without storing a puzzle",
    async ({ url, game, status, http, fetch: shouldFetch }) => {
      const fetchGame = vi.fn(async () =>
        Response.json({ ...exportedGame, ...game }, { status: http ?? 200 }),
      );
      vi.stubGlobal("fetch", fetchGame);
      const rpc = vi.fn();
      mocks.createClient.mockReturnValue({ rpc });
      const response = await handler({
        httpMethod: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          ...linkedPuzzle,
          lichessGameUrl: url ?? linkedPuzzle.lichessGameUrl,
        }),
      });
      expect(response.statusCode).toBe(status);
      expect(rpc).not.toHaveBeenCalled();
      if (shouldFetch === false) expect(fetchGame).not.toHaveBeenCalled();
    },
  );

  it("requires a signed site session", async () => {
    const response = await handler({
      httpMethod: "POST",
      body: JSON.stringify({ fen: "fen", solution: "move", explanation: "" }),
    });
    expect(response.statusCode).toBe(401);
    expect(JSON.parse(response.body)).toEqual({
      error: "Log in with Lichess to submit a puzzle.",
      code: "unauthorized",
    });
  });

  it("rejects malformed submissions before contacting external services", async () => {
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: "{}",
    });
    expect(response.statusCode).toBe(400);
  });

  it("looks up a playable puzzle by position, not by the FEN move counters", async () => {
    const position = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";
    const query = {
      select: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      filter: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () => ({ data: { id: 42 }, error: null })),
    };
    const from = vi.fn(() => query);
    mocks.createClient.mockReturnValue({ from });
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "starting-fen-match", fen: `${position} 15 31` }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ puzzleId: 42 });
    expect(from).toHaveBeenCalledExactlyOnceWith("puzzles");
    expect(query.is).toHaveBeenCalledWith("deleted_at", null);
    expect(query.eq).toHaveBeenCalledWith("has_solution", true);
    const [column, operator, pattern] = query.filter.mock.calls[0] ?? [];
    expect([column, operator]).toEqual(["fen", "match"]);
    const matches = new RegExp(String(pattern).replaceAll("[[:space:]]", "\\s"));
    expect(matches.test(`${position} 0 1`)).toBe(true);
    expect(matches.test(position.replace(" w ", " b "))).toBe(false);
  });

  it.each(["match without a game id", "batch"])(
    "rejects a %s submission before any puzzle write",
    async (kind) => {
      const puzzle = {
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        solution: "1. e4",
        explanation: "",
      };
      const body =
        kind === "batch"
          ? { submissions: [puzzle, puzzle] }
          : { ...puzzle, action: "add-match-puzzle" };
      const response = await handler({
        httpMethod: "POST",
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      expect(response.statusCode).toBe(400);
      expect(mocks.createClient).not.toHaveBeenCalled();
    },
  );

  it("reports an unavailable archive as a lookup failure before any puzzle write", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const rpc = vi.fn();
      mocks.createClient.mockReturnValue({ rpc });
      mocks.queryArchiveResource.mockRejectedValue(new Error("Archive server returned 404"));

      const response = await handler({
        httpMethod: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ action: "match-context", gameId: "game-1" }),
      });

      expect(response.statusCode).toBe(500);
      expect(JSON.parse(response.body)).toEqual({
        error: "Unable to load the match set. Try again.",
        code: "internal_error",
      });
      expect(rpc).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    { username: "submitter", setName: "Scam match", publish: false, source: "linked", setId: 42 },
    { username: "submitter", setName: "Match match-1", publish: false, source: "new", setId: null },
    {
      username: "submitter",
      setName: "Older match",
      publish: false,
      source: "historical",
      setId: 43,
    },
    {
      username: "wolfram_ep",
      setName: "AWC 2026 Semifinals",
      publish: true,
      source: "tournament",
      setId: null,
    },
    {
      username: "wolfram_ep",
      setName: "AWC 2026 Semifinals · match-1",
      publish: true,
      source: "tournament-linked",
      setId: 44,
    },
  ])(
    "uses $source match metadata for '$setName'",
    async ({ username, setName, publish, source, setId }) => {
      const tournamentMatch = source.startsWith("tournament");
      const expectedName = tournamentMatch ? setName : "";
      const storedSetName = setName;
      mocks.queryArchiveResource.mockResolvedValue({
        external_match_id: "match-1",
        player_1: "alice",
        player_2: "bob",
        result: 1,
        start_ts: Date.UTC(2026, 10, 9),
        tournament: null,
        moves: ["e2e4", "e7e5", "g1f3"],
      });
      const roundQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn(async () => ({
          data: !source.startsWith("tournament")
            ? null
            : {
                tournament: "awc2026",
                bracket: "main",
                round: "Semifinals",
                played_on: "2026-11-09",
              },
          error: null,
        })),
      };
      const setQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn(async () => ({
          data:
            source === "linked" || source === "tournament-linked"
              ? [{ id: setId, event_name: storedSetName, source_id: "match-1" }]
              : [],
          error: null,
        })),
      };
      const historicalQuery = {
        select: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        neq: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn(async () => ({
          data:
            source === "historical"
              ? {
                  event: null,
                  event_name: setName,
                  puzzle_set: { id: setId, event_name: setName, source_id: null },
                }
              : null,
          error: null,
        })),
        then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
          resolve({ data: [], error: null }),
      };
      const from = vi.fn((table: string) => {
        if (table === "puzzle_sets") return setQuery;
        if (table === "puzzles") return historicalQuery;
        if (table === "tournament_matches") return roundQuery;
        if (table === "tournament_catalog") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn(async () => ({ data: { title: "AWC 2026" }, error: null })),
          };
        }
        return { upsert: vi.fn(async () => ({ error: null })) };
      });
      const savedName = expectedName;
      const result = publish
        ? { destination: "published", setName: savedName, puzzleId: 1801 }
        : { destination: "review", setName: savedName };
      const rpc = vi.fn(async () => ({ data: result, error: null }));
      mocks.createClient.mockReturnValue({ from, rpc });

      const preview = await handler({
        httpMethod: "POST",
        headers: authHeaders(username),
        body: JSON.stringify({ action: "match-context", gameId: "game-1" }),
      });
      expect(preview.statusCode).toBe(200);
      expect(JSON.parse(preview.body)).toMatchObject({
        setName: expectedName,
        canRenameSet: false,
      });
      expect(rpc).not.toHaveBeenCalled();

      const submitMatch = (
        matchName: string,
        renameFrom?: string,
        creator = username,
        gameId = "game-1",
        positionMoves = ["e4", "c5"],
      ) =>
        handler({
          httpMethod: "POST",
          headers: authHeaders(creator),
          body: JSON.stringify({
            action: "add-match-puzzle",
            gameId,
            fen: "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
            positionMoves,
            solution: "2. Nf3",
            explanation: "  The opening move changes the center.  ",
            opaStyle: true,
            tags: ["fork"],
            matchName,
            renameFrom,
            whitePlayer: "spoofed",
          }),
        });
      {
        const forbidden = await submitMatch("Not allowed", setName);
        expect(forbidden.statusCode).toBe(409);
        expect(rpc).not.toHaveBeenCalled();
      }
      if (source === "linked") {
        const mismatch = await submitMatch(setName, undefined, username, "game-1", ["d4"]);
        expect(mismatch.statusCode).toBe(400);
        expect(rpc).not.toHaveBeenCalled();
      }
      const response = await submitMatch("Ignored name");
      expect(response.statusCode).toBe(201);
      expect(JSON.parse(response.body)).toEqual(result);
      expect(rpc).toHaveBeenCalledWith(
        "save_match_puzzle",
        expect.objectContaining({
          p_game_id: "game-1",
          p_match_id: "match-1",
          p_legacy_set_id: tournamentMatch ? setId : null,
          p_publish: publish,
          p_puzzle: expect.objectContaining({
            eventName: savedName,
            tournamentMatch,
            positionMoves: ["e4", "c5"],
            gameMoves: ["e2e4", "e7e5", "g1f3"],
            gameInitialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
            explanation: "The opening move changes the center.",
            opaStyle: true,
            tags: ["fork"],
            eventDate: "2026-11-09",
            whitePlayer: "bob",
            blackPlayer: "alice",
            players: ["alice", "bob"],
          }),
        }),
      );
    },
  );

  it("rejects unnumbered move text before verifying the access token", async () => {
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        solution: "e4 e5",
        explanation: "",
      }),
    });
    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).error).toMatch(/PGN/);
  });

  it("stores uploaded solution movetext on one readable line", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ username: "submitter" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    const upsert = vi.fn(async () => ({ error: null }));
    const single = vi.fn(async () => ({ data: { id: 4 }, error: null }));
    const rpc = vi.fn(() => ({ single }));
    const from = vi.fn(() => ({ upsert }));
    mocks.createClient.mockReturnValue({ from, rpc });

    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        fen,
        solution: `1. e4\n(1. d4 d5)\ne5`,
        explanation: "",
      }),
    });

    expect(response.statusCode).toBe(201);
    expect(rpc).toHaveBeenCalledWith(
      "enqueue_puzzle_submission",
      expect.objectContaining({
        p_solution: "1. e4 (1. d4 d5) e5",
        p_event_name: "",
        p_event_date: "",
        p_players: [],
        p_white_player: "",
        p_black_player: "",
      }),
    );
  });

  it("uses optional player colors as participants while leaving event metadata blank", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const single = vi.fn(async () => ({ data: { id: 5 }, error: null }));
    const rpc = vi.fn(() => ({ single }));
    const from = vi.fn(() => ({ upsert }));
    mocks.createClient.mockReturnValue({ from, rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        solution: "1. e4",
        event: "Community event",
        eventName: "ignored",
        eventDate: "2026-09",
        players: ["white", "black"],
        whitePlayer: "white",
        blackPlayer: "black",
        explanation: "",
        tags: ["fork"],
      }),
    });

    expect(response.statusCode).toBe(201);
    expect(rpc).toHaveBeenCalledWith("enqueue_puzzle_submission", {
      p_fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      p_solution: "1. e4",
      p_event: "Community event",
      p_event_name: "",
      p_event_date: "",
      p_players: ["black", "white"],
      p_white_player: "white",
      p_black_player: "black",
      p_explanation: "",
      p_opa_style: false,
      p_author: "submitter",
      p_submitted_by: "submitter",
      p_tags: ["fork"],
    });
  });

  it.each(["seaside_tiramisu", "wolfram_ep", "randoomplayer", "maracker"])(
    "publishes approved creator %s directly and returns the new puzzle id",
    async (username) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(JSON.stringify({ username }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
        ),
      );
      const upsert = vi.fn(async () => ({ error: null }));
      const rpc = vi.fn(async () => ({ data: [1801], error: null }));
      const from = vi.fn(() => ({ upsert }));
      mocks.createClient.mockReturnValue({ from, rpc });

      const response = await handler({
        httpMethod: "POST",
        headers: authHeaders(username),
        body: JSON.stringify({
          fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
          solution: "1. e4",
          explanation: "",
          author: "maracker",
        }),
      });

      expect(response.statusCode).toBe(201);
      expect(JSON.parse(response.body)).toEqual({
        destination: "published",
        puzzleId: 1801,
      });
      expect(rpc).toHaveBeenCalledWith(
        "publish_approved_puzzle_batch",
        expect.objectContaining({
          p_submitted_by: username,
          p_puzzles: [
            expect.objectContaining({
              solution: "1. e4",
              author: username === "seaside_tiramisu" ? "maracker" : username,
            }),
          ],
        }),
      );
      expect(rpc).not.toHaveBeenCalledWith("enqueue_puzzle_submission", expect.anything());
    },
  );

  it.each(["submitter", "wolfram_ep"])(
    "restores the move number from a standalone board's custom root and lead-up for %s",
    async (username) => {
      const positionInitialFen = "4k1n1/8/8/8/8/8/8/4K1N1 w - - 0 15";
      const queue = username === "submitter";
      const rpc = vi.fn(() =>
        queue
          ? { single: async () => ({ data: { id: 4 }, error: null }) }
          : Promise.resolve({ data: [1801], error: null }),
      );
      mocks.createClient.mockReturnValue({
        from: vi.fn(() => ({ upsert: async () => ({ error: null }) })),
        rpc,
      });
      const response = await handler({
        httpMethod: "POST",
        headers: authHeaders(username),
        body: JSON.stringify({
          fen: "4k3/8/5n2/8/8/5N2/8/4K3 w - - 0 1",
          solution: "1. Ng5",
          explanation: "",
          positionInitialFen,
          positionMoves: ["g1f3", "Nf6"],
        }),
      });

      expect(response.statusCode).toBe(201);
      expect(JSON.parse(response.body).destination).toBe(queue ? "review" : "published");
      const saved = expect.objectContaining({
        fen: "4k3/8/5n2/8/8/5N2/8/4K3 w - - 2 16",
        solution: "16. Ng5",
        positionMoves: ["Nf3", "Nf6"],
        gameInitialFen: positionInitialFen,
        players: [],
        whitePlayer: "",
        blackPlayer: "",
      });
      if (queue) {
        expect(rpc).toHaveBeenCalledWith(
          "enqueue_puzzle_with_position_history",
          expect.objectContaining({ p_puzzle: saved }),
        );
      } else {
        expect(rpc).toHaveBeenCalledWith(
          "publish_approved_puzzle_batch",
          expect.objectContaining({ p_puzzles: [saved] }),
        );
      }
    },
  );

  it("returns the coin reward for an approved creator’s puzzle", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const rpc = vi.fn(async () => ({ data: [1801], error: null }));
    const or = vi.fn(async () => ({
      data: [
        { reason: "puzzle_created", source_key: "puzzle:1801", amount: 8 },
        { reason: "puzzle_tagging", metadata: { puzzleId: 1801 }, amount: 0.2 },
      ],
      error: null,
    }));
    const eq = vi.fn(() => ({ or }));
    const from = vi.fn((table: string) =>
      table === "coin_transactions" ? { select: () => ({ eq }) } : { upsert },
    );
    mocks.createClient.mockReturnValue({ from, rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders("wolfram_ep"),
      body: JSON.stringify({
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 2",
        solution: "1. e4",
        explanation: "",
      }),
    });

    expect(response.statusCode).toBe(201);
    expect(JSON.parse(response.body)).toEqual({
      destination: "published",
      puzzleId: 1801,
      coinAward: 8.2,
    });
    expect(eq).toHaveBeenCalledWith("username", "wolfram_ep");
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith(
      "publish_approved_puzzle_batch",
      expect.objectContaining({
        p_submitted_by: "wolfram_ep",
        p_puzzles: [expect.objectContaining({ solution: "2. e4" })],
      }),
    );
  });

  it("does not let an ordinary signed-in user impersonate an approved creator in the body", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const single = vi.fn(async () => ({ data: { id: 4 }, error: null }));
    const rpc = vi.fn(() => ({ single }));
    const from = vi.fn(() => ({ upsert }));
    mocks.createClient.mockReturnValue({ from, rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders("submitter"),
      body: JSON.stringify({
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        solution: "1. e4",
        explanation: "",
        username: "wolfram_ep",
        submitted_by: "wolfram_ep",
      }),
    });

    expect(response.statusCode).toBe(201);
    expect(rpc).toHaveBeenCalledWith(
      "enqueue_puzzle_submission",
      expect.objectContaining({ p_submitted_by: "submitter" }),
    );
    expect(rpc).not.toHaveBeenCalledWith("publish_approved_puzzle_batch", expect.anything());
  });

  it("publishes directly for seaside_tiramisu's chosen author", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const rpc = vi.fn(async () => ({ data: [1802], error: null }));
    const from = vi.fn(() => ({ upsert }));
    mocks.createClient.mockReturnValue({ from, rpc });

    const response = await handler({
      httpMethod: "POST",
      headers: authHeaders("seaside_tiramisu"),
      body: JSON.stringify({
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        solution: "1. d4",
        explanation: "",
        author: "maracker",
      }),
    });

    expect(response.statusCode).toBe(201);
    expect(JSON.parse(response.body)).toEqual({
      destination: "published",
      puzzleId: 1802,
    });
    expect(rpc).toHaveBeenCalledWith(
      "publish_approved_puzzle_batch",
      expect.objectContaining({
        p_submitted_by: "seaside_tiramisu",
        p_puzzles: [expect.objectContaining({ author: "maracker" })],
      }),
    );
    expect(rpc).not.toHaveBeenCalledWith("enqueue_puzzle_submission", expect.anything());
  });
});
