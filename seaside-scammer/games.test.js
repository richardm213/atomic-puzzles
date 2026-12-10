import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import sharp from "sharp";

import {
  baccaratRound,
  betDrawResult,
  blackjackTotal,
  jokerCard,
  pokerRank,
  roulettePayout,
  rouletteWheel,
  shuffledDeck,
  slotMultipliers,
  slotPayout,
} from "./casino-rules.js";
import { handleCoinAdmin } from "./coin-admin.js";
import { aliases, handleCommand, knownCommands } from "./commands.js";
import { castLine, createFishing, fishingCooldownMs } from "./fishing.js";
import { openGames } from "./games.js";
import { renderResult, resultEmbed } from "./result-image.js";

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

test("roulette zero pockets, baccarat natural and soft aces use their standard rules", () => {
  assert.equal(roulettePayout(0, "even", 10), 0);
  assert.equal(roulettePayout(0, 0, 10), 360);
  assert.equal(roulettePayout("00", "00", 10), 360);
  assert.equal(roulettePayout("00", 0, 10), 0);
  assert.equal(roulettePayout("00", "even", 10), 0);
  assert.equal(new Set(rouletteWheel).size, 38);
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

test("a group roulette spin records one result for the table and settles each stake once", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "alice-fund", discordId: "alice", amount: 1_500 });
  games.creditDiscordCoins({ id: "bob-fund", discordId: "bob", amount: 50 });
  assert.ok(games.groups.join("over-balance", "channel", "alice", "roulette", 1_501, 0, 0).error);
  assert.deepEqual(games.groups.join("open", "channel", "alice", "roulette", 1_500, 0, 0), {
    opened: true,
    stake: 1_500,
  });
  games.groups.join("join", "channel", "bob", "roulette", 15, "00", 1);
  games.groups.join("join", "channel", "bob", "roulette", 15, "00", 1);
  assert.equal(games.groups.join("red", "channel", "bob", "roulette", 20, "red", 2).added, true);
  games.groups.join("top-up", "channel", "bob", "roulette", 5, "red", 3);
  assert.ok(games.groups.join("too-much", "channel", "bob", "roulette", 11, "high", 4).error);
  assert.equal(games.balance("bob"), 10);
  games.groups.advance(20_000);
  games.groups.advance(20_001);
  const alice = games.last("alice");
  const bob = games.last("bob");
  assert.equal(alice.number, bob.number);
  assert.equal(games.balance("alice"), roulettePayout(alice.number, 0, 1_500));
  assert.deepEqual(bob.wagers, [
    { bet: "00", stake: 15 },
    { bet: "red", stake: 25 },
  ]);
  assert.equal(
    games.balance("bob"),
    10 + roulettePayout(bob.number, "00", 15) + roulettePayout(bob.number, "red", 25),
  );
  assert.equal(games.rouletteTableCount("channel"), 1);
  assert.equal(games.roulettePlayerCount("bob"), 1);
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
  assert.equal(games.groups.join("seat", "channel", "bob", "roulette", 10, "00", 4).stake, 10);

  games.groups.advance(20_003);
  assert.equal(games.channelBusy("channel"), false);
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

  assert.equal(play("fast", 5, "tie", 3_300).stake, 5);
  const second = games.receipt("fast", user);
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

test("coin returns survive a restart, restore rejected debits once, and exclude GTE winnings", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-coin-return-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "games.sqlite");
  const first = openGames(path);
  try {
    first.creditDiscordCoins({ id: "deposit", discordId: "alice", amount: 50 });
    first.eloRounds.save("channel", "quiz", {}, 1);
    const [round] = first.eloRounds.due();
    first.eloRounds.award(round, [{ user: "alice", amount: 6 }]);
    assert.equal(first.balance("alice"), 56);
    assert.match(first.coinReturns.reserve("too-much", "alice", "alice-site", 51).error, /50/);
    assert.equal(first.coinReturns.reserve("return", "alice", "alice-site", 40).status, "pending");
    assert.equal(first.balance("alice"), 16);
  } finally {
    first.close();
  }

  const games = openGames(path);
  t.after(games.close);
  const [queued] = games.coinReturns.pending();
  assert.deepEqual(games.coinReturns.reserve("return", "alice", "alice-site", 40), queued);
  assert.equal(games.balance("alice"), 16);
  games.coinReturns.finish(queued.id, "rejected");
  games.coinReturns.finish(queued.id, "rejected");
  assert.equal(games.balance("alice"), 56);
  games.coinReturns.reserve("retry", "alice", "alice-site", 50);
  games.coinReturns.finish("retry", "returned");
  games.coinReturns.finish("retry", "returned");
  assert.deepEqual(games.coinReturns.pending(), []);
  assert.equal(games.balance("alice"), 6);
});

test("wagers consume Discord-only funds first and leave unused or later deposits refundable", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "alice-deposit", discordId: "alice", amount: 100 });
  games.claimTimely("timely", "alice");

  assert.ok(games.play("failed", "alice", "betflip", 103, "heads").error);
  games.play("solo", "alice", "betflip", 5, "heads");
  assert.match(games.coinReturns.reserve("too-much", "alice", "alice", 98).error, /97/);
  assert.equal(games.coinReturns.reserve("alice-return", "alice", "alice", 97).status, "pending");

  games.creditDiscordCoins({ id: "bob-deposit", discordId: "bob", amount: 100 });
  games.groups.join("group", "table", "bob", "roulette", 10, "red");
  games.creditDiscordCoins({ id: "bob-later", discordId: "bob", amount: 10 });
  assert.equal(games.coinReturns.reserve("bob-return", "bob", "bob", 100).status, "pending");
});

test("banking preserves return eligibility and a gift does not transfer it", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "deposit", discordId: "alice", amount: 50 });
  games.bank.move("bank", "alice", "deposit", 20);
  games.give("gift", "alice", "bob", 10);
  assert.match(games.coinReturns.reserve("bob-return", "bob", "bob", 1).error, /up to 0/);
  assert.match(games.coinReturns.reserve("banked", "alice", "alice", 21).error, /up to 20/);
  games.bank.move("withdraw", "alice", "withdraw", 20);
  assert.equal(games.coinReturns.reserve("return", "alice", "alice", 40).status, "pending");
});

test("legacy reconstruction keeps deposits made after a recorded wager refundable", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-legacy-returns-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "games.sqlite");
  const initial = openGames(path);
  const wagerTime = Date.parse("2026-12-06T12:00:00Z");
  const wagerId = String(BigInt(wagerTime - 1_420_070_400_000) << 22n);
  try {
    initial.creditDiscordCoins({ id: "old", discordId: "alice", amount: 10 });
    initial.play(wagerId, "alice", "betflip", 10, "heads");
    initial.creditDiscordCoins({ id: "new", discordId: "alice", amount: 20 });
  } finally {
    initial.close();
  }
  const db = new DatabaseSync(path);
  db.exec("DROP TABLE refundable_coin_balances");
  db.close();

  const upgraded = openGames(path, {
    legacyDepositTimes: { old: "2026-12-06T11:00:00Z", new: "2026-12-06T13:00:00Z" },
  });
  t.after(upgraded.close);
  assert.match(upgraded.coinReturns.reserve("too-much", "alice", "alice", 21).error, /up to 20/);
  assert.equal(upgraded.coinReturns.reserve("return", "alice", "alice", 20).status, "pending");
});

test("only the operator can seize available wallet and bank coins, and a retry uses its original receipt", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const target = "111111111111111111";
  const operator = "222222222222222222";
  const state = { games, coinOperatorId: operator };
  games.creditDiscordCoins({ id: "deposit", discordId: target, amount: 100 });
  games.bank.move("bank", target, "deposit", 70);
  const message = {
    id: "seizure",
    author: { id: target },
    mentions: { members: new Map([[target, { user: { bot: false } }]]) },
  };
  const reply = (_, content) => content;
  const args = ["50", `<@${target}>`, "test"];
  assert.match(await handleCoinAdmin(state, message, "seize", args, reply), /Only Seaside/);
  assert.match(await handleCoinAdmin(state, message, "gift", args, reply), /Only Seaside/);
  assert.equal(games.totalCoins(target), 100);

  message.author.id = operator;
  await handleCoinAdmin(state, message, "seize", args, reply);
  await handleCoinAdmin(state, message, "seize", args, reply);
  assert.equal(games.balance(target), 0);
  assert.equal(games.bank.balance(target), 50);
  games.bank.move("withdraw", target, "withdraw", 50);
  assert.equal(games.coinReturns.reserve("return", target, "recipient", 50).status, "pending");
});

test("seize all keeps its original receipt if the wallet later receives a deposit", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  games.creditDiscordCoins({ id: "deposit", discordId: "recipient", amount: 30 });
  assert.deepEqual(games.seizeCoins("seize", "owner", "recipient", "all", ""), { amount: 30 });
  games.creditDiscordCoins({ id: "later", discordId: "recipient", amount: 20 });
  assert.deepEqual(games.seizeCoins("seize", "owner", "recipient", "all", ""), { amount: 30 });
  assert.equal(games.balance("recipient"), 20);
});

test("the bot exposes the same full wallet through .$ and .cur", async () => {
  for (const command of [
    "add",
    "return",
    "send",
    "coins",
    "c",
    "net",
    "networth",
    "cash",
    "points",
  ]) {
    assert.equal(knownCommands.has(aliases.get(command) ?? command), false);
  }
  const player = "111111111111111111";
  const context = {
    games: { readWalletBalance: async (id) => (id === player ? 123 : 0) },
    links: new Map([[player, "site-player"]]),
  };
  const message = { id: "message", author: { id: player }, reply: async (payload) => payload };
  const command = (name) => handleCommand(context, message, aliases.get(name) ?? name, []);
  const balance = await command("$");
  assert.match(balance.content, /123/);
  assert.deepEqual(await command("cur"), balance);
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

test("fishing keeps the published base outcome weights across all coastal spots", () => {
  const commonFish = new Set();
  for (const spot of ["harbor", "reef", "offshore"]) {
    const counts = {};
    for (let outcome = 0; outcome <= 100; outcome++) {
      const result = castLine(spot, (limit) => (limit === 101 ? outcome : 0));
      counts[result.kind] = (counts[result.kind] ?? 0) + 1;
      if (result.kind === "fish") commonFish.add(result.name);
    }
    assert.deepEqual(counts, { fish: 80, salvage: 15, empty: 5, coin: 1 });
  }
  assert.equal(commonFish.size, 3);
  assert.equal(castLine("reef", (limit) => (limit === 100 ? 99 : 0)).rarity, "Exceptional");
});

test("a fishing coin is credited once and the cooldown follows the player between servers", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let coins = 0;
  const fish = createFishing(
    db,
    (operation) => operation(),
    () => coins,
    (_user, value) => {
      coins = value;
    },
    () => 100,
  );
  const call = (id, now, guild, args = ["reef"], channel) =>
    handleCommand(
      { games: { fish } },
      {
        id,
        guildId: guild,
        channel,
        createdTimestamp: now,
        author: { id: "angler" },
        reply: async (payload) => payload,
      },
      aliases.get("fi"),
      args,
    );
  assert.match((await call("cast", 1000, "first")).content, /Reef.*\+1 coin/);
  assert.match((await call("repeat", 1001, "second")).content, /cast again/);
  assert.match((await call("cast", 1000, "first")).content, /Reef.*\+1 coin/);
  const embedChannel = {
    guild: { members: { me: {} } },
    permissionsFor: () => ({ has: () => true }),
  };
  const card = await call("cast", 1000, "first", ["reef"], embedChannel);
  assert.match(card.embeds[0].title, /\+1 coin/);
  assert.equal(card.embeds[0].footer.text, "Reef");
  const odds = await call("odds", 1002, "first", ["odds"]);
  assert.match(odds.content, /1 Discord coin · 1\/101 · \*\*0\.99%/);
  assert.match(odds.content, /Exceptional · 1\/100 of fish catches · \*\*0\.79%/);
  assert.equal(coins, 1);
  assert.match((await call("next", 1000 + fishingCooldownMs, "second")).content, /\+1 coin/);
  assert.equal(coins, 2);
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
  assert.equal(games.coinReturns.reserve("can-return", "host", "host", 100).status, "pending");
  games.coinReturns.finish("can-return", "rejected");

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

test("ending a dealt blackjack table completes every hand and pays each seat once", (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  for (const player of ["host", "guest"]) {
    games.creditDiscordCoins({ id: player, discordId: player, amount: 100 });
    games.groups.join(player, "channel", player, "blackjack", 20, undefined, 1000);
  }
  games.groups.start("start", "channel", "host", "blackjack", 2000);
  assert.match(
    games.groups.stop("denied", "channel", "guest", "blackjack", false, 2500).error,
    /Only the table host/,
  );
  assert.deepEqual(games.groups.stop("stop", "channel", "host", "blackjack", false, 3000), {
    ended: true,
  });
  assert.deepEqual(games.groups.stop("stop", "channel", "host", "blackjack", false, 3100), {
    ended: true,
  });
  assert.equal(games.groups.current("channel"), null);
  for (const player of ["host", "guest"]) {
    const result = games.receipt(`group:host:${player}`, player);
    assert.equal(result.player.length, 2);
    assert.equal(games.balance(player), 80 + result.payout);
  }
});
