import { makeFen } from "chessops/fen";
import assert from "node:assert/strict";
import test from "node:test";

import { aliases, handleCommand } from "./commands.js";
import { getEloAnswer, sampleEloGames } from "./elo-archive.js";
import { openingGameBatches, openingMatches, parseEloOpening } from "./elo-openings.js";
import { buildEloReplay, positionAtPly } from "./elo-replay.js";
import { findEloTournaments } from "./elo-tournaments.js";
import { handleMoveCommand } from "./guess-the-move.js";
import { openGames } from "./games.js";
import { guessMove } from "./move-quiz-positions.js";
import { bareMoveGuess, publishDueTheoryRound } from "./quiz-commands.js";
import {
  eloResultPages,
  handleEloCommand,
  parseEloRating,
  parseEloRoundOptions,
  publishEloResults,
  publishEloWarning,
  scoreEloGuess,
} from "./guess-the-elo.js";

test("archived clock times drive the replay and guesses do not swap White and Black", async (t) => {
  const game = {
    game_id: "aBcDe123",
    result: 1,
    player_1: "opabinia",
    player_2: "maxwellssilvrhammer",
    p1_before_rating: 2200.2,
    p2_before_rating: 2310.4,
    p1_before_rd: 99.9,
    p2_before_rd: 100,
    time_control: "3+0",
    moves: ["e2e4", "e7e5", "g1f3"],
    clocks: [179_740, 178_900, 179_540],
    move_ts: [1000, 2200, 2400],
    game_index: 3,
    start_ts: 0,
  };
  const replay = buildEloReplay(game);
  assert.equal(replay.frames.length, 10);
  assert.deepEqual(replay.delays, [180, 40, 40, 1120, 40, 40, 120, 40, 40, 5000]);
  assert(replay.frames[1].includes('#wP" transform="translate(204 306)'));
  assert(replay.frames[2].includes('#wP" transform="translate(204 258)'));
  const slowReplay = buildEloReplay({
    ...game,
    clocks: [178_000, 176_000, 158_000],
    move_ts: [1000, 5000, 25_000],
  });
  assert.deepEqual(slowReplay.delays, [320, 40, 40, 720, 40, 40, 1920, 40, 40, 5000]);
  assert(!replay.frames.some((image) => image.includes(game.player_2)));

  const answer = await getEloAnswer(game, async ({ username }) =>
    username === game.player_2 ? [{ username, alias: "NotSoNatso" }] : [],
  );
  const scores = scoreEloGuess(answer, [2300, 2180], ["notsonatso", "maxwell"]);
  assert.deepEqual(
    scores.map(({ difference, match }) => [difference, match]),
    [
      [10, true],
      [20, false],
    ],
  );
  assert.equal(scoreEloGuess(answer, [2310, 2200], ["maxwell"])[0].match, true);
  assert.equal(scoreEloGuess(answer, [2310, 2200], ["maxwel"])[0].points, 150);
  assert.equal(scoreEloGuess(answer, [2310, 2200], ["nostonatso"])[0].match, true);
  assert.equal(scoreEloGuess(answer, [2310, 2200], ["not_so_natsoo"])[0].match, true);
  assert.equal(scoreEloGuess(answer, [2310, 2200], ["elsewhere"])[0].match, false);
  assert.equal(scoreEloGuess(answer, [2310, 2200], ["opabnia"])[0].match, false);

  const games = openGames(":memory:");
  t.after(games.close);
  const cutoff = 65_000;
  games.eloRounds.save("channel", "round", answer, cutoff);
  const guess = { event: "guess", ratings: [2300, 2180], names: ["notsonatso", null] };
  assert.deepEqual(games.eloRounds.guess("channel", "alice", guess, 1), { accepted: true });
  assert.ok(games.eloRounds.guess("channel", "alice", { ...guess, event: "repeat" }, 3).error);
  assert.deepEqual(games.eloRounds.guess("channel", "bob", { ...guess, event: "other" }, 4), {
    accepted: true,
  });
  assert.deepEqual(games.eloRounds.due(cutoff - 1), []);
  assert.ok(games.eloRounds.guess("channel", "cara", guess, cutoff).error);
  const [round] = games.eloRounds.due(cutoff);
  const results = eloResultPages(round)[0];
  assert.match(results, /247 pts.*50 player bonus.*🎯 ·/);
  assert.match(results, /White.*2310\?/);
  assert.doesNotMatch(results, /Black.*2200\?/);
  assert.match(results, /2300 \/ 2180/);
  assert.match(results, /View original game.*<t:1:D>/);
  const fuzzy = eloResultPages({
    ...round,
    guesses: { alice: { ...guess, names: ["maxwel"] } },
  })[0];
  assert.match(fuzzy, /50 player bonus.*🎯 ·/);
  const exact = eloResultPages({
    ...round,
    guesses: { alice: { ...guess, names: ["maxwel", "opabinia"] } },
  })[0];
  assert.match(exact, /100 player bonus.*🎯🎊 ·/);
  const sent = [];
  await publishEloResults(games.eloRounds, { send: async (payload) => sent.push(payload) }, round);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /2310/);
  assert.equal(games.balance("alice"), 0);
  assert.deepEqual(games.eloRounds.due(cutoff), []);
});

test("GTE rewards close guesses at multiple ranks and credits each round once", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const rounds = games.eloRounds;
  const answer = {
    gameId: "game",
    playedAt: 1000,
    white: { name: "White", elo: 2300, aliases: ["white"], provisional: false },
    black: { name: "Black", elo: 2200, aliases: ["black"], provisional: false },
  };
  const cutoff = 65_000;
  const cases = [
    { id: "close", ratings: [2200, 2225], amount: 3, names: ["White", "Black"], others: [2, 2] },
    {
      id: "very-close",
      ratings: [2275, 2225],
      amount: 6,
      names: ["White", "Black"],
      others: [3, 2],
    },
    { id: "one-miss", ratings: [2199, 2200], amount: 0, names: ["White", "Black"] },
  ];
  let balance = 0;
  let secondBalance = 0;
  let thirdBalance = 0;
  for (const { id, ratings, amount, names = [null, null], others } of cases) {
    rounds.save("channel", id, answer, cutoff);
    rounds.guess("channel", "winner", { event: "a", ratings, names }, 1);
    const secondRatings = others ? [2290, 2210] : [2200, 2100];
    const thirdRatings = others ? [2275, 2225] : [1800, 1800];
    rounds.guess("channel", "second", { event: "b", ratings: secondRatings, names: [] }, 1);
    rounds.guess("channel", "third", { event: "c", ratings: thirdRatings, names: [] }, 1);
    const [round] = rounds.due(cutoff);
    await assert.rejects(
      publishEloResults(
        rounds,
        {
          send: async () => {
            throw new Error("Discord unavailable");
          },
        },
        round,
      ),
      /Discord unavailable/,
    );
    balance += amount;
    assert.equal(games.balance("winner"), balance);
    const sent = [];
    await publishEloResults(rounds, { send: async (payload) => sent.push(payload) }, round);
    if (amount)
      assert.match(sent[0].content, new RegExp(`<@winner> earned .+ \\*\\*${amount}\\*\\*`));
    else assert.doesNotMatch(sent[0].content, /earned/);
    assert.equal(games.balance("winner"), balance);
    if (others) {
      const [secondPrize, thirdPrize] = others;
      assert.match(sent[0].content, new RegExp(`<@second>.*\\*\\*\\+${secondPrize}\\*\\*`));
      assert.match(sent[0].content, new RegExp(`<@third>.*\\*\\*\\+${thirdPrize}\\*\\*`));
      secondBalance += secondPrize;
      thirdBalance += thirdPrize;
    }
    assert.equal(games.balance("second"), secondBalance);
    assert.equal(games.balance("third"), thirdBalance);
    assert.deepEqual(rounds.due(cutoff), []);
  }
});

test("GTE accepts game modes, custom submission time, and compact ratings", () => {
  assert.deepEqual(parseEloRoundOptions(["wr", "--time", "90s"]), {
    mode: "wolfrandom",
    timeControl: undefined,
    duration: 90_000,
  });
  assert.deepEqual(parseEloRoundOptions(["3+2", "--time=2m", "blitz"]), {
    mode: "blitz",
    timeControl: "3+2",
    duration: 120_000,
  });
  assert.equal(parseEloRoundOptions(["ultra"]).duration, 45_000);
  assert.equal(parseEloRoundOptions(["bullet", "0s"]), null);
  assert.deepEqual(
    ["2k", "1900", "2.1k", "2.1", "21", "19"].map(parseEloRating),
    [2000, 1900, 2100, 2100, 2100, 1900],
  );
});

test("move quizzes continue on the same side and stop at a position at or below −6", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const game = {
    game_id: "aBcDe231",
    mode: "blitz",
    source: "lobby",
    result: 0,
    player_1: "white_player",
    player_2: "black_player",
    p1_before_rating: 2000,
    p2_before_rating: 2100,
    p1_before_rd: 100,
    time_control: "3+0",
    start_ts: 1_790_000_000_000,
    moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6"],
    clocks: [175_000, 177_000, 174_000, 176_000, 173_000, 175_000],
  };
  const fenAt = (ply) => makeFen(positionAtPly(game, ply).position.toSetup());
  t.mock.method(globalThis, "fetch", async (_url, { body }) => {
    const { fens } = JSON.parse(body);
    assert.equal(fens.length, 1);
    const [fen] = fens;
    if (fen === fenAt(4)) return Response.json({ positions: { [fen]: { score: -600 } } });
    assert.equal(fen, fenAt(2));
    return Response.json({
      positions: {
        [fen]: {
          key: "e4-e5",
          score: -599,
          best_move: "g1f3",
          moves: [{ uci: "g1f3", score: -599 }],
        },
      },
    });
  });
  const position = positionAtPly(game, 0).position;
  assert.equal(guessMove(position, "e4"), "e4");
  assert.equal(guessMove(position, "e2e4"), "e4");
  assert.equal(guessMove(position, "e5"), null);
  games.moveRounds.save("room", { game, ply: 0, revealed: false });
  const message = (id) => ({ id, channelId: "room" });
  const reply = async (_message, content, files) => ({ content, files });
  const answer = await handleMoveCommand(games.moveRounds, message("answer"), ["e4"], reply);
  assert.match(answer.content, /Correct.*White played \*\*e4\*\*/);
  assert.equal(games.moveRounds.current("room").ply, 0);
  const next = await handleMoveCommand(games.moveRounds, message("next"), ["c"], reply);
  assert.match(next.content, /White to move.*Move 2/);
  assert.match(
    next.files[0].description,
    /White is white_player \(2000\?\).*Black is black_player/,
  );
  assert.match(next.content, /Guess with \`Nf3\` or \`.gtm Nf3\`\./);
  assert.doesNotMatch(next.content, /g1f3|gtm c/);
  assert.equal(games.moveRounds.current("room").game.game_id, game.game_id);
  assert.equal(games.moveRounds.current("room").ply, 2);
  const end = await handleMoveCommand(games.moveRounds, message("end"), ["c"], reply);
  assert.match(end.content, /White played \*\*Nf3\*\*.*next position doesn’t qualify/s);
  assert.match(end.content, /View original.*<t:1790000000:D>/);
  assert.equal(games.moveRounds.current("room").ply, 2);
  assert.equal(games.moveRounds.current("room").stopped, true);

  games.moveRounds.save("room", { game, kind: "gtt", ply: 0 });
  const theory = await handleCommand(
    { games },
    { ...message("theory"), author: { id: "host" }, reply: async (payload) => payload },
    "gc",
    [],
  );
  assert.doesNotMatch(theory.content, /(?:White|Black) to move|· Move \d+/);
  assert.match(theory.content, /1 minute.*to guess/);
  assert.doesNotMatch(theory.content, /atomicdb\/explore/);
  assert.equal(games.moveRounds.current("room").ply, 2);
  const move = bareMoveGuess(games, { channelId: "room", content: " Nf3 " });
  assert.equal(move, "Nf3");
  const reveal = await handleCommand(
    { games },
    { ...message("theory-guess"), author: { id: "host" }, reply: async (payload) => payload },
    "guess",
    [move],
  );
  assert.match(reveal.content, /1st best.*View position on AtomicDB.*atomicdb\/explore\/e4-e5\//s);
  assert.equal(bareMoveGuess(games, { channelId: "room", content: "Nf3" }), null);
});

test("GTE sends each countdown warning at most once and only near its threshold", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const rounds = games.eloRounds;
  const cutoff = 120_000;
  rounds.save("room", "round", {}, cutoff);
  const notices = [];
  const channel = { send: async (payload) => notices.push(payload.content) };
  for (const remaining of [63_000, 60_000, 59_999, 45_000, 30_000, 29_999, 10_000, 9000, 0]) {
    const now = cutoff - remaining;
    const [round] = rounds.upcoming(now);
    if (round) await publishEloWarning(rounds, channel, round, now);
  }
  assert.deepEqual(notices, [
    "Guess the Elo closes in **1 minute**.",
    "Guess the Elo closes in **30 seconds**.",
    "Guess the Elo closes in **10 seconds**.",
  ]);
});

test("only the GTE starter or Seaside can end a round early", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const rounds = games.eloRounds;
  const answer = { white: { name: "white", elo: 2000 }, black: { name: "black", elo: 2100 } };
  const expires = Date.now() + 90_000;
  let stopped = 0;
  const links = new Map([["seaside-discord", "seaside_tiramisu"]]);
  const stop = (user, channel, messageChannel) =>
    handleEloCommand(
      rounds,
      { author: { id: user }, channelId: channel, channel: messageChannel },
      "gte",
      ["stop"],
      (_message, content) => content,
      { links, onStop: () => stopped++ },
    );

  rounds.save("first", "round-1", answer, expires, "host");
  assert.match(await stop("other", "first"), /Only the round starter or Seaside/);
  assert.equal(rounds.current("first").expires_at, expires);
  assert.equal(stopped, 0);
  await stop("host", "first");
  assert.equal(stopped, 1);
  assert.ok(rounds.guess("first", "other", { event: "late" }).error);
  assert.equal(rounds.due()[0].round_id, "round-1");

  rounds.save("second", "round-2", answer, expires, "other");
  await stop("seaside-discord", "second");
  assert.equal(stopped, 2);
  assert(rounds.due().some(({ round_id }) => round_id === "round-2"));

  rounds.save("legacy", "round-3", answer, expires);
  await stop("legacy-host", "legacy", {
    messages: { fetch: async () => ({ author: { id: "legacy-host" } }) },
  });
  assert.equal(stopped, 3);
});

test("an exact 3+2 request uses the Blitz archive and rejects other game clocks", async () => {
  const sameClock = {
    mode: "blitz",
    time_control: "3+2",
    ratings_are_per_game: true,
    p1_before_rating: 2100,
    p2_before_rating: 2000,
    player_1: "alice",
    player_2: "bob",
    moves: Array(20).fill("e2e4"),
    clocks: Array(20).fill(180_000),
  };
  const games = await sampleEloGames({ timeControl: "3+2" }, async (params) => {
    if (params.resource === "matches") {
      assert.equal(params.mode, "blitz");
      assert.equal(params.timeControl, "3+2");
      return { total: 1, rows: [{ games: ["t3st0001", "t3st0002"] }] };
    }
    return params.gameId === "t3st0001" ? sameClock : { ...sameClock, time_control: "5+0" };
  });
  assert.deepEqual(games, [sameClock]);
});

test("GTE does not award name bonuses for ambiguous spellings or short near-matches", () => {
  const answer = {
    white: { elo: 2200, aliases: ["wolfram", "noz"] },
    black: { elo: 2300, aliases: ["wolfrem"] },
  };
  assert.deepEqual(
    scoreEloGuess(answer, [2200, 2300], ["wolfrim", "wolfrim"]).map(({ match }) => match),
    [false, false],
  );
  assert.deepEqual(
    scoreEloGuess(answer, [2200, 2300], ["wolfrem", "wolfrem"]).map(({ match }) => match),
    [false, true],
  );
  assert.equal(scoreEloGuess(answer, [2200, 2300], ["now"])[0].match, false);
  assert.equal(scoreEloGuess(answer, [2200, 2300], ["noz"])[0].match, true);
});

test("GTE combines archive filters and verifies the requested opening sequence", async () => {
  const parsed = parseEloRoundOptions([
    "blitz",
    "maxwell",
    "-y",
    "2023",
    "-o",
    "nh3d4",
    "--time",
    "90s",
  ]);
  assert.equal(parsed.mode, "blitz");
  assert.equal(parsed.player, "maxwell");
  assert.equal(parsed.year, 2023);
  assert.equal(parsed.duration, 90_000);
  assert.deepEqual(parsed.opening.moves, ["g1h3", "h7h6", "d2d4"]);
  assert.deepEqual(parseEloOpening("g4g5").moves, ["g2g4", "g7g5"]);
  assert.deepEqual(parseEloRoundOptions(["-o", "g4", "g5", "-y", "2023"]).opening.moves, [
    "g2g4",
    "g7g5",
  ]);
  assert(openingMatches({ moves: ["g1h3", "h7h6", "d2d4", "e7e6"] }, parsed.opening));
  assert(!openingMatches({ moves: ["d2d4", "h7h6", "g1h3", "e7e6"] }, parsed.opening));

  const hyper = parseEloRoundOptions(["-o", "nh3d4", "-tc", "hyper"]);
  assert.equal(hyper.mode, "hyperbullet");
  assert.deepEqual(hyper.opening.moves, parsed.opening.moves);
  assert.equal(parseEloRoundOptions(["-tc", "3+2"]).timeControl, "3+2");
  assert.equal(parseEloRoundOptions(["-tc", "unknown-mode"]), null);

  const games = openingGameBatches({ opening: hyper.opening, mode: hyper.mode }, async (url) => {
    assert.equal(new URL(url).searchParams.get("speeds"), "2");
    return { ok: true, json: async () => ({ recentGames: [{ gameId: "AbcD1234" }] }) };
  });
  assert.deepEqual((await games.next()).value, ["AbcD1234"]);

  const tournament = parseEloRoundOptions(["-t", "acl", "2026"]);
  const catalog = [
    {
      id: "acl-s1",
      series_key: "acl",
      series_name: "Atomic Chess League",
      title: "ACL Season 1",
      year: 2025,
    },
    {
      id: "acl-s2",
      series_key: "acl",
      series_name: "Atomic Chess League",
      title: "ACL Season 2",
      year: 2026,
    },
  ];
  assert.deepEqual(tournament.tournament, { name: "acl", year: 2026 });
  assert.deepEqual(
    await findEloTournaments(
      tournament.tournament.name,
      tournament.tournament.year,
      async () => catalog,
    ),
    [catalog[1]],
  );
});

test("during an active GTE round, ratings after .gte are stored as a guess", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const rounds = games.eloRounds;
  rounds.save("room", "round", {}, Date.now() + 55_000);
  const reactions = [];
  const reply = async (_message, content) => content;
  await handleEloCommand(
    rounds,
    {
      id: "guess",
      channelId: "room",
      author: { id: "player" },
      react: async (emoji) => reactions.push(emoji),
    },
    "gte",
    ["2k", "19", "-", "maxwell"],
    reply,
  );
  assert.deepEqual(reactions, ["👍"]);
  assert.deepEqual(rounds.current("room").guesses.player.ratings, [2000, 1900]);
  assert.deepEqual(rounds.current("room").guesses.player.names, [null, "maxwell"]);
});

test("GTE uses kekwbrug only in the last ten seconds and falls back if unavailable", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const rounds = games.eloRounds;
  const closesAt = Date.now() + 20_000;
  rounds.save("room", "round", {}, closesAt);
  const reactFor = async (user, millisecondsRemaining, fails = false) => {
    const reactions = [];
    await handleEloCommand(
      rounds,
      {
        id: user,
        author: { id: user },
        channelId: "room",
        createdTimestamp: closesAt - millisecondsRemaining,
        react: async (emoji) => {
          reactions.push(emoji);
          if (fails && emoji !== "👍") throw new Error("Emoji unavailable");
        },
      },
      "guess",
      ["2k", "19"],
      (_message, content) => content,
    );
    return reactions;
  };
  assert.deepEqual(await reactFor("early", 10_001), ["👍"]);
  assert.deepEqual(await reactFor("late", 10_000), ["kekwbrug:1399623820297633792"]);
  assert.deepEqual(await reactFor("fallback", 1, true), ["kekwbrug:1399623820297633792", "👍"]);
});

test("Only one quiz can run in a channel, with shared guess and continue commands", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const game = {
    game_id: "aBcDe123",
    time_control: "3+0",
    moves: ["e2e4", "e7e5"],
    clocks: [179_000, 178_000],
  };
  const call = (id, command, args) =>
    handleCommand(
      { games },
      {
        id,
        channelId: "quiz-room",
        author: { id: "host" },
        reply: async (payload) => payload,
        react: async () => {},
      },
      aliases.get(command) ?? command,
      args,
    );
  games.moveRounds.save("quiz-room", { game, ply: 0, hostId: "host", revealed: false });
  assert.match((await call("elo-block", "gte", [])).content, /Guess the Move is active/);
  const bare = (content) => bareMoveGuess(games, { channelId: "quiz-room", content });
  assert.equal(bare("e5"), null);
  assert.equal(bare("e4 e5"), null);
  assert.equal(bare("e4"), "e4");
  assert.match((await call("move-guess", "g", [bare("e4")])).content, /Correct.*White played/);
  assert.match((await call("move-next", "gc", [])).content, /End of game/);

  games.moveRounds.save("quiz-room", {
    game,
    kind: "gtt",
    ply: 0,
    hostId: "host",
    source: "AtomicDB",
    atomicDbKey: "starting-position",
    moves: ["Nf3", "Nh3", "e3", "d4", "e4"].map((san) => ({ san, evaluation: "+0.20" })),
  });
  assert.match((await call("gtm-block", "gtm", [])).content, /Guess the Theory is active/);
  const theoryGuess = await call("theory-guess", "gtt", ["e2e4", "+0.30"]);
  assert.match(theoryGuess.content, /e4.*5th best.*eval guess `\+0\.3` · off by 0\.10.*AtomicDB/);
  assert.match(theoryGuess.content, /Evals for White\*\*\n1\. Nf3 · `\+0\.20`\n2\. Nh3/);
  assert.match(theoryGuess.content, /\n5\. \*\*e4\*\* · `\+0\.20`\n/);
  assert.doesNotMatch(theoryGuess.content, /Type \`\.gc\` to continue/);
  await call("theory-stop", "gtt", ["end"]);

  games.eloRounds.save("quiz-room", "elo-round", {}, Date.now() + 60_000);
  assert.match(
    (await call("move-block", "gtm", ["-tc", "hyper"])).content,
    /Guess the Elo is active/,
  );
  assert.equal(await call("elo-guess", "g", ["2k", "19"]), undefined);
  assert.deepEqual(games.eloRounds.current("quiz-room").guesses.host.ratings, [2000, 1900]);
});

test("timed theory groups reveal all guesses before advancing and stop after an empty round", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  t.mock.timers.enable({ apis: ["Date"], now: 100_000 });
  const options = { theory: true, theoryGroup: true };
  assert.equal(parseEloRoundOptions([], options).duration, 30_000);
  const custom = parseEloRoundOptions(["-t", "45", "-t", "awc", "2026"], options);
  assert.equal(custom.duration, 45_000);
  assert.deepEqual(custom.tournament, { name: "awc", year: 2026 });

  const game = {
    game_id: "aBcDe123",
    time_control: "3+0",
    player_1: "white_player",
    player_2: "black_player",
    moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6"],
  };
  const seenPosition = makeFen(positionAtPly(game, 2).position.toSetup()).split(" ", 4).join(" ");
  const sent = [];
  const channel = {
    id: "room",
    send: async (payload) => {
      sent.push(payload);
      return { id: String(sent.length) };
    },
  };
  games.moveRounds.save(channel.id, {
    game,
    kind: "gttg",
    ply: 0,
    duration: custom.duration,
    expiresAt: 145_000,
    roundId: "first",
    hostId: "host",
    guesses: {},
    source: "AtomicDB",
    atomicDbKey: "opening",
    recentPositions: [seenPosition],
    moves: [
      { san: "d4", evaluation: "+1.10" },
      { san: "e4", evaluation: "+0.90" },
      { san: "Nf3", evaluation: "+0.50" },
    ],
  });
  t.mock.method(globalThis, "fetch", async (_url, { body }) => {
    const [fen] = JSON.parse(body).fens;
    return Response.json({
      positions: {
        [fen]: { key: "next", score: 300, moves: [{ uci: "g1f3", score: 300 }] },
      },
    });
  });
  const call = (user, command, args = []) =>
    handleCommand(
      { games },
      { id: user, channelId: channel.id, author: { id: user }, reply: async (payload) => payload },
      command,
      args,
    );
  const poll = () => publishDueTheoryRound(games.moveRounds, channel.id, async () => channel);
  assert.equal(
    bareMoveGuess(games, { content: "e4", channelId: channel.id, author: { id: "11" } }),
    "e4",
  );
  const invalid = await call("11", "guess", ["e4", "not-an-eval"]);
  assert.match(invalid.content, /Eval estimates are optional/);
  await call("11", "guess", ["e4", "-0.10"]);
  const waiting = games.moveRounds.current(channel.id);
  assert.deepEqual(waiting.guesses["11"], { san: "e4", estimate: -0.1 });
  await poll();
  assert.equal(sent.length, 0);
  assert.deepEqual(games.moveRounds.dueTheoryRounds(Date.now()), []);
  t.mock.timers.setTime(135_000);
  assert.deepEqual(games.moveRounds.dueTheoryRounds(Date.now()), [channel.id]);
  await poll();
  await poll();
  assert.match(sent[0].content, /10 seconds left/);
  const warned = games.moveRounds.current(channel.id);
  games.moveRounds.save(channel.id, { ...warned, guesses: { ...warned.guesses, 22: "Nf3" } });
  t.mock.timers.setTime(145_000);
  assert.deepEqual(games.moveRounds.dueTheoryRounds(Date.now()), [channel.id]);
  assert.equal(bareMoveGuess(games, { content: "e4", channelId: channel.id }), null);
  await poll();
  assert.match(
    sent[1].content,
    /<@11>.*2nd best · eval guess `-0\.1` · off by 1\.00\n<@22>.*3rd best/,
  );
  assert.doesNotMatch(sent[2].content, /(?:White|Black) to move|· Move \d+/);
  assert.match(sent[2].content, /45s.*to guess/);
  const next = games.moveRounds.current(channel.id);
  assert.equal(next.ply, 2);
  assert.match(sent[2].content, /White.*white_player.*Black.*black_player/);
  assert.equal(next.expiresAt, 190_000);
  assert.deepEqual(next.guesses, {});

  t.mock.timers.setTime(190_000);
  await poll();
  assert.match(sent[3].content, /No guesses/);
  assert.equal(games.moveRounds.current(channel.id).stopped, true);
  assert.deepEqual(games.moveRounds.dueTheoryRounds(Date.now()), []);
  await poll();
  assert.equal(sent.length, 4);
});

test("a newer theory start replaces an in-flight start and advances after a guess", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const game = {
    game_id: "t3st0001",
    time_control: "3+2",
    mode: "blitz",
    start_ts: Date.UTC(2023, 6, 1),
    player_1: "alice",
    player_2: "bob",
    p1_before_rating: 2100,
    p2_before_rating: 2000,
    ratings_are_per_game: true,
    moves: [
      "e2e4",
      "e7e5",
      "g1f3",
      "b8c6",
      "f1b5",
      "a7a6",
      "b5a4",
      "g8f6",
      "d2d3",
      "f8e7",
      "c2c3",
      "b7b5",
      "a4c2",
      "d7d6",
      "b1d2",
      "c8g4",
    ],
    clocks: Array(16).fill(180_000),
  };
  const fenAt = (ply) => makeFen(positionAtPly(game, ply).position.toSetup());
  const firstCount = Promise.withResolvers();
  const releaseFirst = Promise.withResolvers();
  let advancing = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const endpoint = new URL(url);
    if (endpoint.pathname === "/api/atomicdb-analysis") {
      const { fens } = JSON.parse(init.body);
      const ply = advancing ? 10 : 8;
      return Response.json({
        positions: Object.fromEntries(
          fens.map((fen) => [
            fen,
            fen === fenAt(ply)
              ? { key: String(ply), score: 90, moves: [{ uci: game.moves[ply], score: 90 }] }
              : { score: -600 },
          ]),
        ),
      });
    }
    const params = endpoint.searchParams;
    if (params.get("resource") === "game") return Response.json(game);
    if (params.get("timeControl") === "3+0") {
      firstCount.resolve();
      await releaseFirst.promise;
    }
    return Response.json({ total: 1, rows: [{ games: [game.game_id] }] });
  });
  const replies = [];
  const boards = [];
  const call = (id, command, args) =>
    handleCommand(
      { games },
      {
        id,
        channelId: "room",
        author: { id: "host" },
        reply: async (payload) => {
          replies.push([id, payload]);
          return payload;
        },
        channel: {
          send: async (payload) => {
            boards.push(payload);
            return payload;
          },
        },
      },
      command,
      args,
    );
  const first = call("old", "gtt", ["3+0", "-y", "2023"]);
  await firstCount.promise;
  const second = call("new", "gtt", ["3+2", "-y", "2023"]);
  releaseFirst.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(
    replies.map(([id]) => id),
    ["new"],
  );
  assert.equal(games.moveRounds.current("room").ply, 8);
  advancing = true;
  await call("answer", "guess", ["d3"]);
  assert.match(replies.at(-1)[1].content, /1st best/);
  assert.match(boards[0].content, /1 minute.*to guess/);
  assert.equal(games.moveRounds.current("room").ply, 10);
});

test("theory reveals the recorded rank and evaluation of a move outside the top five", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const game = { game_id: "aBcDe123", time_control: "3+0", moves: ["e2e4", "e7e5"] };
  const moves = ["Nf3", "Nh3", "e3", "d4", "e4"].map((san) => ({ san, evaluation: "+1.00" }));
  games.moveRounds.save("room", {
    game,
    kind: "gtt",
    ply: 0,
    moves,
    source: "AtomicDB",
    atomicDbKey: "position",
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(url, /atomicdb\/api\/query/);
    return Response.json({
      best_move: "g1f3",
      moves: ["g1f3", "g1h3", "e2e3", "d2d4", "e2e4", "b1c3"].map((uci, index) => ({
        uci,
        score: 288 - index * 20,
      })),
    });
  });
  const result = await handleCommand(
    { games },
    { id: "guess", channelId: "room", author: { id: "host" }, reply: async (payload) => payload },
    "guess",
    ["Nc3", "-8.2"],
  );
  assert.match(result.content, /Nc3.*6th best · `\+1\.88` · eval guess `-8\.2` · off by 10\.08/);
  assert.doesNotMatch(result.content, /\n6\. /);
  assert.match(result.content, /In the game, White played \*\*e4\*\*/);
});

test("a solo theory position closes once when one minute passes without a guess", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  t.mock.timers.enable({ apis: ["Date"], now: 159_999 });
  const channelId = "room";
  games.moveRounds.save(channelId, {
    game: { time_control: "3+0", moves: ["e2e4", "e7e5"] },
    kind: "gtt",
    ply: 0,
    event: "first",
    expiresAt: 160_000,
  });
  const sent = [];
  const poll = () =>
    publishDueTheoryRound(games.moveRounds, channelId, async () => ({
      send: async (payload) => sent.push(payload),
    }));
  await poll();
  assert.equal(bareMoveGuess(games, { channelId, content: "e4" }), "e4");
  t.mock.timers.tick(1);
  assert.equal(bareMoveGuess(games, { channelId, content: "e4" }), null);
  assert.deepEqual(games.moveRounds.dueTheoryRounds(Date.now()), [channelId]);
  await poll();
  await poll();
  assert.equal(sent.length, 1);
  assert.equal(games.moveRounds.current(channelId).stopped, true);
  assert.deepEqual(games.moveRounds.dueTheoryRounds(Date.now()), []);
});

test("a bare black move with an eval ends GTT group when it matches the top move", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const channelId = "black-theory";
  const game = { game_id: "example", time_control: "3+0", moves: ["e2e4", "b8c6", "d2d4", "d7d5"] };
  games.moveRounds.save(channelId, {
    kind: "gttg",
    game,
    ply: 1,
    roundId: "round",
    expiresAt: Date.now() + 30_000,
    guesses: {},
    source: "AtomicDB",
    atomicDbKey: "opening",
    moves: [
      { san: "Nc6", evaluation: "+1.50" },
      { san: "d5", evaluation: "-0.75" },
      { san: "c5", evaluation: "#4" },
    ],
  });
  const message = {
    id: "guess",
    channelId,
    author: { id: "player" },
    content: "nc6 -1.5",
    react: async () => {},
  };
  const bare = bareMoveGuess(games, message);
  assert.equal(bare, "nc6 -1.5");
  await handleCommand({ games }, message, "guess", bare.split(" "));
  assert.equal(
    bareMoveGuess(games, { ...message, content: "d5 0.75", author: { id: "later" } }),
    null,
  );
  const sent = [];
  const poll = () =>
    publishDueTheoryRound(games.moveRounds, channelId, async () => ({
      id: channelId,
      send: async (payload) => sent.push(payload),
    }));
  await poll();
  await poll();
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /<@player> found the top move/);
  assert.match(sent[0].content, /Nc6 · `-1\.50`/);
  assert.match(sent[0].content, /d5 · `\+0\.75`/);
  assert.match(sent[0].content, /c5 · `−#4`/);
  assert.match(sent[0].content, /eval guess `-1\.5` · off by 0\.00/);
  assert.equal(games.moveRounds.current(channelId).stopped, true);
});
