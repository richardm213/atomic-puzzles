import { createRequire } from "node:module";

const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("../archive/client", () => ({ getArchiveClient: () => ({ execute: mocks.execute }) }));
vi.mock("../platform/environment", () => ({
  createServerSupabase: () => ({ from: mocks.from, rpc: mocks.rpc }),
}));

it("draws across canonical archive groups and site-only users, then builds the featured profile", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      create table players (id integer, username text);
      create table aliases (player_id integer, alias text, banned integer, bot integer, count_games text, openings text);
      create table player_ratings (username_id integer, mode integer, rating integer, peak integer, peak_date text, rd integer, games integer, rank integer, top20_wins integer);
      create table matches (player_1_id integer, player_2_id integer, games text, start_ts integer);
      create table metadata (key text, value text);
      insert into metadata values ('schema_version', '2');
      insert into players values (1, 'alice'), (2, 'archive_only');
      insert into aliases values
        (1, 'alice', 1, 0, 'y', ''),
        (1, 'Alice', 0, 0, 'c', ''),
        (1, 'alice_alt', 0, 0, 'n', ''),
        (1, 'alice_alt', 0, 0, 'c', ''),
        (1, 'AlicePy', 0, 0, 'p', '');
      insert into player_ratings values (1, 2, 22500, 22500, null, 300, 50, 5, 0);
      insert into matches values (1, 2, 'gameone|gametwo', 1700000000000);
    `);
    mocks.execute.mockImplementation(async (query) => ({
      rows:
        typeof query === "string"
          ? db.prepare(query).all()
          : db.prepare(query.sql).all(...query.args),
    }));
    mocks.from.mockImplementation((table: string) => ({
      select: () =>
        table === "users"
          ? {
              order: () => ({
                range: async () => ({
                  data: [{ username: "alice_alt" }, { username: "site_only" }],
                }),
              }),
            }
          : { eq: () => ({ maybeSingle: async () => ({ data: null }) }) },
    }));
    mocks.rpc.mockImplementation(async (fn, args) => ({
      data: fn === "draw_daily_player" ? "alice" : args.p_summary,
    }));
    const { queryArchiveResource } = await import("../archive/queries");
    const feature = await queryArchiveResource(
      new URLSearchParams({ resource: "player_of_day" }),
      Date.UTC(2026, 11, 3),
    );
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "draw_daily_player", {
      p_day: "2026-12-03",
      p_usernames: ["alice", "archive_only", "site_only"],
    });
    expect(feature).toEqual({
      username: "alice",
      banned: true,
      aliases: ["alice_alt"],
      rating: { tc: "blitz", value: 2250 },
      games: 2,
      firstPlayedAt: 1700000000000,
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "finish_daily_player", {
      p_day: "2026-12-03",
      p_summary: feature,
      p_lichess_names: ["alice", "alice_alt"],
    });
  } finally {
    db.close();
  }
});
