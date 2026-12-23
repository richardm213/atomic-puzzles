import { createRequire } from "node:module";

const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");

import { describe, expect, it } from "vitest";

import {
  createOpeningExplorerService,
  type JsonRow,
  type OpeningExplorerRepository,
} from "../core/service.js";
import { positionKeyHex } from "../core/sql.js";

const FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const GENERAL_JAN = "0102cb060600000101901c01b401030c0707020100038c6002c80101be0102";
const GENERAL_FEB = "01010c070701000102d04101ac0204";
const GENERAL_TOTAL = "0102cb060600000101901c01b401030c070703010105dca10103ac0204c80101be0102";
const PLAYER_JAN = "01010c070701010002842002dc0101d20102";
const PLAYER_EXACT_RATINGS = "01020c072100000101a30d0164010c072201000001a40d01c80102";

const setup = (schema = "lichess-packed-month-v1") => {
  const db = new DatabaseSync(":memory:");
  const queries: string[] = [];
  const key = positionKeyHex(FEN);
  db.exec(`
    create table opening_names (name_id integer primary key, name text not null unique);
    create table opening_games (
      game_key integer primary key, game_id text not null unique, played_on integer not null,
      white_id integer, black_id integer, white_rating integer, black_rating integer,
      winner integer not null
    );
    create table general_month (
      position_key blob not null, speed integer not null, played_month integer not null,
      payload blob not null, primary key(position_key,speed,played_month)
    ) without rowid;
    create table player_month (
      player_id integer not null, player_color integer not null, speed integer not null,
      position_key blob not null, played_month integer not null, payload blob not null,
      primary key(player_id,player_color,speed,position_key,played_month)
    ) without rowid;
    create table general_total (
      position_key blob not null, speed integer not null, payload blob not null,
      primary key(position_key,speed)
    ) without rowid;
    create table player_total (
      player_id integer not null, player_color integer not null, speed integer not null,
      position_key blob not null, payload blob not null,
      primary key(player_id,player_color,speed,position_key)
    ) without rowid;
    create table player_opponent_month (
      player_id integer not null, opponent_id integer not null,
      player_color integer not null, speed integer not null,
      position_key blob not null, played_month integer not null, payload blob not null,
      primary key(player_id,opponent_id,player_color,speed,position_key,played_month)
    ) without rowid;
    create table opening_players (player_id integer primary key) without rowid;
    create table opening_index_meta (key text primary key, value text not null) without rowid;
    insert into opening_names values (1,'alice'),(2,'bob');
    insert into opening_players values (1);
    insert into opening_index_meta values
      ('schema','"${schema}"'),
      ('aliases','{"old-alice":"alice","old-bob":"bob"}');
    insert into opening_games values
      (1,'g1',20260120,1,2,2000,2100,1),
      (2,'g2',20260119,1,2,2000,2100,0),
      (3,'g3',20260118,2,1,1800,1800,2),
      (4,'g4',20260220,1,2,2100,2100,2);
    insert into general_month values
      (X'${key}',1,202601,X'${GENERAL_JAN}'),
      (X'${key}',0,202602,X'${GENERAL_FEB}');
    insert into player_month values
      (1,0,1,X'${key}',202601,X'${PLAYER_JAN}');
  `);
  if (schema === "lichess-packed-v2") {
    db.exec(`
      insert into general_month values (X'${key}',1,202602,X'${GENERAL_FEB}');
      insert into general_total values (X'${key}',1,X'${GENERAL_TOTAL}');
    `);
  }
  if (schema === "lichess-packed-v3") {
    db.exec(`
      delete from player_month;
      insert into player_month values
        (1,0,1,X'${key}',202601,X'${PLAYER_EXACT_RATINGS}');
      insert into player_opponent_month values
        (1,2,0,1,X'${key}',202601,X'${PLAYER_EXACT_RATINGS}');
    `);
  }
  const repository: OpeningExplorerRepository = {
    source: "packed-fixture",
    availability: () => ({ available: true, message: "" }),
    query: async (sql) => {
      queries.push(sql);
      return db.prepare(sql).all() as JsonRow[];
    },
  };
  return { db, queries, service: createOpeningExplorerService(repository) };
};

const request = (extra: Record<string, string> = {}) => ({
  path: "/api/opening-explorer",
  params: new URLSearchParams({ fen: FEN, speeds: "0,1", ...extra }),
});

describe("packed opening index compatibility", () => {
  it("includes the drunk-account bucket only when requested and keeps speed and date filters", async () => {
    const { db, service } = setup("lichess-packed-v4");
    const key = positionKeyHex(FEN);
    db.exec(`insert into general_month values (X'${key}',4,202602,X'${GENERAL_FEB}')`);
    try {
      const filter = { speeds: "1", startDate: "2026-02", endDate: "2026-02" };
      const normal = await service.handle(request(filter));
      const including = await service.handle(request({ ...filter, includeDrunkAccounts: "1" }));
      expect(JSON.parse(normal.body).moves).toEqual([]);
      expect(JSON.parse(including.body).summary.games).toBe(2);
      expect(JSON.parse(including.body).recentGames).toMatchObject([{ gameId: "g4" }]);
    } finally {
      db.close();
    }
  });

  it("returns position totals that include moves beyond the visible rows", async () => {
    const { db, service } = setup();
    try {
      const groups = Array.from({ length: 13 }, (_, index) => {
        const from = 8 + (index % 8);
        const to = from + (index < 8 ? 8 : 16);
        const move = from | (to << 6);
        return [move & 255, move >>> 8, 0, 1, 0, 0, 0, 0, 0];
      });
      db.prepare("update general_month set payload = ? where speed = 1").run(
        Uint8Array.from([1, groups.length, ...groups.flat()]),
      );
      const response = await service.handle(request({ speeds: "1" }));
      const body = JSON.parse(response.body);
      expect(body.moves).toHaveLength(12);
      expect(body.summary).toEqual({ games: 13, whiteWins: 13, draws: 0, blackWins: 0 });
    } finally {
      db.close();
    }
  });

  it("merges speeds and months, applies the general rating divisor, and hydrates games", async () => {
    const { db, service } = setup();
    try {
      const response = await service.handle(request());
      const body = JSON.parse(response.body) as Record<string, unknown>;

      expect(response.statusCode).toBe(200);
      expect(String(body.positionKey)).toHaveLength(24);
      expect(body.moves).toEqual([
        {
          uci: "e2e4",
          games: 5,
          whiteWins: 3,
          draws: 1,
          blackWins: 1,
          avgOpponentRating: 2070,
        },
        {
          uci: "d2d4",
          games: 1,
          whiteWins: 0,
          draws: 0,
          blackWins: 1,
          avgOpponentRating: 1800,
        },
      ]);
      expect(body.recentGames).toMatchObject([
        { gameId: "g4", uci: "e2e4", playedAt: 300 },
        { gameId: "g1", uci: "e2e4", playedAt: 200 },
        { gameId: "g2", uci: "e2e4", playedAt: 190 },
        { gameId: "g3", uci: "d2d4", playedAt: 180 },
      ]);
    } finally {
      db.close();
    }
  });

  it("reuses immutable game metadata across general and player opening revisits", async () => {
    const { db, queries, service } = setup("lichess-packed-v3");
    try {
      await service.handle(request());
      const first = await service.handle(
        request({ username: "alice", color: "white", speeds: "1", minRating: "1700" }),
      );
      const second = await service.handle(
        request({ username: "alice", color: "white", speeds: "1", minRating: "1700" }),
      );

      expect(second.body).toBe(first.body);
      expect(queries.filter((sql) => sql.includes("from opening_games g"))).toHaveLength(1);
      expect(queries.filter((sql) => sql.includes("from player_total"))).toHaveLength(2);
    } finally {
      db.close();
    }
  });

  it("uses site ratings and verified archive links for games with archive metadata", async () => {
    const { db, service } = setup("lichess-packed-v4");
    try {
      db.exec(`
        create table opening_archive_games (
          game_key integer primary key, white_rating_tenths integer, black_rating_tenths integer,
          white_name text, black_name text
        );
        insert into opening_archive_games values (1, 18124, 19357, 'renamed-alice', null);
      `);
      const response = await service.handle(request());
      const { recentGames } = JSON.parse(response.body);
      expect(recentGames).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            gameId: "g1",
            white: "renamed-alice",
            black: "bob",
            whiteRating: 1812.4,
            blackRating: 1935.7,
            archived: true,
          }),
          expect.objectContaining({
            gameId: "g2",
            whiteRating: null,
            blackRating: null,
            archived: false,
          }),
        ]),
      );
    } finally {
      db.close();
    }
  });

  it("filters packed rows by month and resolves aliases for player payloads", async () => {
    const { db, service } = setup();
    try {
      const feb = await service.handle(request({ startDate: "2026-02", endDate: "2026-02" }));
      expect(JSON.parse(feb.body).moves).toMatchObject([{ uci: "e2e4", games: 2 }]);

      const player = await service.handle(
        request({ username: "old-alice", color: "white", speeds: "1" }),
      );
      expect(JSON.parse(player.body).moves).toEqual([
        {
          uci: "e2e4",
          games: 2,
          whiteWins: 1,
          draws: 1,
          blackWins: 0,
          avgOpponentRating: 2050,
        },
      ]);
    } finally {
      db.close();
    }
  });

  it("uses v2 lifetime payloads without also counting their monthly rows", async () => {
    const { db, service } = setup("lichess-packed-v2");
    try {
      const response = await service.handle(request({ speeds: "1" }));
      expect(response.statusCode).toBe(200);
      expect(JSON.parse(response.body).moves).toMatchObject([
        { uci: "e2e4", games: 5 },
        { uci: "d2d4", games: 1 },
      ]);
    } finally {
      db.close();
    }
  });

  it("supports exact 50-point rating boundaries and opponent aggregates in v3", async () => {
    const { db, service } = setup("lichess-packed-v3");
    try {
      const player = await service.handle(
        request({ username: "alice", color: "white", speeds: "1", minRating: "1700" }),
      );
      expect(player.statusCode).toBe(200);
      expect(JSON.parse(player.body).moves).toEqual([
        {
          uci: "e2e4",
          games: 1,
          whiteWins: 1,
          draws: 0,
          blackWins: 0,
          avgOpponentRating: 1700,
        },
      ]);

      const opponent = await service.handle(
        request({
          username: "alice",
          opponent: "old-bob",
          color: "white",
          speeds: "1",
          minRating: "1700",
        }),
      );
      expect(opponent.statusCode).toBe(200);
      expect(JSON.parse(opponent.body).moves).toMatchObject([{ uci: "e2e4", games: 1 }]);

      const aboveBoundary = await service.handle(
        request({ username: "alice", color: "white", speeds: "1", minRating: "1750" }),
      );
      expect(JSON.parse(aboveBoundary.body).moves).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("combines Goldenbuzzer's indexed names for player and opponent lookups", async () => {
    const { db, service } = setup("lichess-packed-v3");
    try {
      const key = positionKeyHex(FEN);
      db.exec(`
        update opening_names set name='bijiy' where name_id=1;
        insert into opening_names values (3,'goldenbuzzer1');
        update opening_index_meta set value='{"goldenbuzzer":"bijiy","thebiggb123":"bijiy"}'
          where key='aliases';
        insert into player_month values (3,0,1,X'${key}',202601,X'${PLAYER_EXACT_RATINGS}');
        insert into player_opponent_month values
          (2,1,0,1,X'${key}',202601,X'${PLAYER_EXACT_RATINGS}'),
          (2,3,0,1,X'${key}',202601,X'${PLAYER_EXACT_RATINGS}');
      `);
      const players = await service.handle({
        path: "/api/opening-players",
        params: new URLSearchParams(),
      });
      expect(JSON.parse(players.body)).toEqual({ players: ["bijiy"] });

      for (const username of ["goldenbuzzer", "bijiy", "goldenbuzzer1", "thebiggb123"]) {
        const response = await service.handle(request({ username, color: "white", speeds: "1" }));
        expect(JSON.parse(response.body).moves).toMatchObject([{ uci: "e2e4", games: 4 }]);
      }
      const opponent = await service.handle(
        request({ username: "bob", opponent: "goldenbuzzer", color: "white", speeds: "1" }),
      );
      expect(JSON.parse(opponent.body).moves).toMatchObject([{ uci: "e2e4", games: 4 }]);
    } finally {
      db.close();
    }
  });

  it("uses the player directory and rejects filters the packed index cannot reproduce", async () => {
    const { db, service } = setup();
    try {
      const players = await service.handle({
        path: "/api/opening-players",
        params: new URLSearchParams(),
      });
      expect(JSON.parse(players.body)).toEqual({ players: ["alice"] });

      const unsupportedFilters: Record<string, string>[] = [
        { opponent: "bob" },
        { minRating: "1800" },
      ];
      for (const filter of unsupportedFilters) {
        const response = await service.handle(request({ username: "alice", ...filter }));
        expect(response.statusCode).toBe(400);
        expect(JSON.parse(response.body)).toMatchObject({ code: "unsupported_filter" });
      }
    } finally {
      db.close();
    }
  });
});
