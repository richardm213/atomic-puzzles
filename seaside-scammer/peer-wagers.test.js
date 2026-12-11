import assert from "node:assert/strict";
import test from "node:test";

import { handleCommand } from "./commands.js";
import { withGameRandomness } from "./game-random.js";
import { openGames } from "./games.js";
import { publishEloResults, settleEloWager, handleEloWagerInteraction } from "./modules/chess/guess-the-elo.js";
import { rollCoinDuel } from "./modules/gambling/coin-duels.js";

const host = "111111111111111111";
const guest = "222222222222222222";
const other = "333333333333333333";
const group = "444444444444444444";
const take = (key, value, work) => withGameRandomness(new Map([[key, value]]), work);
const command = (context, id, user, name, args = []) => handleCommand(context, {
  id, channelId: group, author: { id: user },
  guild: { members: { fetch: async () => ({ user: { bot: false } }) } },
  reply: async (value) => value,
}, name, args);

function setup(t) {
  const games = openGames(":memory:");
  t.after(games.close);
  for (const user of [host, guest, other]) {
    games.creditDiscordCoins({ id: user, discordId: user, amount: 100 });
  }
  return games;
}

test("a named roulette duel settles once at even money and excludes zero", async (t) => {
  const games = setup(t);
  const call = (...args) => command({ games }, ...args);
  const rejected = await call("bad", host, "r", ["duel", "10", "green"]);
  assert.match(rejected.content, /red\|black\|high\|low/);
  await call("offer", host, "rg", ["duel", `<@${guest}>`, "10", "high"]);
  assert.equal(games.balance(host), 90);
  assert.match((await call("wrong", other, "join", [])).content, /invited/);
  assert.match((await call("start", host, "start", [])).content, /accept/);
  await take("0:1:37", 1, () => call("accept", guest, "join", []));
  await call("accept", guest, "join", []);
  assert.deepEqual([games.balance(host), games.balance(guest), games.balance(other)], [110, 90, 100]);
  assert.equal(games.last(host).number, 32);
  assert.equal(games.last(guest).bet, "low");
  assert.equal(games.last(host).change, 10);
  assert.equal(games.betStats(null, "roulette").rounds, 0);
  assert.equal(games.betStats(host, "roulette").rounds, 1);
  for (let index = 1; index <= 36; index++)
    assert.notEqual(take("0:1:37", index, () => rollCoinDuel("roulette", "red")).result.number, 0);
});

test("universal controls join the active roulette lobby and respect who can end it", async (t) => {
  const games = setup(t);
  const call = (...args) => command({ games }, ...args);
  await call("no-lobby", guest, "join", ["10", "black"]);
  assert.equal(games.balance(guest), 100);
  assert.equal(games.groups.current(group), null);

  await call("open", host, "rg", ["10", "red"]);
  await call("choose-bet", guest, "join");
  assert.equal(games.balance(guest), 100);
  await call("join", guest, "join", ["10", "black"]);
  assert.deepEqual(games.groups.current(group).state.seats.map(({ bet }) => bet), ["red", "black"]);
  assert.match((await call("denied", guest, "end")).content, /host/);
  assert.deepEqual([games.balance(host), games.balance(guest)], [90, 90]);
  await call("end", host, "end");
  assert.deepEqual([games.balance(host), games.balance(guest)], [100, 100]);
});

test("open coin offers refund an expired stake and Bet Draw pushes on sevens", (t) => {
  const games = setup(t);
  games.groups.openCoinDuel("offer", group, host, "betflip", 20, "heads", undefined, 1000);
  assert.equal(games.balance(host), 80);
  games.groups.advance(61_000);
  assert.equal(games.balance(host), 100);
  assert.ok(games.groups.answerCoinDuel("late", group, guest, true, "offer", 61_000).error);

  games.groups.openCoinDuel("draw", group, host, "betdraw", 20, "red", undefined, 70_000);
  take("0:52", 5, () => games.groups.answerCoinDuel("accept", group, other, true, "draw", 70_001));
  assert.deepEqual([games.balance(host), games.balance(other)], [100, 100]);
  assert.equal(games.last(other).outcome, "Death card");
});

const answer = {
  gameId: "abcdefgh",
  playedAt: Date.UTC(2026, 0, 1),
  white: { name: "White", elo: 1800, aliases: ["white"], provisional: false },
  black: { name: "Black", elo: 1900, aliases: ["black"], provisional: false },
};
const guess = (event, white, black = 1900) => ({ event, ratings: [white, black], names: [] });

test("a wagered Elo group takes equal stakes, only accepts entrants, and pays one pot", async (t) => {
  const games = setup(t);
  const rounds = games.eloRounds;
  const now = Date.now();
  assert.ok(rounds.openWager(group, "group-round", host, { mode: "group", stake: 30, filters: [] }, now).expiresAt);
  await command({ games }, "join-round", guest, "join");
  await command({ games }, "join-again", guest, "join");
  assert.match((await command({ games }, "try-start", guest, "start")).content, /can’t start/);
  assert.ok(rounds.beginWager(group, "group-round", host, now).starting);
  assert.equal(rounds.startWagerRound(group, "group-round", answer, now + 500, now), true);
  assert.deepEqual([games.balance(host), games.balance(guest), games.balance(other)], [70, 70, 100]);
  assert.ok(rounds.guess(group, other, guess("outside", 1800), now, "group-round").error);
  assert.ok(rounds.guess(group, host, guess("host", 1800), now, "group-round").accepted);
  assert.ok(rounds.guess(group, guest, guess("guest", 1850), now, "group-round").accepted);
  const round = rounds.current(group);
  const settle = (data, winner) => rounds.settleWager(data, winner, now + 500);
  const wagered = settleEloWager({ settleWager: settle }, round);
  assert.deepEqual(wagered.rewards.map(row => ({ ...row })), [{ user: host, amount: 60 }]);
  assert.deepEqual(settleEloWager({ settleWager: settle }, round), {
    refunded: false, rewards: rounds.settleWager(round, null, now + 500).rewards,
  });
  assert.deepEqual([games.balance(host), games.balance(guest), games.balance(other)], [130, 70, 100]);
  const pages = [];
  await publishEloResults({ ...rounds, settleWager: settle }, { send: async ({content}) => pages.push(content) }, round);
  assert.match(pages[0], /won the pot.*60/);
  assert.equal(rounds.current(group).announced, 1);
});

test("a tied or unstarted Elo duel refunds every reserved stake", (t) => {
  const games = setup(t);
  const rounds = games.eloRounds;
  const now = Date.now();
  rounds.openWager(group, "offer", host, { mode: "duel", stake: 20, opponent: guest }, now);
  assert.ok(rounds.joinWager(group, "offer", other, now).error);
  rounds.joinWager(group, "offer", guest, now);
  rounds.beginWager(group, "offer", guest, now);
  rounds.startWagerRound(group, "offer", answer, now + 500, now);
  rounds.guess(group, host, guess("first", 1800), now);
  rounds.guess(group, guest, guess("second", 1800), now);
  const tie = rounds.current(group);
  assert.ok(settleEloWager({settleWager: (round, winner) => rounds.settleWager(round, winner, now + 500)}, tie).refunded);
  assert.deepEqual([games.balance(host), games.balance(guest)], [100, 100]);
  rounds.markPublished(tie, 1, true);

  rounds.openWager(group, "waiting", guest, { mode: "duel", stake: 20 }, now + 500);
  const expired = rounds.current(group);
  assert.ok(rounds.settleWager(expired, null, expired.expires_at).refunded);
  assert.equal(games.balance(guest), 100);
});

test("the private Elo form accepts a guess only for its own round", async (t) => {
  const games = setup(t);
  const rounds = games.eloRounds;
  const now = Date.now();
  const roundId = "555555555555555555";
  rounds.openWager(group, roundId, host, { mode: "duel", stake: 20 }, now);
  rounds.joinWager(group, roundId, guest, now);
  rounds.beginWager(group, roundId, guest, now);
  rounds.startWagerRound(group, roundId, answer, now + 60_000, now);
  let modal;
  await handleEloWagerInteraction(rounds, {
    customId: `elo-wager:guess:${roundId}`, channelId: group, user: { id: guest },
    isButton: () => true, showModal: async (value) => { modal = value.toJSON(); },
  });
  assert.equal(modal.custom_id, `elo-wager:submit:${roundId}`);
  let confirmation;
  await handleEloWagerInteraction(rounds, {
    id: "entry", customId: modal.custom_id, channelId: group, user: { id: guest },
    isModalSubmit: () => true, deferReply: async ({flags}) => assert.equal(flags, 64),
    fields: { getTextInputValue: (key) => ({white:"1800", black:"1900"})[key] ?? "" },
    editReply: async (value) => { confirmation = value; },
  });
  assert.equal(confirmation, "Your private guess was recorded.");
  assert.deepEqual(rounds.current(group).guesses[guest].ratings, [1800, 1900]);
  assert.ok(rounds.guess(group, host, guess("wrong", 1800), now, "wrong-round").error);
});
