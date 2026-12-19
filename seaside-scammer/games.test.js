import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { ChannelType, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import sharp from "sharp";

import {
  baccaratPayout,
  baccaratRound,
  betDrawResult,
  blackjackTotal,
  coinFlipPayout,
  jokerCard,
  pokerRank,
  roulettePayout,
  rouletteWheel,
  shuffledDeck,
  slotMultipliers,
  slotPayout,
} from "./modules/gambling/casino-rules.js";
import { aliases, handleCommand, knownCommands } from "./commands.js";
import { fishingSpots } from "./modules/fishing/fishing-catalog.js";
import { castLine, createFishing, createFishingSession, fishingOdds, maxFishingLevel, rareCatchTickets } from "./modules/fishing/fishing.js";
import { fishingConditions, fishingForecast } from "./modules/fishing/fishing-world.js";
import { withGameRandomness } from "./game-random.js";
import { openGames } from "./games.js";
import { publishGroupTable } from "./modules/gambling/group-publish.js";
import { renderResult, resultEmbed } from "./modules/gambling/result-image.js";

test("a duplicate Discord event settles once and cannot reveal another user's receipt", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);

  games.creditDiscordCoins({ id: "deposit", discordId: "alice", amount: 100 });
  const result = games.play("flip", "alice", "betflip", 20, "heads");
  assert.deepEqual(games.play("flip", "alice", "betflip", 20, "heads"), result);
  assert.ok(games.play("flip", "eve", "betflip", 20, "heads").error);
  assert.equal(games.balance("alice"), 100 + result.change);
  assert.equal(games.balance("eve"), 0);
});

test("failed or invalid wagers leave the wallet untouched", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);

  games.creditDiscordCoins({ id: "deposit", discordId: "alice", amount: 100 });
  games.deal("hand", "alice", "poker", 100, 0);
  assert.equal(games.balance("alice"), 0);
  assert.ok(games.play("flip", "alice", "betflip", 1, "heads").error);
  assert.throws(() => games.play("bad", "alice", "roulette", -1, "red"), RangeError);
  assert.throws(() => games.play("bad", "alice", "betdraw", 1, ["red", "black"]), RangeError);
  assert.equal(games.balance("alice"), 0);
});

test("poker hides dealer cards, reserves the stake, and keeps receipts across restart", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const database = join(directory, "games.sqlite");
  const first = openGames(database);
  first.creditDiscordCoins({ id: "deposit", discordId: "alice", amount: 100 });
  const hand = first.deal("hand", "alice", "poker", 30, 0);
  assert.equal(hand.player.length, 5);
  assert.deepEqual(hand.dealer, [null, null, null, null, null]);
  assert.equal(hand.deck, undefined);
  assert.equal(first.balance("alice"), 70);
  assert.ok(first.deal("extra", "alice", "poker", 1, 0).error);
  first.close();

  const games = openGames(database);
  t.after(games.close);
  games.creditDiscordCoins({ id: "deposit", discordId: "alice", amount: 100 });
  assert.equal(games.balance("alice"), 70);
  assert.throws(() => games.creditDiscordCoins({ id: "deposit", discordId: "eve", amount: 100 }));
  assert.equal(games.balance("eve"), 0);
  assert.ok(games.act("stranger", "eve", "poker", [1], 1).error);
  assert.throws(() => games.act("duplicate-hold", "alice", "poker", [1, 1], 1), RangeError);
  const result = games.act("play", "alice", "poker", [1, 3], 1);
  assert.equal(result.player[0], hand.player[0]);
  assert.equal(result.player[2], hand.player[2]);
  assert.equal(new Set([...result.player, ...result.dealer]).size, 10);
  assert.equal(games.balance("alice"), 70 + result.payout);
  assert.deepEqual(games.act("play", "alice", "poker", [], 2), result);
  assert.equal(games.current("alice"), null);
});

test("expired hands settle repeatedly without refunding a losing hand or double-paying", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);

  games.creditDiscordCoins({ id: "deposit", discordId: "alice", amount: 100 });
  games.deal("hand", "alice", "poker", 10, 0);
  const [result] = games.expire(300_000);
  assert.equal(result.expired, true);
  assert.equal(games.balance("alice"), 90 + result.payout);
  assert.deepEqual(games.expire(300_001), []);
  assert.deepEqual(games.last("alice"), result);
  assert.equal(games.current("alice"), null);
});

test("single-zero roulette, baccarat natural and soft aces use their standard rules", () => {
  assert.equal(roulettePayout(0, "even", 10), 0);
  assert.equal(roulettePayout(0, 0, 10), 360);
  assert.equal(roulettePayout("00", "00", 10), 360);
  assert.equal(roulettePayout("00", 0, 10), 0);
  assert.equal(roulettePayout("00", "even", 10), 0);
  assert.deepEqual([...rouletteWheel].sort((a, b) => a - b), Array.from({ length: 37 }, (_, i) => i));
  assert.equal(roulettePayout(16, "2nd", 10), 30);
  const card = (rank, suit = 0) => suit * 13 + rank - 2;
  assert.equal(blackjackTotal([card(14), card(14, 1), card(9)]), 21);
  const natural = baccaratRound([card(6), card(3), card(14), card(7), card(8)]);
  assert.equal(natural.outcome, "player");
  assert.equal(natural.player.length, 2);
  assert.equal(natural.dealer.length, 2);
  assert.deepEqual(pokerRank([card(14), card(2, 1), card(3), card(4), card(5)]), [4, 5]);
  assert.equal(new Set(shuffledDeck()).size, 52);
});

test("wagers use whole coins and coin flip keeps its whole-coin payout", (t) => {
  assert.equal(coinFlipPayout("heads", "heads", 26), 51);
  assert.equal(coinFlipPayout("heads", "tails", 26), 0);
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "fund", discordId: "alice", amount: 27 });
  assert.throws(() => games.play("fraction", "alice", "betflip", 1.5, "heads"), /whole-coin/);
  assert.deepEqual(games.bank.move("bank", "alice", "deposit", 1), { bank: 1, wallet: 26 });
  const flip = withGameRandomness(new Map([["0:2", 0]]), () =>
    games.play("flip", "alice", "betflip", "all", "heads"),
  );
  assert.equal(flip.change, 25);
  assert.equal(games.balance("alice"), 51);
  assert.equal(games.betStats("alice").wagered, 26);
  assert.equal(games.betStats("alice").net, 25);
});

test("result rendering produces a Discord-sized PNG", async () => {
  const image = await renderResult({
    kind: "betflip",
    outcome: "heads",
    stake: 2,
    change: 2,
    balance: 102,
  });
  const metadata = await sharp(image).metadata();
  assert.equal(metadata.format, "png");
  assert.equal(metadata.width, 240);
  assert.equal(metadata.height, 240);
  assert.equal(metadata.hasAlpha, true);
});

test("the free deck gives each guild 52 unique cards and refills only on a new shuffle", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const { freeDecks } = games;
  const cards = new Set();
  const first = freeDecks.draw("seaside", "first");
  cards.add(first);
  assert.equal(freeDecks.draw("seaside", "first"), first);
  for (let i = 1; i < 52; i++) cards.add(freeDecks.draw("seaside", String(i)));
  assert.equal(cards.size, 52);
  assert.equal(freeDecks.draw("seaside", "empty"), null);
  assert.equal(typeof freeDecks.draw("other", "other-first"), "number");
  freeDecks.shuffle("seaside", "shuffle");
  assert.equal(typeof freeDecks.draw("seaside", "after-shuffle"), "number");
  freeDecks.shuffle("seaside", "shuffle");
  for (let i = 1; i < 52; i++) freeDecks.draw("seaside", `new-${i}`);
  assert.equal(freeDecks.draw("seaside", "empty-again"), null);
  assert.equal(games.balance("alice"), 0);
});

test("Discord gifts move coins exactly once and keep game stats separate", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "deposit", discordId: "sender", amount: 100 });

  assert.deepEqual(games.give("gift", "sender", "recipient", 40), { amount: 40 });
  assert.deepEqual(games.give("gift", "sender", "recipient", 40), { amount: 40 });
  assert.ok(games.give("gift", "sender", "someone-else", 40).error);
  assert.ok(games.give("large-gift", "sender", "recipient", 61).error);
  assert.equal(games.balance("sender"), 60);
  assert.equal(games.balance("recipient"), 40);
  assert.equal(games.betStats("sender").rounds, 0);
  assert.equal(games.last("sender"), null);
});

test("raffles reserve one prize, settle once after restart, and refund an empty drawing", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-raffle-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const database = join(directory, "games.sqlite");
  const initial = openGames(database);
  initial.creditDiscordCoins({ id: "deposit", discordId: "host", amount: 100 });
  initial.raffles.create("raffle", "channel", "host", 40, 5_000, 0);
  assert.equal(initial.raffles.create("raffle", "channel", "host", 40, 5_000, 0).prize, 40);
  assert.equal(initial.balance("host"), 60);
  assert.ok(initial.raffles.create("second", "channel", "host", 20, 5_000, 100).error);
  assert.ok(initial.raffles.join("channel", "host", 100).error);
  assert.deepEqual(initial.raffles.join("channel", "entrant", 100), { entries: 1 });
  assert.ok(initial.raffles.join("channel", "entrant", 200).error);
  initial.close();

  const games = openGames(database);
  t.after(games.close);
  assert.ok(games.raffles.join("channel", "late", 5_000).error);
  games.raffles.settleDue(5_000);
  games.raffles.settleDue(5_001);
  assert.equal(games.balance("entrant"), 40);
  assert.equal(games.raffles.unannounced()[0].winner_id, "entrant");
  games.raffles.markAnnounced("raffle");

  games.raffles.create("empty", "channel", "host", 30, 5_000, 6_000);
  games.raffles.settleDue(11_000);
  assert.equal(games.balance("host"), 60);
  assert.equal(games.raffles.unannounced()[0].winner_id, null);
});

test("currency raffle commands reserve equal fixed stakes and pay the full pot once", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const channelId = "fixed";
  for (const user of ["host", "guest"]) {
    games.creditDiscordCoins({ id: user, discordId: user, amount: 150 });
  }
  const command = (id, user, name, args) =>
    handleCommand({ games }, {
      id,
      channelId,
      author: { id: user },
      reply: async (payload) => payload,
    }, name, args);

  await command("open", "host", "rc", ["100"]);
  assert.equal(games.raffles.current(channelId).mode, "fixed");
  await command("too-small", "guest", "rc", ["75"]);
  assert.equal(games.balance("guest"), 150);
  await command("enter", "guest", "join", []);
  await command("enter", "guest", "join", []);
  const { closes_at: closes } = games.raffles.current(channelId);
  assert.equal(games.balance("guest"), 50);
  assert.ok(games.raffles.stop(channelId, "host", closes - 1).error);
  withGameRandomness(new Map([["0:2", 0]]), () => games.raffles.settleDue(closes));
  games.raffles.settleDue(closes);
  assert.equal(games.raffles.unannounced()[0].winner_id, "guest");
  assert.equal(games.balance("guest"), 250);
  assert.equal(games.balance("host"), 50);
});

test("mixed currency raffles conserve shared coins and weight the draw by the stake", async (t) => {
  const host = "111111111111111111";
  const guest = "222222222222222222";
  const solo = "333333333333333333";
  const funds = { [host]: 150, [guest]: 150, [solo]: 150 };
  const games = openGames(":memory:", {
    sharedWallet: {
      links: { list: () => Object.keys(funds).map((discordId) => ({ discordId, username: discordId })) },
      reconcile: async () => {},
      balances: async () => ({ ...funds }),
      apply: async ({ entries }) => {
        for (const { discordId, expected, delta } of entries) {
          assert.equal(funds[discordId], expected);
          funds[discordId] += delta;
        }
        return "applied";
      },
    },
  });
  t.after(games.close);
  assert.equal((await games.raffles.wager("open", "mixed", host, 100, { mixed: true }, 0)).prize, 100);
  assert.equal((await games.raffles.wager("enter", "mixed", guest, 25, {}, 5)).prize, 125);
  assert.deepEqual(funds, { [host]: 50, [guest]: 125, [solo]: 150 });
  assert.ok((await games.raffles.wager("late", "mixed", solo, 25, {}, 30_000)).error);
  await games.raffles.wager("solo", "empty", solo, 60, {}, 0);
  await games.raffles.settleDue(30_000);
  const result = games.raffles.unannounced().find(({ id }) => id === "open");
  assert.equal(result.prize, 125);
  assert.equal(funds[result.winner_id], result.winner_id === host ? 175 : 250);
  assert.equal(funds[solo], 150);
  assert.equal(Object.values(funds).reduce((sum, balance) => sum + balance, 0), 450);

  // At ticket 100 the 100-coin entrant's range is exhausted.
  const local = openGames(":memory:");
  t.after(local.close);
  local.creditDiscordCoins({ id: host, discordId: host, amount: 100 });
  local.creditDiscordCoins({ id: guest, discordId: guest, amount: 25 });
  local.raffles.wager("open", "mixed", host, 100, { mixed: true }, 0);
  local.raffles.wager("enter", "mixed", guest, 25, {}, 5);
  withGameRandomness(new Map([["0:125", 100]]), () => local.raffles.settleDue(30_000));
  assert.equal(local.raffles.unannounced()[0].winner_id, guest);
  assert.equal(local.balance(guest), 125);
});

test("bank transfers are idempotent and all-in stakes exclude banked coins", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "fund", discordId: "alice", amount: 230 });

  assert.deepEqual(games.bank.move("deposit", "alice", "deposit", 80), { bank: 80, wallet: 150 });
  assert.deepEqual(games.bank.move("deposit", "alice", "deposit", 80), { bank: 80, wallet: 150 });
  assert.equal(games.totalCoins("alice"), 230);
  assert.ok(games.play("over-balance", "alice", "roulette", 151, "red").error);
  assert.equal(games.balance("alice"), 150);
  const result = games.play("all-in", "alice", "roulette", "all", "red");
  assert.equal(result.stake, 150);
  assert.equal(games.bank.balance("alice"), 80);
  assert.equal(games.balance("alice"), result.payout);

  assert.ok(games.bank.move("too-much", "alice", "withdraw", 81).error);
  assert.deepEqual(games.bank.move("withdraw", "alice", "withdraw", 25), {
    bank: 55,
    wallet: result.payout + 25,
  });
  assert.equal(games.totalCoins("alice"), 80 + result.payout);
  assert.deepEqual(games.play("all-in", "alice", "roulette", "all", "red"), result);
});

test("group all-in can exceed 1,000 and reserves only the confirmed spendable amount", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const user = "alice";
  const channelId = "table";
  games.creditDiscordCoins({ id: "fund", discordId: user, amount: 1_500 });
  games.bank.move("save", user, "deposit", 250);
  const message = {
    id: "large-all-in",
    channelId,
    author: { id: user },
    async reply(payload) {
      if (!payload.components.length) return payload;
      assert.match(payload.content, /1,250 coins/);
      assert.equal(games.balance(user), 1_250);
      assert.equal(games.groups.current(channelId, "roulette"), null);
      return {
        edit: async () => {},
        async awaitMessageComponent({ filter }) {
          const decision = { user: { id: user }, customId: "wager-confirm", update: async () => {} };
          assert.equal(filter(decision), true);
          return decision;
        },
      };
    },
  };

  await handleCommand({ games }, message, "roulettegroup", ["all", "red"]);
  await handleCommand({ games }, message, "roulettegroup", ["all", "red"]);
  assert.equal(games.groups.current(channelId, "roulette").state.seats[0].stake, 1_250);
  assert.equal(games.balance(user), 0);
  assert.equal(games.totalCoins(user), 250);
});

test("solo and raffle wagers enforce the cap and the spendable balance", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "alice-funds", discordId: "alice", amount: 5_001 });
  games.creditDiscordCoins({ id: "bob-funds", discordId: "bob", amount: 1_500 });

  assert.match(games.play("all-in", "alice", "betflip", "all", "heads").error, /5,000 coins/);
  assert.match(games.deal("over-cap", "alice", "blackjack", 5_001).error, /5,000 coins/);
  assert.match(games.raffles.wager("raffle", "channel", "alice", 5_001).error, /5,000 coins/);
  assert.equal(games.balance("alice"), 5_001);
  assert.equal(games.play("flip", "alice", "betflip", 5_000, "heads").stake, 5_000);
  assert.match(games.deal("too-high", "bob", "poker", 1_501).error, /enough/);
  assert.equal(games.balance("bob"), 1_500);
  assert.equal(games.deal("poker", "bob", "poker", 1_500).stake, 1_500);
});

test("roulette bets and blackjack seats share the 5,000-coin cap per player", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "player-funds", discordId: "player", amount: 11_000 });
  for (const [kind, bets] of [["roulette", ["red", "odd"]], ["blackjack", [undefined, undefined]]]) {
    const join = (id, stake, bet) => games.groups.join(id, kind, "player", kind, stake, bet, 100);
    assert.equal(join(`${kind}-first`, 3_000, bets[0]).stake, 3_000);
    assert.match(join(`${kind}-over-cap`, 2_001, bets[1]).error, /5,000 coins/);
    assert.equal(join(`${kind}-second`, 2_000, bets[1]).stake, 2_000);
    assert.match(join(`${kind}-third`, 1, bets[1]).error, /5,000 coins/);
  }
  assert.equal(games.balance("player"), 1_000);
});

test("a group roulette spin settles each stake once and publishes a separate result embed", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "alice-fund", discordId: "alice", amount: 900 });
  games.creditDiscordCoins({ id: "bob-fund", discordId: "bob", amount: 50 });
  assert.ok(games.groups.join("over-balance", "channel", "alice", "roulette", 901, 0, 0).error);
  assert.deepEqual(games.groups.join("open", "channel", "alice", "roulette", 900, 0, 0), {
    opened: true,
    stake: 900,
  });
  games.groups.join("join", "channel", "bob", "roulette", 15, 17, 1);
  games.groups.join("join", "channel", "bob", "roulette", 15, 17, 1);
  assert.equal(games.groups.join("red", "channel", "bob", "roulette", 20, "red", 2).added, true);
  games.groups.join("top-up", "channel", "bob", "roulette", 5, "red", 3);
  assert.ok(games.groups.join("too-much", "channel", "bob", "roulette", 11, "high", 4).error);
  assert.equal(games.balance("bob"), 10);
  const lobby = games.groups.current("channel", "roulette");
  games.groups.markPublished(lobby.id, "lobby-message", lobby.revision);
  games.groups.advance(20_000);
  games.groups.advance(20_001);
  const alice = games.last("alice");
  const bob = games.last("bob");
  assert.equal(alice.number, bob.number);
  assert.equal(games.balance("alice"), roulettePayout(alice.number, 0, 900));
  assert.deepEqual(bob.wagers, [
    { bet: 17, stake: 15 },
    { bet: "red", stake: 25 },
  ]);
  assert.equal(
    games.balance("bob"),
    10 + roulettePayout(bob.number, 17, 15) + roulettePayout(bob.number, "red", 25),
  );
  assert.equal(games.rouletteTableCount("channel"), 1);
  assert.equal(games.roulettePlayerCount("bob"), 1);

  const sent = [];
  const edited = [];
  const [finished] = games.groups.pending();
  await publishGroupTable({
    guild: { members: { me: {} } },
    permissionsFor: () => ({ has: () => true }),
    messages: { edit: async (id, payload) => edited.push({ id, ...payload }) },
    send: async (payload) => {
      sent.push(payload);
      return { id: "result-message" };
    },
  }, finished, games);
  assert.equal(edited[0].id, "lobby-message");
  assert.match(edited[0].content, /Betting closed/);
  assert.equal(edited[0].embeds, undefined);
  assert.equal(sent.length, 1);
  const [result] = sent;
  assert.equal(result.reply.messageReference, "lobby-message");
  assert.equal(result.enforceNonce, true);
  assert.equal(result.files[0].name, "roulette.png");
  assert.equal(result.embeds[0].description.split(" · ")[0], String(alice.number));
  assert.match(result.embeds[0].fields[0].value, /<@alice>[\s\S]*<@bob>/);
  assert.deepEqual(games.groups.pending(), []);
});

test("a channel reserves coins for one pending game and accepts more seats at that table", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  for (const user of ["alice", "bob"]) {
    games.creditDiscordCoins({ id: user, discordId: user, amount: 50 });
  }

  games.deal("solo", "alice", "poker", 10, 0, "channel");
  assert.ok(games.groups.join("blocked", "channel", "bob", "roulette", 10, 0, 1).error);
  assert.ok(games.play("blocked-solo", "bob", "roulette", 10, 0, "channel").error);
  assert.equal(games.balance("bob"), 50);
  assert.ok(!games.play("other-channel", "bob", "roulette", 1, 0, "elsewhere").error);

  games.act("draw", "alice", "poker", [], 2);
  assert.ok(games.groups.join("open", "channel", "alice", "roulette", 10, 0, 3).opened);
  const bobBalance = games.balance("bob");
  assert.ok(games.deal("blocked-deal", "bob", "poker", 10, 4, "channel").error);
  assert.ok(
    games.groups.join("blocked-group", "channel", "bob", "blackjack", 10, undefined, 4).error,
  );
  assert.equal(games.balance("bob"), bobBalance);
  assert.equal(games.groups.join("seat", "channel", "bob", "roulette", 10, 17, 4).stake, 10);

  games.groups.advance(20_003);
  assert.equal(games.channelBusy("channel"), false);
});

test("lobby entry commands place stakes and .start starts the waiting game", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  for (const user of ["host", "guest"]) {
    games.creditDiscordCoins({ id: user, discordId: user, amount: 500 });
  }
  const command = (user, channelId, name, args) =>
    handleCommand(
      { games },
      {
        id: `${channelId}:${user}:${name}:${args.join("-")}`,
        channelId,
        author: { id: user },
        reply: async (payload) => payload,
      },
      aliases.get(name) ?? name,
      args,
    );

  assert.equal(aliases.get("bfg"), aliases.get("fg"));
  for (const [kind, open, join, choice] of [
    ["baccarat", "bacg", "bac", ["player"]],
    ["betflip", "bfg", "bf", ["heads"]],
    ["roulette", "rg", "r", ["0"]],
    ["blackjack", "bjg", "bj", []],
    ["poker", "p", "join", []],
  ]) {
    const args = ["50", ...choice];
    if (kind === "roulette") {
      await assert.rejects(command("host", kind, "rg", ["10", "00"]), /single zero/);
      await assert.rejects(command("host", kind, "r", ["10", "00"]), /single zero/);
    }
    const opened = await command("host", kind, open, kind === "roulette" ? ["10", "0"] : args);
    if (kind === "roulette") assert.match(opened.content, /^You bet .*\*\*10\*\* on \*\*0\*\*\.$/);
    const { id } = games.groups.current(kind, kind);
    const balance = games.balance("guest");
    if (kind === "poker") {
      await command("guest", kind, "p", ["49"]);
      assert.equal(games.balance("guest"), balance);
    }
    const joined = await command("guest", kind, join, kind === "poker" ? [] : args);
    const table = games.groups.current(kind, kind);
    assert.equal(table.id, id);
    assert.equal(table.state.stage, "lobby");
    assert.equal(table.state.seats.find((seat) => seat.user === "guest")?.stake, 50);
    if (kind === "roulette") {
      assert.match(joined.content, /^You bet .*\*\*50\*\* on \*\*0\*\*\.$/);
      assert.equal(table.state.seats.find((seat) => seat.user === "guest")?.bet, 0);
    }
    assert.equal(games.balance("guest"), balance - 50);
    await command("host", kind, "start", []);
    assert.notEqual(games.groups.current(kind, kind)?.state.stage, "lobby");
  }
});

test("a quiz and a wager cannot start in the same channel while the wallet is settling", async (t) => {
  const user = "123456789012345678";
  let releaseApply;
  let enteredApply;
  const startedApply = new Promise((resolve) => { enteredApply = resolve; });
  let funds = 100;
  const games = openGames(":memory:", {
    sharedWallet: {
      links: { list: () => [{ discordId: user, username: "player" }] },
      balances: async () => ({ [user]: funds }),
      reconcile: async () => {},
      async apply({ entries }) {
        enteredApply();
        await new Promise((resolve) => { releaseApply = resolve; });
        for (const { delta } of entries) funds += delta;
        return "applied";
      },
    },
  });
  t.after(games.close);
  const wager = games.groups.join("table", "room", user, "roulette", 10, "red");
  await startedApply;
  try {
    assert.equal(games.groups.current("room"), null);
    const answer = await handleCommand(
      { games },
      { id: "quiz", channelId: "room", author: { id: user }, reply: async (payload) => payload },
      "gte",
      [],
    );
    assert.match(answer.content, /already a game/);
  } finally {
    releaseApply();
  }
  assert.equal((await wager).opened, true);
  const releaseQuiz = games.holdQuizChannel("quiz-room");
  assert.match((await games.groups.openPoker("poker", "quiz-room", user, { ante: 5 })).error, /already a game/);
  assert.equal(games.nonQuizChannelBusy("separate-room"), false);
  releaseQuiz();
  assert.equal(games.channelBusy("quiz-room"), false);
});

test("DMs allow balance and quiz commands and block wagers and bank transfers", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const user = "123456789012345678";
  games.creditDiscordCoins({ id: "fund", discordId: user, amount: 50 });
  const message = {
    id: "direct",
    channelId: "dm",
    channel: { type: ChannelType.DM },
    author: { id: user },
    reply: async (payload) => payload,
    react: async () => {},
  };
  const call = (command, args = []) => handleCommand({ games, links: { get: () => null } }, message, command, args);
  assert.match((await call("$")).content, /50/);
  assert.match((await call("bank", ["b"])).content, /Bank.*0/);
  for (const [command, args] of [["bank", ["d", "10"]], ["poker", ["10"]], ["betflip", ["10", "heads"]]]) {
    assert.match((await call(command, args)).content, /server channel/);
  }
  games.eloRounds.save("dm", "quiz-round", {}, Date.now() + 60_000, user);
  await call("gte", ["2100", "2200"]);
  assert.deepEqual(games.eloRounds.current("dm").guesses[user].ratings, [2100, 2200]);
  assert.equal(games.balance(user), 50);
});

test("slot styles persist per player and changing style cannot change a settled spin", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-slot-styles-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "games.sqlite");
  const first = openGames(path);
  try {
    first.setSlotStyle("alice", "emotes");
    first.creditDiscordCoins({ id: "fund", discordId: "alice", amount: 100 });
    assert.equal(first.balance("alice"), 100);
  } finally {
    first.close();
  }

  const games = openGames(path);
  t.after(games.close);
  assert.equal(games.slotStyle("alice"), "emotes");
  assert.equal(games.slotStyle("bob"), "classic");
  const round = games.play("spin", "alice", "slots", 10);
  assert.equal(round.style, "emotes");
  assert.equal(games.balance("alice"), 90 + round.payout);
  games.setSlotStyle("alice", "classic");
  assert.deepEqual(games.play("spin", "alice", "slots", 10), round);
  assert.equal(games.balance("alice"), 90 + round.payout);
  assert.equal(slotPayout([5, 5, 5], 10), 300);
  assert.equal(slotPayout([5, 5, 3], 10), 20);
  assert.equal(slotPayout([5, 3, 5], 10), 20);
  assert.equal(slotPayout([3, 5, 5], 10), 20);
  assert.equal(slotPayout([3, 3, 5], 10), 10);
  assert.equal(slotMultipliers.players.noz, 30);
  assert.equal(slotMultipliers.emotes.hyperkreygasm, 30);
  assert.equal(slotMultipliers.classic.treasure, 30);
  for (const multipliers of Object.values(slotMultipliers)) {
    assert.deepEqual([...new Set(Object.values(multipliers))], [10, 13, 16, 19, 22, 30]);
  }
  const faces = [0, 1, 2, 3, 4, 5];
  const payouts = faces.flatMap((first) =>
    faces.flatMap((second) => faces.map((third) => slotPayout([first, second, third], 1))),
  );
  assert.equal(payouts.reduce((sum, payout) => sum + payout, 0) / payouts.length, 215 / 216);
});

test("timely claims credit the wallet at most once per two hours, including after restart", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "seaside-timely-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "games.sqlite");
  const start = 50;
  const next = start + 7_200_000;
  const first = openGames(path);
  try {
    assert.deepEqual(first.claimTimely("first", "alice", start), { amount: 2, nextAt: next });
    assert.deepEqual(first.claimTimely("first", "alice", start), { amount: 2, nextAt: next });
    assert.equal(first.balance("alice"), 2);
  } finally {
    first.close();
  }

  const games = openGames(path);
  t.after(games.close);
  assert.deepEqual(games.claimTimely("early", "alice", next - 1), { amount: 0, nextAt: next });
  assert.equal(games.claimTimely("other-player", "bob", next - 1).amount, 2);
  assert.equal(games.claimTimely("second", "alice", next).amount, 2);
  assert.equal(games.claimTimely("first", "alice", start).amount, 0);
  assert.equal(games.balance("alice"), 4);
  assert.equal(games.balance("bob"), 2);
});

test("baccarat pair bets pay on the initial ranks regardless of the main result", () => {
  const twoRankPairs = { outcome: "tie", player: [0, 13], dealer: [9, 22] };
  assert.equal(baccaratPayout(twoRankPairs, "playerpair", 10), 120);
  assert.equal(baccaratPayout(twoRankPairs, "bankerpair", 10), 120);
  assert.equal(baccaratPayout(twoRankPairs, "eitherpair", 10), 60);
  assert.equal(baccaratPayout(twoRankPairs, "perfectpair", 10), 0);
  const onePerfect = { outcome: "banker", player: [39, 39], dealer: [8, 9, 8] };
  assert.equal(baccaratPayout(onePerfect, "perfectpair", 10), 260);
  assert.equal(baccaratPayout(onePerfect, "bankerpair", 10), 0);
  assert.equal(baccaratPayout({ ...onePerfect, dealer: [9, 9] }, "perfectpair", 10), 2010);
  assert.equal(baccaratPayout(twoRankPairs, "banker", 10), 10);
  assert.equal(baccaratPayout(twoRankPairs, "player", 10), 10);
  assert.equal(baccaratPayout(twoRankPairs, "tie", 10), 90);
});

test("banker payouts apply the 5% commission and round down to whole coins", () => {
  const win = { outcome: "banker" };
  assert.equal(baccaratPayout(win, "banker", 7), 13);
  assert.equal(baccaratPayout(win, "banker", 20), 39);
});

test("baccarat reserves a slow bet until the final card and fast mode settles once", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const user = "alice";
  const channel = "room";
  games.creditDiscordCoins({ id: "baccarat-fund", discordId: user, amount: 100 });
  const play = (id, stake, bet, now) =>
    games.groups.join(id, channel, user, "baccarat", stake, bet, now, { solo: true });

  assert.equal(games.betMode(user), "slow");
  assert.equal(play("slow", 10, "player", 0).stake, 10);
  assert.deepEqual(games.groups.current(channel, "baccarat").state.visible, {
    player: 1,
    dealer: 0,
  });
  assert.equal(games.balance(user), 90);
  assert.equal(games.receipt("slow", user), null);
  assert.ok(games.play("overlap", user, "roulette", 5, "red", channel).error);
  games.groups.advance(1_999);
  assert.deepEqual(games.groups.current(channel, "baccarat").state.visible, {
    player: 1,
    dealer: 0,
  });
  games.groups.advance(2_000);
  assert.deepEqual(games.groups.current(channel, "baccarat").state.visible, {
    player: 1,
    dealer: 1,
  });
  assert.equal(games.receipt("slow", user), null);

  games.setBetMode(user, "fast");
  assert.ok(games.groups.finishBaccaratReveal("skip", channel, user, 3_100).finished);
  const first = games.receipt("slow", user);
  assert.equal(games.balance(user), 90 + first.payout);
  assert.equal(games.groups.current(channel, "baccarat"), null);
  assert.equal(play("slow", 10, "player", 3_200).stake, 10);
  assert.equal(games.balance(user), 90 + first.payout);

  const onGroupChange = () => {};
  await handleCommand(
    { games, onGroupChange },
    { id: "fast", channelId: channel, author: { id: user }, reply: async (payload) => payload },
    "baccarat",
    ["5", "player", "pair"],
  );
  const second = games.receipt("fast", user);
  assert.equal(second.bet, "playerpair");
  assert.equal(second.payout, baccaratPayout(second, second.bet, 5));
  assert.equal(games.groups.current(channel, "baccarat"), null);
  assert.equal(games.balance(user), 85 + first.payout + second.payout);
  assert.equal(games.betStats(user, "baccarat").rounds, 2);
});

test("Betdraw pays 2× for a Joker and uses Nadeko's rounded payouts for regular cards", async () => {
  const bets = [
    ["red"],
    ["black"],
    ["high"],
    ["low"],
    ["red", "high"],
    ["red", "low"],
    ["black", "high"],
    ["black", "low"],
  ];
  for (const bet of bets) {
    const deckPayout = Array.from(
      { length: jokerCard },
      (_, card) => betDrawResult(card, 40, bet).payout,
    ).reduce((total, payout) => total + payout, 0);
    const joker = betDrawResult(jokerCard, 1, bet);
    assert.equal(deckPayout, 1_992);
    assert.equal(joker.payout, 2);
    assert.equal(betDrawResult(5, 1, bet).payout, 0);
  }
  assert.equal(betDrawResult(13, 19, ["red"]).payout, 39);
  assert.equal(betDrawResult(13, 19, ["red", "low"]).payout, 78);
  const result = { kind: "betdraw", ...betDrawResult(jokerCard, 20, ["red"]), change: 20 };
  assert.match(resultEmbed(result).title, /Joker/);
  assert.match(resultEmbed(result).description, /2× payout/i);
  assert.equal((await sharp(await renderResult(result)).metadata()).format, "png");
});

test("a restored wallet with a pending legacy return is left untouched", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-pending-return-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const path = join(directory, "games.sqlite");
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE discord_coin_returns (id TEXT PRIMARY KEY, status TEXT);
    INSERT INTO discord_coin_returns VALUES ('old-return', 'pending');
  `);
  assert.throws(() => openGames(path), /Resolve pending legacy Discord coin returns/);
  assert.equal(db.prepare("SELECT status FROM discord_coin_returns").get().status, "pending");
  db.close();
});

test("the bot exposes the same full wallet through .$ and .cur", async (t) => {
  for (const command of [
    "add",
    "return",
    "send",
    "coins",
    "gift",
    "seize",
    "c",
    "net",
    "networth",
    "cash",
    "points",
  ]) {
    assert.equal(knownCommands.has(aliases.get(command) ?? command), false);
  }
  const player = "111111111111111111";
  const target = "222222222222222222";
  const linkedMember = {
    id: target,
    nickname: "Chess Friend",
    user: { username: "discord-player", bot: false },
  };
  const context = {
    games: { readWalletBalance: async (id) => (id === player ? 123 : 0) },
    links: new Map([
      [player, "site-player"],
      [target, "rkrounit"],
    ]),
  };
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const { action, username } = JSON.parse(options.body);
    assert.equal(action, "balance");
    return Response.json({ balance: username === "rkrounit" ? 456 : null });
  });
  const message = {
    id: "message",
    author: { id: player },
    guild: {
      members: {
        search: async () => new Map([[target, linkedMember]]),
        fetch: async () => linkedMember,
      },
    },
    reply: async (payload) => payload,
  };
  const command = (name, ...args) =>
    handleCommand(context, message, aliases.get(name) ?? name, args);
  const balance = await command("$");
  assert.match(balance.content, /123/);
  assert.deepEqual(await command("cur"), balance);

  const named = await command("$", "rkrounit");
  assert.match(named.content, /rkrounit.*456/);
  assert.deepEqual(await command("cur", "discord-player"), named);
  assert.deepEqual(await command("$", "Chess", "Friend"), named);
  assert.deepEqual(await command("$", `<@${target}>`), named);
});

test("only server moderators can award new coins, and a repeated message credits once", async (t) => {
  const moderator = "111111111111111111";
  const recipient = "222222222222222222";
  const balances = { [moderator]: 12, [recipient]: 4 };
  const writes = [];
  const games = openGames(":memory:", {
    sharedWallet: {
      links: { list: () => [
        { discordId: moderator, username: "moderator" },
        { discordId: recipient, username: "recipient" },
      ] },
      reconcile: async () => {},
      balances: async () => ({ ...balances }),
      apply: async ({ operation, entries }) => {
        writes.push({ operation, entries });
        for (const { discordId, delta } of entries) balances[discordId] += delta;
        return "applied";
      },
    },
  });
  t.after(games.close);
  const message = {
    id: "award-message",
    author: { id: moderator },
    guild: { members: { fetch: async () => ({ user: { bot: false } }) } },
    member: { permissions: new PermissionsBitField(PermissionFlagsBits.SendMessages) },
    reply: async (payload) => payload,
  };
  const award = () => handleCommand({ games }, message, "award", [`<@${recipient}>`, "25"]);
  assert.match((await award()).content, /Only server moderators/);
  assert.equal(writes.length, 0);

  message.member.permissions.add(PermissionFlagsBits.ModerateMembers);
  assert.match((await award()).content, /Awarded .*25/);
  await award();
  assert.deepEqual(balances, { [moderator]: 12, [recipient]: 29 });
  assert.deepEqual(writes, [{
    operation: "awardCoins",
    entries: [{ discordId: recipient, username: "recipient", expected: 4, delta: 25 }],
  }]);
});

test(".curtrs reads the linked wallet's public ledger and identifies moderator awards", async (t) => {
  const player = "111111111111111111";
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.pathname, "/api/coins");
    assert.deepEqual(JSON.parse(options.body), { action: "transactions", username: "site-player" });
    return Response.json({
      result: [{
        username: "site-player",
        reason: "discord_activity",
        metadata: { operation: "awardCoins" },
        amount: 25,
        created_at: "2026-12-12T00:00:00Z",
      }],
    });
  });
  const result = await handleCommand(
    { links: new Map([[player, "site-player"]]) },
    { id: "history-message", author: { id: player }, reply: async (payload) => payload },
    "curtrs",
    [],
  );
  assert.match(result.content, /\+25.*Discord moderator award/);
  assert.match(result.content, /view=transactions&player=site-player/);
});

test("bet stats report stake-weighted ROI across all players or one player using settled receipts once", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-bet-stats-"));
  const path = join(directory, "games.sqlite");
  const games = openGames(path);
  t.after(async () => {
    await games.close();
    await rm(directory, { recursive: true, force: true });
  });
  const author = "111111111111111111";
  const target = "222222222222222222";
  const db = new DatabaseSync(path);
  try {
    const insert = db.prepare("INSERT INTO game_receipts VALUES (?, ?, ?)");
    const expired = { kind: "poker", stake: 90, change: -90, expired: true };
    for (const [id, user, result] of [
      ["flip", target, { kind: "betflip", stake: 10, change: 10 }],
      ["expiry:hand", target, expired],
      ["draw", target, expired],
      ["pending", target, { kind: "blackjack", stake: 100 }],
      ["spin", author, { kind: "roulette", stake: 50, change: 50 }],
      ["banker", author, { kind: "baccarat", stake: 100, change: 5 }],
      ["slots", target, { kind: "slots", stake: 100, change: -5 }],
      ["push", author, { kind: "blackjack", stake: 20, change: 0 }],
      ["bet-draw", author, { kind: "betdraw", stake: 20, change: 0 }],
      ["holdem", author, { kind: "poker", variant: "holdem", stake: 30, change: 15 }],
    ]) {
      insert.run(id, user, JSON.stringify(result));
    }
  } finally {
    db.close();
  }

  const message = {
    id: "message",
    author: { id: author },
    mentions: { members: new Map([[target, { user: { bot: false } }]]) },
    reply: async (payload) => payload,
  };
  const rows = (content) =>
    content
      .split("\`\`\`")[1]
      .trim()
      .split("\n")
      .filter((row) => row.includes("│"))
      .map((row) => row.split("│").map((cell) => cell.trim()));
  const all = await handleCommand({ games }, message, "betstats", []);
  assert.match(all.content, /Bet stats for all players/);
  assert.deepEqual(rows(all.content), [
    ["Game", "Wagered", "Net", "ROI"],
    ["Coin Flip", "10", "+10", "200%"],
    ["Bet Draw", "20", "0", "100%"],
    ["Slots", "100", "-5", "95%"],
    ["Roulette", "50", "+50", "200%"],
    ["Baccarat", "100", "+5", "105%"],
    ["Blackjack", "20", "0", "100%"],
    ["TOTAL", "300", "+60", "120%"],
  ]);
  assert.deepEqual(all.allowedMentions.parse, []);

  const own = await handleCommand({ games }, message, "betstats", ["me"]);
  assert.deepEqual(rows(own.content).slice(1), [
    ["Bet Draw", "20", "0", "100%"],
    ["Roulette", "50", "+50", "200%"],
    ["Baccarat", "100", "+5", "105%"],
    ["Blackjack", "20", "0", "100%"],
    ["Poker", "30", "+15", "150%"],
    ["TOTAL", "220", "+70", "131.82%"],
  ]);

  const report = await handleCommand({ games }, message, "betstats", [`<@${target}>`]);
  assert.deepEqual(rows(report.content).slice(1), [
    ["Coin Flip", "10", "+10", "200%"],
    ["Slots", "100", "-5", "95%"],
    ["Poker", "90", "-90", "0%"],
    ["TOTAL", "200", "-85", "57.5%"],
  ]);

  const roulette = await handleCommand({ games }, message, "betstats", ["me", "roulette"]);
  assert.deepEqual(rows(roulette.content).slice(1), [["Roulette", "50", "+50", "200%"]]);
  const personalPoker = await handleCommand({ games }, message, "betstats", ["me", "poker"]);
  assert.deepEqual(rows(personalPoker.content).slice(1), [["Poker", "30", "+15", "150%"]]);
  const memberPoker = await handleCommand({ games }, message, "betstats", [`<@${target}>`, "poker"]);
  assert.deepEqual(rows(memberPoker.content).slice(1), [["Poker", "90", "-90", "0%"]]);
  const globalPoker = await handleCommand({ games }, message, "betstats", ["poker"]);
  assert.match(globalPoker.content, /\.betstats me poker/);
});

test("the shared wallet merges local savings and recovers a committed gift after reconnecting", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "shared-wallet-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const path = join(directory, "games.sqlite");
  const alice = "111111111111111111";
  const bob = "222222222222222222";
  const remote = { [alice]: 10, [bob]: 1 };
  const receipts = new Map();
  const legacy = openGames(path);
  legacy.creditDiscordCoins({ id: "transfer", discordId: alice, amount: 9 });
  legacy.bank.move("deposit", alice, "deposit", 4);
  legacy.close();

  let loseResponse = false;
  let sitePurchase = false;
  const sharedWallet = {
    links: {
      list: () => [
        { discordId: alice, username: "alice" },
        { discordId: bob, username: "bob" },
      ],
    },
    reconcile: async () => {},
    balances: async () => ({ ...remote }),
    apply: async ({ id, operation, entries }) => {
      if (receipts.has(id)) return receipts.get(id);
      if (sitePurchase && operation === "give") {
        remote[alice] -= 5;
        sitePurchase = false;
      }
      if (
        entries.some(
          ({ discordId, expected }) => expected !== null && expected !== remote[discordId],
        )
      ) {
        receipts.set(id, "changed");
        return "changed";
      }
      for (const { discordId, delta } of entries) remote[discordId] += delta;
      receipts.set(id, "applied");
      if (loseResponse && operation === "give") throw new Error("Lost the site response.");
      return "applied";
    },
  };
  let games = openGames(path, { sharedWallet });
  await games.syncWalletLinks();
  assert.deepEqual(remote, { [alice]: 19, [bob]: 1 });
  assert.equal(games.bank.balance(alice), 0);
  assert.equal(await games.readWalletBalance(alice), 19);

  sitePurchase = true;
  const rejected = await games.give("too-much", alice, bob, 16);
  assert.match(rejected.error, /enough/);
  assert.deepEqual(remote, { [alice]: 14, [bob]: 1 });

  loseResponse = true;
  await assert.rejects(
    games.give("gift", alice, bob, 4),
    /Could not confirm the shared wallet operation/,
  );
  assert.deepEqual(remote, { [alice]: 10, [bob]: 5 });
  await games.close();

  games = openGames(path, { sharedWallet });
  try {
    await games.syncWalletLinks();
    assert.deepEqual(await games.give("gift", alice, bob, 4), { amount: 4 });
    assert.deepEqual(remote, { [alice]: 10, [bob]: 5 });
  } finally {
    await games.close();
  }
});

test("shared-wallet wagers preserve puzzle rewards, retry the same draw, and honor current funds", async (t) => {
  const user = "111111111111111111";
  let funds = 30.25;
  let competingChange = 1.5;
  const attempts = [];
  const games = openGames(":memory:", {
    sharedWallet: {
      links: { list: () => [{ discordId: user, username: "alice" }] },
      reconcile: async () => {},
      balances: async () => ({ [user]: Math.floor(funds) }),
      apply: async ({ entries }) => {
        const [entry] = entries;
        attempts.push(entry);
        funds = funds + competingChange;
        competingChange = 0;
        if (entry.expected !== Math.floor(funds)) return "changed";
        funds = funds + entry.delta;
        return "applied";
      },
    },
  });
  t.after(games.close);
  const flip = await games.play("wager", user, "betflip", 5, "heads");
  assert.equal(attempts.length, 2);
  assert.deepEqual(
    attempts.map(({ expected, delta }) => [expected, delta]),
    [
      [30, flip.change],
      [31, flip.change],
    ],
  );
  assert.equal(funds, 31.75 + flip.change);
  assert.deepEqual(await games.play("wager", user, "betflip", 5, "heads"), flip);
  assert.equal(attempts.length, 2);

  // A purchase between the funds check and settlement invalidates the staged wager.
  competingChange = -20;
  const declined = await games.groups.join("purchase-race", "first", user, "roulette", 20, "red");
  assert.match(declined.error, /enough spendable coins/);
  assert.equal(games.groups.current("first", "roulette"), null);

  const wagers = await Promise.all([
    games.groups.join("reserve-a", "first", user, "roulette", 5, "red"),
    games.groups.join("reserve-b", "second", user, "roulette", 5, "red"),
  ]);
  const accepted = wagers.filter(({ error }) => !error).length;
  assert.equal(accepted, Math.min(2, Math.floor((11.75 + flip.change) / 5)));
  await assert.rejects(
    games.changeWalletLink(user, () => assert.fail("Link change must wait for settlement")),
    /open bets/,
  );
});

test("fishing uses the published base outcome weights at max level across all spots", () => {
  const conditions = { time: "Day", weather: "Clear" };
  const commonFish = new Set();
  for (const spot of Object.keys(fishingSpots)) {
    const counts = {};
    for (let outcome = 0; outcome <= 100; outcome++) {
      const result = castLine(spot, maxFishingLevel, (limit) => {
        if (limit === rareCatchTickets) return limit - 1;
        return limit === 10_100 ? outcome * 100 : 0;
      }, conditions);
      counts[result.kind] = (counts[result.kind] ?? 0) + 1;
      if (result.kind === "fish") commonFish.add(result.name);
    }
    assert.deepEqual(counts, { fish: 80, salvage: 15, empty: 5, coin: 1 });
  }
  assert.equal(commonFish.size, Object.keys(fishingSpots).length);
});

test("rare fish weights unlock with level and use the same pool as the cast odds", () => {
  const conditions = { time: "Day", weather: "Clear" };
  const chances = (level) =>
    fishingOdds("ocean", level, conditions).rarities.slice(2).map(({ castChance }) => castChance);
  assert.deepEqual(chances(5), [0, 0]);
  assert.ok(chances(6)[0] > 0 && chances(6)[0] < chances(maxFishingLevel)[0]);
  assert.equal(chances(16)[1], 0);
  assert.ok(chances(17)[1] > 0 && chances(17)[1] < chances(maxFishingLevel)[1]);
  let pulls = 0;
  const result = castLine("ocean", 5, (limit) => (pulls++ ? limit - 1 : 0), conditions);
  assert.equal(result.rarity, "Uncommon");
});

test("fishing rotates weather and time, and only rolls eligible catches at that spot", () => {
  const hours = [0, 3, 4, 11, 12, 15];
  assert.deepEqual(
    hours.map((hour) => fishingConditions(Date.UTC(2026, 0, 1, hour)).time),
    ["Night", "Dawn", "Day", "Dusk", "Night", "Dawn"],
  );
  const now = Date.UTC(2026, 0, 1, 15, 59);
  const [next] = fishingForecast(now);
  assert.equal(next.startsAt, Date.UTC(2026, 0, 1, 16));
  assert.equal(fishingConditions(next.startsAt).weather, next.weather);

  const rareOceanFish = (time, weather) => {
    let pulls = 0;
    return castLine("ocean", maxFishingLevel, (limit) => {
      if (limit === rareCatchTickets) return limit - 1;
      return pulls++ ? limit - 1 : 0;
    }, { time, weather }).name;
  };
  assert.equal(rareOceanFish("Night", "Storm"), "King Crab");
  assert.equal(rareOceanFish("Day", "Storm"), "Opah");
  assert.equal(rareOceanFish("Night", "Clear"), "Opah");
});

test("special catches keep their one-in-2,000 odds when treasure unlocks", () => {
  const night = { time: "Night", weather: "Clear" };
  const cast = (spot, conditions, ticket = 0) =>
    castLine(spot, 1, (limit) => (limit === rareCatchTickets ? ticket : 0), conditions);

  assert.deepEqual(cast("ocean", night), {
    kind: "fish", name: "Wolfram Fish", rarity: "Special", spot: "Ocean", coins: 0,
  });
  assert.notEqual(cast("ocean", night, rareCatchTickets / 2_000).rarity, "Special");
  assert.notEqual(cast("ocean", { ...night, time: "Day" }).rarity, "Special");
  assert.notEqual(cast("river", night).rarity, "Special");

  const odds = fishingOdds("ocean", maxFishingLevel, night);
  assert.equal(odds.special.castChance, 1 / 2_000);
  const total = odds.outcomes.reduce((sum, outcome) => sum + outcome.chance, odds.special.castChance)
    + odds.treasures.reduce((sum, treasure) => sum + treasure.castChance, 0);
  assert.ok(Math.abs(total - 1) < 1e-12);
});

test("fishing spot overrides are channel-specific and require Manage Channels", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const call = (args, allowed) =>
    handleCommand(
      { games },
      {
        id: "config",
        author: { id: "angler" },
        member: {},
        channel: { id: "101", name: "bot-spam", permissionsFor: () => ({ has: () => allowed }) },
        reply: async (payload) => payload,
      },
      aliases.get("fisp"),
      args,
    );
  assert.match((await call(["lake"], false)).content, /Manage Channels/);
  assert.equal(games.fishingSpot("101", "bot-spam"), "swamp");
  await call(["lake"], true);
  assert.equal(games.fishingSpot("101", "bot-spam"), "lake");
  assert.equal(games.fishingSpot("102", "gambling"), "ocean");
  const status = await call([], false);
  assert.match(status.content, /🏞️ Lake/);
  assert.match(status.content, /(?:☀️ Clear|🌧️ Rain|⛈️ Storm|❄️ Snow|🌫️ Fog|💨 Windy|🌡️ Heatwave)/);
  await call(["auto"], true);
  assert.equal(games.fishingSpot("101", "bot-spam"), "swamp");
});

test("fishing XP starts at level one and persists with exactly-once catch credit", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE fishing_skills (user_id TEXT PRIMARY KEY, skill INTEGER NOT NULL);
    INSERT INTO fishing_skills VALUES ('angler', 100);
    CREATE TABLE fishing_casts (
      event_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, cast_at INTEGER NOT NULL, result TEXT NOT NULL
    );
    INSERT INTO fishing_casts VALUES (
      'old', 'angler', 0, '{"kind":"fish","name":"Atlantic mackerel","skillUp":100}'
    );
  `);
  let draw = () => 0;
  let coins = 0;
  const openFishing = () =>
    createFishing(db, (operation) => operation(), () => coins, (_user, next) => {
      coins = next;
    }, (limit) => draw(limit));
  const fish = openFishing();
  const now = Date.UTC(2026, 0, 1, 6);
  const cast = (id) => fish.settle(id, "angler", "ocean", now);
  assert.deepEqual(fish.progress("angler"), { level: 1, totalXp: 0, xp: 0, nextLevelXp: 30 });
  assert.deepEqual(fish.collection("angler").map((row) => ({ ...row })), [
    { name: "Atlantic mackerel", catches: 1 },
  ]);
  cast("old");
  assert.equal(fish.progress("angler").totalXp, 0);

  const first = cast("first");
  assert.equal(first.xpEarned, 10);
  assert.deepEqual(cast("first"), first);
  assert.equal(openFishing().progress("angler").totalXp, 10);

  cast("second");
  const third = cast("third");
  assert.equal(third.levelUp, true);
  assert.equal(third.levelUpCoins, 2);
  assert.deepEqual(openFishing().settle("third", "angler", "ocean", now), third);
  assert.equal(coins, 2);
  assert.deepEqual(third.progress, { level: 2, totalXp: 30, xp: 0, nextLevelXp: 34 });

  draw = (limit) => limit - 101;
  assert.equal(cast("empty").xpEarned, undefined);
  draw = (limit) => limit - 1;
  assert.equal(cast("coin").xpEarned, undefined);
  assert.equal(fish.progress("angler").totalXp, 30);

  draw = (limit) => limit - 700;
  const salvage = cast("salvage");
  assert.equal(salvage.kind, "salvage");
  assert.equal(salvage.xpEarned, 6);
  assert.equal(fish.progress("angler").xp, 6);

  db.prepare("UPDATE fishing_progress SET xp = 100000 WHERE user_id = ?").run("angler");
  draw = (limit) => limit === rareCatchTickets ? limit - 1 : 0;
  const capped = cast("capped");
  assert.equal(capped.levelUp, false);
  assert.equal(capped.progress.level, maxFishingLevel);
  assert.equal(capped.progress.nextLevelXp, null);
  assert.equal(capped.progress.totalXp, 100010);
  assert.equal(coins, 3);

  draw = () => 0;
  const special = fish.settle("special", "new-angler", "ocean", Date.UTC(2026, 0, 1, 0));
  assert.equal(special.progress.level, 3);
  assert.equal(special.levelUpCoins, 5);
  assert.equal(coins, 8);
});

test("treasure is gated by location and level, and pays alongside level rewards exactly once", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let coins = 0;
  const fishing = createFishing(db, (work) => work(), () => coins, (_user, next) => {
    coins = next;
  }, () => 0);
  const conditions = { time: "Day", weather: "Clear" };
  const now = Date.UTC(2026, 0, 1, 6);

  assert.equal(castLine("river", 9, () => 0, conditions).kind, "fish");
  assert.notEqual(castLine("lake", 10, () => 0, conditions).kind, "treasure");
  const riverTreasure = fishingOdds("river", 10, conditions).treasures;
  assert.equal(riverTreasure[0].castChance, 1 / 1000);
  assert.equal(riverTreasure[1].castChance, 0);
  assert.equal(fishingOdds("ocean", 34, conditions).treasures.at(-1).castChance, 1 / 5000);

  db.prepare("INSERT INTO fishing_progress (user_id, xp) VALUES ('angler', 850)").run();
  assert.equal(fishing.progress("angler").level, 10);
  const result = fishing.settle("river-cast", "angler", "river", now);
  assert.equal(result.name, "River Chest");
  assert.equal(result.coins, 200);
  assert.equal(result.levelUpCoins, 11);
  assert.equal(coins, 211);
  assert.deepEqual(fishing.settle("river-cast", "angler", "river", now), result);
  assert.equal(coins, 211);
  assert.equal(fishing.collection("angler").find(({ name }) => name === result.name).catches, 1);
});

test("the illustrated fishing log uses question marks for undiscovered slots", async () => {
  const rendered = [];
  const handlers = new Map();
  const message = {
    id: "fish-log",
    author: { id: "angler", username: "Angler" },
    channel: { guild: { members: { me: {} } }, permissionsFor: () => ({ has: () => true }) },
    reply: async (payload) => {
      rendered.push(payload);
      return { createMessageComponentCollector: () => ({ on: (event, run) => handlers.set(event, run) }) };
    },
  };
  let catches = [
    { name: "Atlantic mackerel", catches: 4 },
    { name: "Crystal Pearl", catches: 1 },
  ];
  const games = {
    fishingCollection: () => catches,
    fishingProgress: () => ({ level: 8, xp: 0, nextLevelXp: 124 }),
  };
  const call = (args) => handleCommand({ games }, message, aliases.get("fili"), args);
  await call([]);
  const first = rendered[0];
  assert.match(first.embeds[0].description, /Level 8.*2\/\d+/);
  assert.equal(first.embeds[0].image.url, "attachment://fishing-log.png");
  assert.match(first.files[0].description, /Atlantic mackerel.*×4.*Ocean/);
  assert.match(first.files[0].description, /8 undiscovered slots shown as question marks/);
  assert.doesNotMatch(first.files[0].description, /Sardella/);

  const lastPage = Number(first.embeds[0].footer.text.match(/of (\d+)$/)[1]);
  await call([String(lastPage - 1)]);
  const final = await new Promise((resolve) => {
    handlers.get("collect")({
      customId: "page-next",
      deferUpdate: async () => {},
      editReply: async (payload) => resolve(payload),
    });
  });
  assert.deepEqual(final.attachments, []);
  assert.match(final.files[0].description, /Crystal Pearl/);

  catches = [];
  await call([]);
  assert.match(rendered.at(-1).files[0].description, /^9 undiscovered slots shown as question marks$/);
});

test("pearls only drop at their own fishing spot and pay their rarity-scaled reward once", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const balances = new Map();
  let drawCount = 0;
  const fishing = createFishing(
    db,
    (work) => work(),
    (user) => balances.get(user) ?? 0,
    (user, amount) => balances.set(user, amount),
    (limit) => drawCount++ ? limit - 1 : 2000,
  );
  const now = Date.UTC(2026, 0, 1, 6);
  const conditions = fishingConditions(now);
  for (const [spot, pearl, reward] of [
    ["ocean", "Blue Pearl", 3000],
    ["reef", "Red Pearl", 3000],
    ["swamp", "Green Pearl", 7000],
    ["lake", "Crystal Pearl", 14000],
    ["river", "Amethyst Pearl", 3000],
  ]) {
    drawCount = 0;
    const odds = fishingOdds(spot, 1, conditions).pearls;
    const cast = fishing.settle(`pearl:${spot}`, spot, spot, now);
    assert.deepEqual(odds.map(({ name, coins }) => [name, coins]), [[pearl, reward]]);
    assert.ok(odds[0].castChance > 0 && odds[0].castChance < 0.001);
    assert.equal(cast.name, pearl);
    assert.equal(cast.coins, reward);
    assert.deepEqual(fishing.settle(`pearl:${spot}`, spot, spot, now), cast);
    assert.equal(balances.get(spot), reward);
  }
});

test("fishing previews require the full catch name and show only applicable coin rewards", async () => {
  const guildChannel = {
    guild: { members: { me: {} } },
    permissionsFor: () => ({ has: () => true }),
  };
  const preview = (command, args, channel = guildChannel) => handleCommand(
    {},
    { id: "preview", author: { id: "angler" }, channel, reply: async (payload) => payload },
    command,
    args,
  );
  const partial = await preview("fip", ["red"]);
  assert.match(partial.content, /exact name/);
  assert.equal(partial.files.length, 0);
  assert.equal(partial.embeds.length, 0);

  const pearl = await preview("fip", ["RED", "Pearl"]);
  assert.equal(pearl.embeds[0].title, "Red Pearl");
  assert.match(pearl.embeds[0].description, /3,000 coins/);
  assert.equal(pearl.embeds[0].image.url, "attachment://red-pearl.webp");
  assert.equal(pearl.files[0].name, "red-pearl.webp");

  const fish = await preview("fipreview", ["Atlantic", "mackerel"], { type: ChannelType.DM });
  assert.match(fish.content, /Atlantic mackerel/);
  assert.doesNotMatch(fish.content, /coins/i);
  assert.equal(fish.files[0].name, "atlantic-mackerel.webp");
});

test("fishing collections backfill catches once and rank variety ahead of total", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE fishing_casts (
      event_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, cast_at INTEGER NOT NULL, result TEXT NOT NULL
    ) STRICT;
  `);
  const seed = db.prepare("INSERT INTO fishing_casts VALUES (?, ?, ?, ?)");
  const insert = (id, user, kind, name) => seed.run(id, user, 1000, JSON.stringify({ kind, name }));
  insert("old-fish", "variety", "fish", "Sardella");
  insert("old-salvage", "variety", "salvage", "Old Shoe");
  insert("old-coin", "variety", "coin");
  insert("old-empty", "variety", "empty");
  for (let i = 0; i < 3; i++) insert(`bass-${i}`, "volume", "fish", "Bass");
  insert("one-bass", "one-catch", "fish", "Bass");

  const openFishing = () =>
    createFishing(
      db,
      (operation) => operation(),
      () => 0,
      () => {},
      () => 0,
    );
  const fishing = openFishing();
  const caught = fishing.settle("new-ocean-fish", "variety", "ocean");
  fishing.settle("new-ocean-fish", "variety", "ocean");
  assert.equal(
    openFishing()
      .collection("variety")
      .find(({ name }) => name === caught.name).catches,
    1,
  );
  assert.deepEqual(
    fishing
      .leaderboard()
      .map(({ userId, uniqueCatches, totalCatches }) => [userId, uniqueCatches, totalCatches]),
    [
      ["variety", 3, 3],
      ["volume", 1, 3],
      ["one-catch", 1, 1],
    ],
  );
});

test("the 1,000th fishing cast in a UTC day is the last one that can settle", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const midnight = Date.UTC(2026, 0, 2);
  let coins = 0;
  const fishing = createFishing(
    db,
    (work) => work(),
    () => coins,
    (_user, value) => {
      coins = value;
    },
    (limit) => limit - 1,
  );
  db.prepare(`
    WITH RECURSIVE attempts(n) AS (
      VALUES (1) UNION ALL SELECT n + 1 FROM attempts WHERE n < 999
    )
    INSERT INTO fishing_casts
    SELECT 'earlier-' || n, 'angler', ?, '{"kind":"empty"}' FROM attempts
  `).run(midnight - 2);
  const firstChannel = createFishingSession(fishing.settle, () => Promise.resolve());
  const secondChannel = createFishingSession(fishing.settle, () => Promise.resolve());
  assert.equal(fishing.checkDailyLimit("last", "angler", midnight - 1), undefined);
  const [last, blocked] = await Promise.all([
    firstChannel.cast("last", "angler", "river", midnight - 1),
    secondChannel.cast("blocked", "angler", "ocean", midnight - 1),
  ]);
  assert.equal(last.coins, 1);
  assert.match(blocked.error, /1,000 casts/);
  assert.deepEqual(fishing.checkDailyLimit("blocked", "angler", midnight - 1), blocked);
  assert.equal(fishing.checkDailyLimit("last", "angler", midnight - 1), undefined);
  assert.deepEqual(fishing.settle("last", "angler", "river", midnight - 1), last);
  assert.equal(coins, 1);

  assert.equal(fishing.settle("other-cast", "other-angler", "river", midnight - 1).coins, 1);
  assert.equal(fishing.settle("new-day", "angler", "river", midnight).coins, 1);
});

test("fishing supports overlapping anglers, limits each angler to one cast, and credits each cast once", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let coins = 0;
  const {
    settle: settleCast,
    progress: fishingProgress,
    channelSpot: fishingSpot,
  } = createFishing(
    db,
    (operation) => operation(),
    () => coins,
    (_user, value) => {
      coins = value;
    },
    (limit) => limit - 1,
  );
  const pendingCasts = [];
  const { cast: fish, channelBusy } = createFishingSession(
    settleCast,
    () =>
      new Promise((resolve) => {
        pendingCasts.push(resolve);
      }),
  );
  const pendingCards = [];
  const call = (id, now, guild, args = [], channel, user = "angler") =>
    handleCommand(
      { games: { fish, fishingProgress, fishingSpot } },
      {
        id,
        guildId: guild,
        channelId: guild,
        channel: { name: "reef", ...channel },
        createdTimestamp: now,
        author: { id: user },
        reply: async (payload) => {
          if (payload.nonce !== `f${id}`) return payload;
          pendingCards.push(payload.embeds[0]);
          return { edit: async (result) => result };
        },
      },
      aliases.get("fi"),
      args,
    );
  const first = call("cast", 1000, "first");
  assert.match((await call("overlap", 1001, "second")).content, /line in the water/);
  const second = call("other-cast", 1001, "first", [], undefined, "other-angler");
  assert.equal(pendingCasts.length, 2);
  assert.equal(channelBusy("first"), true);
  assert.equal(coins, 0);
  pendingCasts.shift()();
  assert.match((await first).content, /Reef.*\+1 coin/);
  assert.equal(channelBusy("first"), true);
  pendingCasts.shift()();
  assert.match((await second).content, /Reef.*\+1 coin/);
  assert.equal(channelBusy("first"), false);
  const embedChannel = {
    guild: { members: { me: {} } },
    permissionsFor: () => ({ has: () => true }),
  };
  const replay = call("cast", 1000, "first", [], embedChannel);
  await Promise.resolve();
  assert.equal(pendingCards[0].title, "Line in the water");
  assert.equal(pendingCards[0].fields[0].value, "🪸 Reef");
  assert.equal(pendingCards[0].fields[2].value, "Night");
  pendingCasts.shift()();
  const card = await replay;
  assert.match(card.embeds[0].description, /\+1 coin/);
  assert.equal(card.embeds[0].fields[0].value, "🪸 Reef");
  assert.equal(pendingCards.length, 1);
  assert.equal(card.embeds[0].thumbnail.url, `attachment://${card.files[0].name}`);
  assert.equal(card.files[0].attachment.toString("ascii", 8, 12), "WEBP");
  const odds = await call("odds", 1002, "first", ["odds"]);
  assert.match((await call("level", 1002, "first", ["level"])).content, /Level 1.*0\/30 XP/);
  assert.match((await call("skill", 1002, "first", ["skill"])).content, /Level 1.*0\/30 XP/);
  assert.match(odds.content, /1 Discord coin · \*\*1\.92%/);
  assert.match(odds.content, /Rare · Unlocks at level 6/);
  assert.match(odds.content, /Exceptional · Unlocks at level 17/);
  assert.equal(coins, 2);
  const next = call("next", 1002, "second");
  pendingCasts.shift()();
  assert.match((await next).content, /\+1 coin/);
  assert.equal(coins, 3);
});

test("fishing announces treasure and its coin reward with or without embeds", async () => {
  const games = {
    fishingSpot: () => "ocean",
    fish: async () => ({
      kind: "treasure",
      name: "Abyssal Vault",
      icon: "⚓",
      spot: "Ocean",
      rarity: "Treasure",
      coins: 4000,
    }),
  };
  const cast = (channel) => handleCommand(
    { games },
    { id: "treasure", author: { id: "angler" }, channel, reply: async (payload) => payload },
    "fish",
    [],
  );
  const plain = await cast({});
  assert.match(plain.content, /Treasure found! Abyssal Vault.*\+4,000 coins/);

  const card = await cast({
    guild: { members: { me: {} } },
    permissionsFor: () => ({ has: (flag) => flag === PermissionFlagsBits.EmbedLinks }),
  });
  assert.match(card.embeds[0].title, /Treasure found! Abyssal Vault/);
  assert.match(card.embeds[0].description, /\+4,000 coins/);
});

test("stop and end use the game’s normal authorization, refunds and settlements", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const call = (id, player, channelId, command, args = []) =>
    handleCommand(
      { games },
      { id, channelId, author: { id: player }, reply: async (payload) => payload },
      aliases.get(command) ?? command,
      args,
    );
  games.moveRounds.save("quiz", {
    kind: "gtm",
    game: { moves: ["e2e4"] },
    ply: 0,
    hostId: "host",
  });
  assert.match((await call("denied", "outsider", "quiz", "stop")).content, /Only the game starter/);
  assert.match((await call("end", "host", "quiz", "end")).content, /Guess the Move ended/);

  games.creditDiscordCoins({ id: "deposit", discordId: "host", amount: 100 });
  games.groups.join("lobby", "table", "host", "roulette", 20, "red");
  assert.equal(games.balance("host"), 80);
  await call("close-lobby", "host", "table", "stop");
  assert.equal(games.groups.current("table"), null);
  assert.equal(games.balance("host"), 100);

  games.groups.join("dealt", "table", "host", "baccarat", 20, "player", Date.now(), { solo: true });
  assert.equal(games.groups.current("table").state.stage, "dealing");
  await call("close-dealt", "host", "table", "end");
  const settled = games.receipt("dealt", "host");
  assert.equal(settled.stake, 20);
  assert.equal(games.balance("host"), 80 + settled.payout);
  assert.equal(games.groups.current("table"), null);

  games.deal("hand", "host", "poker", 10, Date.now(), "table");
  const beforeEnd = games.balance("host");
  await call("end-hand", "host", "table", "end", ["poker"]);
  assert.equal(games.current("host"), null);
  assert.equal(games.balance("host"), beforeEnd + games.receipt("end-hand", "host").payout);
});

function blackjackDraws(cards) {
  const deck = Array.from({ length: 52 }, (_, card) => card);
  return new Map(cards.map((card, index) => {
    const tail = deck.length - 1 - index;
    const picked = deck.indexOf(card);
    [deck[tail], deck[picked]] = [deck[picked], deck[tail]];
    return [`${index}:${tail + 1}`, picked];
  }));
}

test("group blackjack posts a dealer embed after the last turn and edits it through settlement", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const channelId = "blackjack";
  for (const user of ["host", "guest"]) {
    games.creditDiscordCoins({ id: user, discordId: user, amount: 100 });
    games.groups.join(user, channelId, user, "blackjack", 10, undefined, 1_000);
  }

  const posts = [];
  const edits = [];
  const discord = {
    guild: { members: { me: {} } },
    permissionsFor: () => ({ has: () => true }),
    send: async (payload) => {
      const message = { id: `message-${posts.length}`, ...payload };
      posts.push(message);
      return message;
    },
    messages: {
      edit: async (id, payload) => {
        edits.push({ id, ...payload });
        return { id };
      },
    },
  };
  const publish = () => publishGroupTable(discord, games.groups.pending()[0], games);
  await publish();
  withGameRandomness(blackjackDraws([0, 13, 10, 6, 9, 7, 8, 26, 38]), () =>
    games.groups.start("start", channelId, "host", "blackjack", 2_000),
  );
  await publish();
  games.groups.act("host-stand", channelId, "host", "stand", 3_000);
  await publish();
  assert.equal(posts.length, 3);

  games.groups.act("guest-bust", channelId, "guest", "hit", 4_000);
  const drawAt = games.groups.current(channelId).next_at;
  games.groups.advance(drawAt);
  assert.equal(games.groups.current(channelId).state.dealerShown, undefined);
  await publish();

  const dealer = posts[3];
  assert.equal(dealer.files[0].description, "Dealer: 2♣ · 2");
  assert.match(edits.at(-1).embeds[0].description, /Turn complete/);
  for (const expected of ["2♣  2♦ · 4", "2♣  2♦  2♥ · 6", "2♣  2♦  2♥  A♥ · 17"]) {
    games.groups.advance(games.groups.current(channelId).next_at);
    await publish();
    assert.equal(edits.at(-1).id, dealer.id);
    assert.equal(edits.at(-1).files[0].description, `Dealer: ${expected}`);
  }
  games.groups.advance(games.groups.current(channelId).next_at);
  await publish();
  assert.equal(edits.at(-1).id, dealer.id);
  assert.match(edits.at(-1).embeds[0].fields[0].value, /<@host>[\s\S]*<@guest>/);
  assert.equal(posts.length, 4);
});

test("solo blackjack reveals each dealer card before settling, even in fast mode", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const user = "host";
  const channelId = "solo";
  games.setBetMode(user, "fast");
  games.creditDiscordCoins({ id: user, discordId: user, amount: 100 });

  // Dealer draws two twos, then a third two and an ace. Player stands on 20.
  const draws = blackjackDraws([0, 13, 10, 6, 26, 38]);
  const message = {
    id: "solo-start", channelId, author: { id: user }, reply: async (payload) => payload,
  };
  withGameRandomness(draws, () =>
    games.groups.join(message.id, channelId, user, "blackjack", 10, undefined, Date.now(), { solo: true }),
  );
  let table = games.groups.current(channelId, "blackjack");
  assert.equal(table.state.solo, true);
  assert.equal(table.state.dealerShown, undefined);
  assert.equal(games.balance(user), 90);

  await handleCommand({ games }, { ...message, id: "stand" }, "stand", []);
  for (const visible of [2, 3, 4]) {
    table = games.groups.current(channelId, "blackjack");
    games.groups.advance(table.next_at);
    const { state } = games.groups.current(channelId, "blackjack");
    assert.ok(state.dealerShown);
    assert.equal(state.dealer.length, visible);
    assert.equal(games.balance(user), 90);
  }
  table = games.groups.current(channelId, "blackjack");
  games.groups.advance(table.next_at);
  assert.deepEqual(games.receipt("solo-start", user).dealer, [0, 13, 26, 38]);
  assert.equal(games.balance(user), 110);
});

test("ending a dealt blackjack table completes every hand and pays each seat once", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  for (const player of ["host", "guest"]) {
    games.creditDiscordCoins({ id: player, discordId: player, amount: 100 });
    games.groups.join(player, "channel", player, "blackjack", 20, undefined, 1000);
  }
  games.groups.join("extra-seat", "channel", "host", "blackjack", 10, undefined, 1100);
  games.groups.join("extra-seat", "channel", "host", "blackjack", 10, undefined, 1200);
  assert.equal(games.groups.current("channel").state.seats.length, 3);
  assert.equal(games.balance("host"), 70);
  games.groups.start("start", "channel", "host", "blackjack", 2000);
  assert.match(
    games.groups.stop("denied", "channel", "guest", "blackjack", 2500).error,
    /Only the table host/,
  );
  assert.deepEqual(games.groups.stop("stop", "channel", "host", "blackjack", 3000), {
    ended: true,
  });
  assert.deepEqual(games.groups.stop("stop", "channel", "host", "blackjack", 3100), {
    ended: true,
  });
  assert.equal(games.groups.current("channel").state.stage, "dealer");
  for (let step = 0; games.groups.current("channel") && step < 20; step++) {
    games.groups.advance(games.groups.current("channel").next_at);
  }
  assert.equal(games.groups.current("channel"), null);
  const first = games.receipt("group:host:host", "host");
  const extra = games.receipt("group:host:host:2", "host");
  const guest = games.receipt("group:host:guest", "guest");
  assert.equal(first.player.length, 2);
  assert.equal(extra.player.length, 2);
  assert.equal(guest.player.length, 2);
  assert.equal(games.balance("host"), 70 + first.payout + extra.payout);
  assert.equal(games.balance("guest"), 80 + guest.payout);
});
