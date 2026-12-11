import assert from "node:assert/strict";
import test from "node:test";

import { loadQuestAccounts, questGameId, questGameProblem } from "./modules/quests/lichess-quests.js";

const quest = { kind: "rapid", startsAt: "2026-12-01T00:00:00Z" };
const game = {
  id: "TJxUmbWK",
  variant: "atomic",
  rated: true,
  createdAt: Date.parse("2026-12-02T00:00:00Z"),
  status: "resign",
  winner: "black",
  moves: "Nf3 d6 e4",
  speed: "rapid",
  players: {
    white: { user: { id: "opponent" }, rating: 2300 },
    black: { user: { id: "claimant" }, rating: 2000 },
  },
};

test("quest game links preserve case and never pass a private player token to the API", () => {
  assert.equal(questGameId("TJxUmbWK"), "TJxUmbWK");
  assert.equal(questGameId("<https://lichess.org/TJxUmbWKxYz0/black#4>"), "TJxUmbWK");
  assert.equal(questGameId("https://lichess.org.example/TJxUmbWK"), undefined);
});

test("the Rapid quest uses pregame ratings and rejects bots or banned opponents", async () => {
  const check = (candidate, eligible = true) =>
    questGameProblem(quest, candidate, "claimant", { checkOpponent: async () => eligible });
  assert.equal(await check(game), undefined);
  assert.match(await check(game, false), /without a ban/);
  const players = { ...game.players, white: { ...game.players.white, rating: 2301 } };
  assert.match(await check({ ...game, players }), /within 300/);
  players.white = { ...game.players.white, user: { id: "opponent", title: "BOT" } };
  assert.match(await check({ ...game, players }), /human players/);
  assert.match(await check({ ...game, createdAt: Date.parse("2026-11-30") }), /before this quest/);
});

test("quest claims require Lichess to identify the game as rated", async () => {
  for (const [kind, speed] of [["rapid", "rapid"], ["d6", "blitz"]]) {
    for (const rated of [false, undefined]) {
      const problem = await questGameProblem(
        { ...quest, kind },
        { ...game, speed, rated },
        "claimant",
        { checkOpponent: async () => assert.fail("Casual games need no opponent lookup") },
      );
      assert.match(problem, /only rated/i);
    }
  }
});

test("quest claims accept linked Lichess aliases on the required side", async () => {
  const blitzQuest = { ...quest, kind: "d6" };
  const blitzGame = { ...game, speed: "blitz" };
  assert.match(await questGameProblem(quest, game, "outsider"), /linked Lichess account/);
  assert.match(
    await questGameProblem(blitzQuest, blitzGame, "outsider"),
    /linked Lichess account/,
  );
  assert.match(await questGameProblem(blitzQuest, blitzGame, "opponent"), /win as Black/);
  assert.equal(await questGameProblem(blitzQuest, blitzGame, "claimant"), undefined);

  const accounts = await loadQuestAccounts("claimant", async (query) => {
    assert.deepEqual(query, { resource: "aliases", username: "claimant" });
    return [
      { username: "claimant", alias: "MyAlt", count_games: "y" },
      { username: "claimant", alias: "CrossSite", count_games: "c" },
      { username: "other", alias: "Outsider", count_games: "y" },
    ];
  });
  const aliasGame = (id, opponent = game.players.white) => ({
    ...blitzGame,
    players: { white: opponent, black: { ...game.players.black, user: { id } } },
  });
  const options = { accounts, checkOpponent: async () => true };
  assert.equal(await questGameProblem(blitzQuest, aliasGame("myalt"), "claimant", options), undefined);
  assert.equal(await questGameProblem(
    quest, { ...aliasGame("myalt"), speed: "rapid" }, "claimant", options,
  ), undefined);
  for (const id of ["crosssite", "outsider"]) {
    assert.match(await questGameProblem(blitzQuest, aliasGame(id), "claimant", options),
      /linked Lichess account/);
  }
  assert.match(await questGameProblem(blitzQuest, aliasGame("myalt", game.players.black), "claimant", options),
    /outside your aliases/);

  const arenaGame = { ...aliasGame("myalt"), arenaTour: { id: "abcd1234" }, clock: { initial: 180, increment: 0 } };
  assert.equal(await questGameProblem(blitzQuest, arenaGame, "claimant", {
    ...options,
    loadArena: async (_candidate, player) => {
      assert.equal(player, "myalt");
      return { players: { white: {}, black: {} } };
    },
  }), undefined);
});

test("the d6 quest caps the opponent's rating minimum at 2200", async () => {
  const blitzQuest = { ...quest, kind: "d6" };
  const check = (black, white) =>
    questGameProblem(blitzQuest, {
      ...game,
      speed: "blitz",
      players: {
        white: { ...game.players.white, rating: white },
        black: { ...game.players.black, rating: black },
      },
    }, "claimant");
  assert.match(await check(2000, 1799), /at least 1800/);
  assert.equal(await check(2000, 1800), undefined);
  assert.match(await check(2500, 2199), /at least 2200/);
  assert.equal(await check(2500, 2200), undefined);
});

test("the d6 quest checks Black’s first move and the effective Arena clock", async () => {
  const arenaGame = { ...game, speed: "blitz", arenaTour: { id: "abcd1234" } };
  const check = (clock, berserkSide, overrides) =>
    questGameProblem(
      { ...quest, kind: "d6" },
      { ...arenaGame, clock, ...overrides },
      "claimant",
      {
        loadArena: async () => ({
          players: { white: {}, black: {}, ...(berserkSide && { [berserkSide]: { berserk: true } }) },
        }),
      },
    );
  const threeZero = { initial: 180, increment: 0 };
  assert.equal(await check(threeZero, null), undefined);
  for (const side of ["white", "black"]) {
    assert.match(await check(threeZero, side), /out of blitz/, side);
  }
  assert.equal(await check({ initial: 360, increment: 0 }, "black"), undefined);
  assert.match(await check(threeZero, null, { moves: "Nf3 d5 d6" }), /first move/);
  assert.match(await check(threeZero, null, { winner: "white" }), /win as Black/);
});
