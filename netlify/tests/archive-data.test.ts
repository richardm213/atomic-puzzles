import { beforeEach, describe, expect, it, vi } from "vitest";

import { createSiteSessionCookie } from "../lib/siteSession";

const signedHeaders = () => ({ cookie: createSiteSessionCookie("viewer", {}).split(";")[0] });
const mocks = vi.hoisted(() => ({ execute: vi.fn(), createClient: vi.fn() }));
const mockSchema2 = () => mocks.execute.mockResolvedValueOnce({ rows: [{ value: "2" }] });

vi.mock("@libsql/client/web", () => ({ createClient: mocks.createClient }));

describe("archive-data function", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.execute.mockReset().mockResolvedValue({ rows: [] });
    mocks.createClient.mockReset();
    mocks.createClient.mockReturnValue({ execute: mocks.execute });
    process.env.SITE_SESSION_SECRET = "archive-session-test-secret".repeat(2);
    process.env.TURSO_MATCHES_DATABASE_URL = "libsql://matches.test";
    process.env.TURSO_MATCHES_AUTH_TOKEN = "read-only-test-token";
  });

  it("serves scaled weekly aggregates without monthly eligibility or completed-week filters", async () => {
    mocks.execute.mockResolvedValueOnce({
      rows: [
        {
          username: "alice",
          week: "2026-09-20",
          rating: 1800.5,
          rd: 59.9,
          games: 1,
          tc: "atomic960",
        },
      ],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: {
        resource: "weekly_ratings",
        username: " Alice ",
        mode: "atomic960",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["Netlify-CDN-Cache-Control"]).toBe(
      "public, durable, s-maxage=60, stale-while-revalidate=300",
    );
    const query = mocks.execute.mock.calls[0]![0];
    expect(query.args).toEqual(["alice", 4]);
    expect(query.sql).toContain("weekly_ratings");
    expect(query.sql).toContain("r.rating/10.0");
    expect(query.sql).toContain("r.rd/10.0");
    expect(query.sql).not.toMatch(/r.games\s*[><=]|r.week\s*[><=]/);
    expect(JSON.parse(response.body)).toEqual([
      {
        username: "alice",
        week: "2026-09-20",
        rating: 1800.5,
        rd: 59.9,
        games: 1,
        tc: "atomic960",
      },
    ]);
  });

  it("rejects guest match lists before opening the archive, including blank match IDs", async () => {
    const { handler } = await import("../functions/archive-data");
    for (const filters of [
      { username: "alice" },
      { pairA: "alice", pairB: "bob" },
      { matchId: " " },
    ]) {
      const response = await handler({
        queryStringParameters: { resource: "matches", ...filters },
      });
      expect(response.statusCode).toBe(401);
      expect(response.headers["Cache-Control"]).toBe("no-store");
    }
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("queries a match page without inventing missing numeric filters", async () => {
    mockSchema2();
    mocks.execute.mockResolvedValueOnce({ rows: [{ total: 1 }] }).mockResolvedValueOnce({
      rows: [
        {
          match_id: "abc12345",
          player_1: "alice",
          player_2: "bob",
          start_ts: 123,
          time_control: "3+0",
          source: "friend",
          tournament_id: null,
          games: "abc12345,w,1,1|def67890,b,1,2",
        },
      ],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      headers: signedHeaders(),
      queryStringParameters: { resource: "matches", mode: "blitz", page: "1", pageSize: "25" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0].args).toEqual([2]);
    expect(JSON.parse(response.body)).toMatchObject({
      total: 1,
      page: 1,
      pageSize: 25,
      totalPages: 1,
      hasPreviousPage: false,
      hasNextPage: false,
      rows: [{ games: ["abc12345,w,1,1", "def67890,b,1,2"] }],
    });
  });

  it("reads normalized games and tournament names from schema v3", async () => {
    mocks.execute
      .mockResolvedValueOnce({ rows: [{ value: "3" }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({
        rows: [
          {
            match_id: "match-v3",
            player_1: "alice",
            player_2: "bob",
            tournament_id: "Atomic Cup",
            games: "1001,,1,1|1002,,2,2",
          },
        ],
      });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "matches", matchId: "match-v3" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[2]?.[0].sql).toContain("from games g where g.match_id=m.id");
    expect(mocks.execute.mock.calls[2]?.[0].sql).toContain(
      "left join tournaments t on t.id=m.tournament_id",
    );
    expect(JSON.parse(response.body).rows[0]).toMatchObject({
      tournament_id: "Atomic Cup",
      games: ["1001,,1,1", "1002,,2,2"],
    });
  });

  it("includes per-game time controls from schema v5 matches", async () => {
    mocks.execute
      .mockResolvedValueOnce({ rows: [{ value: "5" }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({
        rows: [{ match_id: "mixed-clock", games: "g1,,1,1,3+2|g2,,2,2,3+0" }],
      });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "matches", matchId: "mixed-clock" },
    });

    expect(mocks.execute.mock.calls[2]?.[0].sql).toContain(
      "join time_controls gtc on gtc.id=g.time_control_id",
    );
    expect(JSON.parse(response.body).rows[0].games).toEqual(["g1,,1,1,3+2", "g2,,2,2,3+0"]);
  });

  it("serves a schema-v4 timeline when clocks omit the final move", async () => {
    mocks.execute.mockResolvedValueOnce({ rows: [{ value: "4" }] }).mockResolvedValueOnce({
      rows: [
        {
          game_id: "108184353",
          result: 3,
          player_1: "alice",
          player_2: "bob",
          moves: new Uint8Array([0xc6, 0x05, 0xf7, 0x0b]),
          clocks: new Uint8Array([50]),
          move_ts: null,
          ratings: new Uint8Array([0xd3, 0x5d, 0x83, 0x5d, 0xcb, 0x59, 0x20, 0x5a]),
        },
      ],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "game", gameId: "108184353" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0]).toMatchObject({ args: ["108184353"] });
    expect(mocks.execute.mock.calls[1]?.[0].sql).toContain("g.moves,g.clocks,g.move_ts");
    expect(mocks.execute.mock.calls[1]?.[0].sql).toContain("g.ratings");
    expect(JSON.parse(response.body)).toMatchObject({
      game_id: "108184353",
      moves: ["g1h3", "h7h6"],
      clocks: [50],
      move_ts: null,
      ratings_are_per_game: true,
      p1_before_rating: 2298.7,
      p1_after_rating: 2307.2,
      p2_before_rating: 2401.9,
      p2_after_rating: 2393.9,
    });
  });

  it.each([
    {
      label: "aligned moves, clocks, and timestamps",
      // Produced by the archive builder's pack_timeline codec.
      timeline: "544c31070306c605f70b0c0708f8fd0abcfd0ab9160a80af95a49b34da01a60d",
      moves: ["g1h3", "h7h6", "e2e4"],
      clocks: [179960, 179900, 178523],
      move_ts: [1794030000000, 1794030000218, 1794030001920],
    },
    {
      label: "moves with no timing data",
      timeline: "544c31010102c605",
      moves: ["g1h3"],
      clocks: null,
      move_ts: null,
    },
    { label: "no stored timeline", timeline: null, moves: null, clocks: null, move_ts: null },
  ])("serves schema-v7 game data with $label", async ({ timeline, label: _label, ...expected }) => {
    mocks.execute.mockResolvedValueOnce({ rows: [{ value: "7" }] }).mockResolvedValueOnce({
      rows: [{ game_id: "v7-game", timeline: timeline && Buffer.from(timeline, "hex") }],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "game", gameId: "v7-game" },
    });

    expect(response.statusCode).toBe(200);
    const query = mocks.execute.mock.calls[1]?.[0];
    expect(query.sql).toContain("g.timeline");
    expect(query.sql).not.toMatch(/g\.(moves|clocks|move_ts)\b/);
    const game = JSON.parse(response.body);
    expect(game).toMatchObject(expected);
    expect(game).not.toHaveProperty("timeline");
  });

  it.each([
    {
      stored:
        '[{"username":"SpectatorName","text":"Great move!"},{"username":"Other","text":"<b>plain text</b>"}]',
      expected: [
        { username: "SpectatorName", text: "Great move!" },
        { username: "Other", text: "<b>plain text</b>" },
      ],
    },
    { stored: "[]", expected: [] },
    { stored: null, expected: null },
    { stored: "{invalid json", expected: null },
    { stored: '[{"username":"SpectatorName","text":42}]', expected: null },
  ])(
    "preserves spectator captures and distinguishes missing or invalid data: $stored",
    async ({ stored, expected }) => {
      mocks.execute
        .mockResolvedValueOnce({ rows: [{ value: "7" }] })
        .mockResolvedValueOnce({ rows: [{ game_id: "chat-game", timeline: null }] })
        .mockResolvedValueOnce({ rows: stored === null ? [] : [{ messages: stored }] });
      const { handler } = await import("../functions/archive-data");
      const response = await handler({
        queryStringParameters: { resource: "game", gameId: "chat-game" },
      });
      expect(response.statusCode).toBe(200);
      expect(JSON.parse(response.body).spectator_chat).toEqual(expected);
      expect(mocks.execute.mock.calls[2]?.[0]).toMatchObject({ args: ["chat-game"] });
    },
  );

  it("keeps games available before the spectator-chat table is installed", async () => {
    mocks.execute
      .mockResolvedValueOnce({ rows: [{ value: "7" }] })
      .mockResolvedValueOnce({ rows: [{ game_id: "chat-game", timeline: null }] })
      .mockRejectedValueOnce(new Error("SQLITE_ERROR: no such table: game_spectator_chat"));
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "game", gameId: "chat-game" },
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).spectator_chat).toBeNull();
  });

  it("returns the stored Atomic960 starting FEN for an archived game", async () => {
    const initialFen = "brkqnrnb/pppppppp/8/8/8/8/PPPPPPPP/BRKQNRNB w FBfb - 0 1";
    mocks.execute.mockResolvedValueOnce({ rows: [{ value: "5" }] }).mockResolvedValueOnce({
      rows: [
        {
          game_id: "atomic960-game",
          result: 2,
          player_1: "alice",
          player_2: "bob",
          initial_fen: initialFen,
          moves: null,
          clocks: null,
          move_ts: null,
          ratings: null,
        },
      ],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "game", gameId: "atomic960-game" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0].sql).toContain("g.initial_fen");
    expect(JSON.parse(response.body)).toMatchObject({ initial_fen: initialFen });
  });

  it("does not report match-level ratings as game ratings on schema v3", async () => {
    mocks.execute.mockResolvedValueOnce({ rows: [{ value: "3" }] }).mockResolvedValueOnce({
      rows: [
        {
          game_id: "108184353",
          result: 3,
          player_1: "alice",
          player_2: "bob",
          moves: new Uint8Array([0xc6, 0x05]),
          clocks: null,
          move_ts: null,
          p1_before_rating: 2200,
          p1_after_rating: 2210,
          p2_before_rating: 2300,
          p2_after_rating: 2290,
        },
      ],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "game", gameId: "108184353" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0].sql).toContain("null ratings");
    expect(JSON.parse(response.body)).toMatchObject({
      ratings_are_per_game: false,
      p1_before_rating: null,
      p1_after_rating: null,
      p2_before_rating: null,
      p2_after_rating: null,
    });
  });

  it("loads one lookahead row instead of counting the full recent-match result", async () => {
    mockSchema2();
    mocks.execute.mockResolvedValueOnce({
      rows: Array.from({ length: 26 }, (_, index) => ({
        match_id: `match-${index}`,
        player_1: "alice",
        player_2: "bob",
        start_ts: 1000 - index,
        time_control: "3+0",
        source: "lobby",
        games: "",
      })),
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      headers: signedHeaders(),
      queryStringParameters: {
        resource: "matches",
        mode: "blitz",
        page: "1",
        pageSize: "25",
        includeTotal: "false",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(response.headers["Cache-Control"]).toContain("private");
    expect(response.headers["Netlify-CDN-Cache-Control"]).toEqual("no-store");
    expect(mocks.execute.mock.calls[1]?.[0].args).toEqual([2, 26, 0]);
    expect(JSON.parse(response.body)).toMatchObject({
      total: 26,
      totalPages: 2,
      hasPreviousPage: false,
      hasNextPage: true,
    });
    expect(JSON.parse(response.body).rows).toHaveLength(25);
  });

  it("filters either time-control component before paging", async () => {
    mockSchema2();
    mocks.execute
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      headers: signedHeaders(),
      queryStringParameters: {
        resource: "matches",
        mode: "blitz",
        timeControlInitial: "3",
        timeControlIncrement: "2",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0]).toMatchObject({ args: [2, "3", "2"] });
    expect(mocks.execute.mock.calls[1]?.[0].sql).toContain(
      "substr(tc.value, 1, instr(tc.value, '+') - 1) = ?",
    );
    expect(mocks.execute.mock.calls[1]?.[0].sql).toContain(
      "substr(tc.value, instr(tc.value, '+') + 1) = ?",
    );
  });

  it("serves a compact one-row-per-player directory payload", async () => {
    mocks.execute.mockResolvedValueOnce({
      rows: [{ username: "alice", blitz_rating: 1800, blitz_peak: 1900, blitz_rd: 45 }],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      queryStringParameters: { resource: "player_directory" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[0]?.[0].sql).toContain("group by p.id,p.username");
    expect(mocks.execute.mock.calls[0]?.[0].sql).not.toContain("top20_wins");
    expect(mocks.execute.mock.calls[0]?.[0].args).toEqual([10_000]);
    expect(JSON.parse(response.body)).toEqual([
      { username: "alice", blitz_rating: 1800, blitz_peak: 1900, blitz_rd: 45 },
    ]);
  });

  it.each([
    [{ resource: "matches", page: "not-a-number" }, "page must be a finite number"],
    [{ resource: "matches", page: "100001" }, "page must be at most 100000"],
    [{ resource: "matches", includeTotal: "yes" }, "includeTotal must be true or false"],
    [{ resource: "matches", pairA: "alice" }, "pairA and pairB must be supplied together"],
    [
      { resource: "matches", timeControlInitial: "3 seconds" },
      "timeControlInitial must be a non-negative number",
    ],
    [{ resource: "matches", unexpected: "ignored-before" }, "Unexpected query parameter"],
  ])("rejects ambiguous match filters before querying (%#)", async (query, message) => {
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      headers: signedHeaders(),
      queryStringParameters: query,
    });

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body)).toMatchObject({
      error: expect.stringContaining(message),
      code: "invalid_archive_query",
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("searches aliases on the server instead of returning the complete alias table", async () => {
    mocks.execute
      .mockResolvedValueOnce({ rows: [{ present: 1 }] })
      .mockResolvedValueOnce({ rows: [] });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "aliases", query: "alice", limit: "8" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0]).toMatchObject({
      args: ["%alice%", "%alice%", "alice", "alice", "alice%", "alice%", 8],
      sql: expect.stringContaining("where p.id in"),
    });
  });

  it("looks up a match id across the unified table when mode is omitted", async () => {
    mockSchema2();
    mocks.execute.mockResolvedValueOnce({ rows: [{ total: 1 }] }).mockResolvedValueOnce({
      rows: [
        {
          match_id: "Yr9V8s5R",
          mode: "blitz",
          player_1: "onubense",
          player_2: "tipau",
          games: "Yr9V8s5R,d,0,2",
        },
      ],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      queryStringParameters: { resource: "matches", matchId: "Yr9V8s5R", pageSize: "1" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0].args).toEqual(["Yr9V8s5R"]);
    expect(mocks.execute.mock.calls[2]?.[0].sql).toContain("when 2 then 'blitz'");
    expect(JSON.parse(response.body)).toMatchObject({
      rows: [{ match_id: "Yr9V8s5R", mode: "blitz" }],
    });
  });

  it("resolves usernames to player ids before querying the large match table", async () => {
    mocks.execute
      .mockResolvedValueOnce({ rows: [{ id: 42 }] })
      .mockResolvedValueOnce({ rows: [{ value: "2" }] })
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const { handler } = await import("../functions/archive-data");
    await handler({
      headers: signedHeaders(),
      queryStringParameters: { resource: "matches", mode: "bullet", username: "Alice" },
    });

    expect(mocks.execute.mock.calls[0]?.[0]).toMatchObject({ args: ["alice"] });
    expect(mocks.execute.mock.calls[2]?.[0]).toMatchObject({
      args: [1, 42, 1, 42, 42],
      sql: expect.stringContaining("union all"),
    });
    expect(mocks.execute.mock.calls[3]?.[0]).toMatchObject({
      args: [1, 42, 1, 42, 42, 100, 0],
      sql: expect.stringContaining("order by start_ts desc"),
    });
  });

  it("maps PyChess and unknown sources without treating invalid values as lobby", async () => {
    mockSchema2();
    mocks.execute
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      headers: signedHeaders(),
      queryStringParameters: { resource: "matches", mode: "atomic960", sources: "pychess" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[1]?.[0].args).toEqual([4, 5]);

    mocks.execute
      .mockResolvedValueOnce({ rows: [{ total: 0 }] })
      .mockResolvedValueOnce({ rows: [] });
    const unknownResponse = await handler({
      headers: signedHeaders(),
      queryStringParameters: { resource: "matches", mode: "blitz", sources: "unknown" },
    });
    expect(unknownResponse.statusCode).toBe(200);
    expect(mocks.execute.mock.calls[3]?.[0].sql).toContain("m.source not in (0,1,2,3,4,5)");

    const invalidResponse = await handler({
      headers: signedHeaders(),
      queryStringParameters: { resource: "matches", mode: "blitz", sources: "invalid" },
    });
    expect(invalidResponse.statusCode).toBe(400);
    expect(invalidResponse.headers["Cache-Control"]).toBe("no-store");
  });

  it.each([1726177800000, null])(
    "returns the latest match timestamp, including an empty archive (%s)",
    async (timestamp) => {
      mocks.execute.mockResolvedValueOnce({ rows: [{ start_ts: timestamp }] });
      const { handler } = await import("../functions/archive-data");
      const response = await handler({
        queryStringParameters: { resource: "latest_match" },
      });
      expect(response.statusCode).toBe(200);
      expect(mocks.execute).toHaveBeenCalledWith("select max(start_ts) as start_ts from matches");
      expect(JSON.parse(response.body)).toEqual({ start_ts: timestamp });
    },
  );

  it("serves Ultra leaderboard history with the monthly games requirement", async () => {
    mocks.execute.mockResolvedValueOnce({
      rows: [{ username: "alice", month: "2026-08-01", rank: 1, tc: "ultrabullet" }],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      queryStringParameters: {
        resource: "leaderboard",
        month: "2026-08-01",
        mode: "ultrabullet",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        sql: expect.stringContaining("from lb l"),
        args: ["2026-08-01", 6, 10_000],
      }),
    );
    expect(mocks.execute.mock.calls[0]![0].sql).toContain("l.rank>0");
    expect(mocks.execute.mock.calls[0]![0].sql).toContain("l.mode<>6 or l.games>=25");
    expect(JSON.parse(response.body)).toEqual([
      { username: "alice", month: "2026-08-01", rank: 1, tc: "ultrabullet" },
    ]);
  });

  it("serves Rapid yearly rankings without RD", async () => {
    mocks.execute.mockResolvedValueOnce({
      rows: [{ username: "alice", year: 2026, rank: 1, rating: 2100, games: 151, tc: "blitz" }],
    });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "yearly_leaderboard", year: "2026", mode: "rapid" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        sql: expect.stringContaining("from yearly_lb l"),
        args: [2026, 5, 10_000],
      }),
    );
    expect(mocks.execute.mock.calls[0]![0].sql).not.toContain("l.rd");
    expect(mocks.execute.mock.calls[0]![0].sql).toContain("l.rank>0");
    expect(JSON.parse(response.body)).toEqual([
      { username: "alice", year: 2026, rank: 1, rating: 2100, games: 151, tc: "blitz" },
    ]);
  });

  it("supports the normalized atomic960 mode id for rating reads", async () => {
    mocks.execute.mockResolvedValueOnce({ rows: [] });
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      queryStringParameters: { resource: "ratings", mode: "ATOMIC960" },
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        sql: expect.stringContaining("when 4 then 'atomic960'"),
        args: [4, 10_000],
      }),
    );
  });

  it("recovers after a failed archive schema lookup", async () => {
    mocks.execute
      .mockRejectedValueOnce(new Error("Archive connection failed"))
      .mockResolvedValueOnce({ rows: [{ value: "7" }] });
    const { handler } = await import("../functions/archive-data");
    const request = { queryStringParameters: { resource: "health" } };

    const failed = await handler(request);
    expect(failed.statusCode).toBe(500);

    const recovered = await handler(request);
    expect(recovered.statusCode).toBe(200);
    expect(JSON.parse(recovered.body)).toEqual({ ok: true, schemaVersion: "7" });
  });

  it("requires both server-only Turso credentials", async () => {
    delete process.env.TURSO_MATCHES_AUTH_TOKEN;
    const { handler } = await import("../functions/archive-data");
    const response = await handler({
      httpMethod: "GET",
      queryStringParameters: { resource: "health" },
    });

    expect(response.statusCode).toBe(500);
    expect(response.headers["Cache-Control"]).toBe("no-store");
    expect(JSON.parse(response.body)).toEqual({
      error: "Archive query failed",
      code: "internal_error",
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
