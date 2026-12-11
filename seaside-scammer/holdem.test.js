import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { describeCard, pokerNames, pokerRank } from "./modules/gambling/casino-rules.js";
import { aliases, handleCommand, isImmediateGameCommand, knownCommands } from "./commands.js";
import { openGames } from "./games.js";
import { publishGroupTable } from "./modules/gambling/group-publish.js";
import { holdemPresetWager, holdemSettlement, holdemTimeout, playHoldem } from "./modules/gambling/holdem.js";
import { holdemPayload, pokerInteraction } from "./modules/gambling/poker-discord.js";

const players = ["111111111111111111", "222222222222222222", "333333333333333333"];
const channel = "table";

test("a multiplayer Hold’em hand keeps cards private, resumes on restart and settles each player once", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "seaside-holdem-"));
  const path = join(directory, "games.sqlite");
  let games = openGames(path);
  t.after(async () => {
    await games.close();
    await rm(directory, { recursive: true, force: true });
  });
  const tableId = "999999999999999999";
  const command = (id, user, command, args) =>
    handleCommand(
      { games },
      {
        id,
        channelId: channel,
        author: { id: user },
        reply: async (payload) => payload,
      },
      command,
      args,
    );
  for (const user of players) games.creditDiscordCoins({ id: user, discordId: user, amount: 100 });
  await command(tableId, players[0], "poker", ["5", "25"]);
  await command("join", players[1], "join", []);
  await command("join-explicit", players[2], "join", ["poker"]);
  await command("start", players[0], "start", []);
  const current = () => games.groups.current(channel, "poker");
  assert.equal(current().state.seats.length, 3);
  const publicTable = await holdemPayload(current(), false, games.balance);
  const handButton = publicTable.components[0]
    .toJSON()
    .components.find(({ label }) => label === "My cards");
  assert.doesNotMatch(publicTable.content, /\x60(?:[2-9JQKA]|10)[♣♦♥♠]\x60/);
  const withDifferentCards = current();
  withDifferentCards.state.seats[0].cards = [0, 1];
  const otherBoard = await holdemPayload(withDifferentCards, false, games.balance);
  assert.deepEqual(publicTable.files[0].attachment, otherBoard.files[0].attachment);
  const hand = (id) =>
    pokerInteraction(games, {
      channelId: channel,
      user: { id },
      customId: handButton.custom_id,
      isButton: () => true,
      inGuild: () => true,
      deferUpdate: async () => {},
      followUp: async (payload) => payload,
    });
  const privateReply = await hand(players[0]);
  assert.equal(privateReply.flags, 64);
  assert.match(privateReply.content, /Your Hold’em cards.*[♣♦♥♠]/);
  assert.doesNotMatch((await hand("spectator")).content, /[♣♦♥♠]/);

  const actor = () => current().state.seats[current().state.turn].user;
  let now = Date.now();
  const play = (id, action, amount, expected) =>
    games.groups.actPoker(id, channel, actor(), action, amount, expected, now++);
  assert.ok(
    games.groups.actPoker("out-of-turn", channel, "spectator", "check", undefined, undefined, now)
      .error,
  );
  const stale = { id: tableId, revision: current().revision };
  assert.ok(play("too-high", "bet", 26).error);
  assert.equal(play("bet", "bet", 5).played, "bet");
  assert.ok(play("stale", "call", undefined, stale).error);
  assert.equal(play("raise", "raise", 10).played, "raise");
  for (const total of [15, 20, 25]) {
    assert.equal(play(`raise-${total}`, "raise", total).played, "raise");
  }
  assert.ok(play("over-cap", "raise", 30).error);
  assert.equal(play("call", "call").played, "call");
  const before = current().state;
  await games.close();
  games = openGames(path);
  assert.deepEqual(current().state, before);
  const caller = actor();
  assert.equal(play("last-call", "call").played, "call");
  assert.deepEqual(games.groups.actPoker("last-call", channel, caller, "call"), { played: "call" });
  assert.equal(current().state.board.length, 3);
  assert.ok(games.groups.stop("abandon", channel, players[0], "poker", now).error);
  for (let moves = 0; current() && moves < 12; moves++)
    assert.equal(play(`check-${moves}`, "check").played, "check");
  assert.equal(current(), null);
  assert.equal(
    players.reduce((sum, user) => sum + games.balance(user), 0),
    300,
  );
  for (const user of players) {
    assert.equal(games.betStats(user, "poker").rounds, 1);
    assert.equal(games.betStats(user, "poker").wagered, 30);
  }
  assert.match((await command("last", players[0], "last", [])).content, /Texas Hold’em/);
});

test("a settled hand posts a separate illustrated result and retires the original buttons", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const [host, guest] = players;
  for (const user of [host, guest])
    games.creditDiscordCoins({ id: user, discordId: user, amount: 20 });
  games.groups.openPoker("999999999999999999", channel, host, { ante: 5, opponent: guest });
  games.groups.joinPoker("accept", channel, guest);
  const current = () => games.groups.current(channel, "poker");
  for (const id of ["check-first", "check-second"]) {
    const { state } = current();
    assert.equal(
      games.groups.actPoker(id, channel, state.seats[state.turn].user, "check").played,
      "check",
    );
  }
  const table = current();
  assert.equal(table.state.board.length, 3);
  games.groups.markPublished(table.id, "original", table.revision);
  assert.equal(
    games.groups.actPoker("fold", channel, table.state.seats[table.state.turn].user, "fold").played,
    "fold",
  );
  const [finished] = games.groups.pending();
  const calls = [];
  const discordChannel = {
    guild: { members: { me: {} } },
    permissionsFor: () => ({ has: () => true }),
    messages: {
      edit: async (...args) => {
        calls.push(["edit", ...args]);
      },
    },
    send: async (payload) => {
      calls.push(["send", payload]);
      return { id: "results" };
    },
  };
  await publishGroupTable(discordChannel, finished, games);
  assert.deepEqual(calls[0], ["edit", "original", { components: [] }]);
  assert.equal(calls.length, 2);
  const [action, result] = calls[1];
  assert.equal(action, "send");
  assert.equal(result.reply.messageReference, "original");
  assert.equal(result.enforceNonce, true);
  assert.equal(result.files[0].name, "holdem-table.png");
  assert.match(result.embeds[0].description, /Folded/);
  assert.match(result.embeds[0].description, /Won.*\+5/);
  assert.match(result.embeds[0].description, /Lost.*-5/);
  for (const seat of table.state.seats) {
    const combo = pokerNames[pokerRank([...seat.cards, ...table.state.board])[0]];
    assert.ok(result.embeds[0].description.includes(combo));
  }
  assert.equal((result.embeds[0].description.match(/`(?:[2-9JQKA]|10)[♣♦♥♠]`/g) ?? []).length, 7);
  assert.deepEqual(games.groups.pending(), []);
});

test("the host can use .start as soon as a group poker table has two players", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const [host, guest] = players;
  const message = (id, user) => ({
    id,
    channelId: channel,
    author: { id: user },
    reply: async (payload) => payload,
  });
  const start = (id, user) => handleCommand({ games }, message(id, user), "start", []);
  for (const user of [host, guest])
    games.creditDiscordCoins({ id: user, discordId: user, amount: 20 });
  games.groups.openPoker("open-group", channel, host, { ante: 5 });
  assert.ok(knownCommands.has("start"));
  assert.match((await start("too-early", host)).content, /At least two players/);

  await handleCommand({ games }, message("join-group", guest), "join", []);
  assert.equal(games.groups.current(channel, "poker").state.stage, "lobby");
  assert.match((await start("guest-start", guest)).content, /Only the host/);
  const hostMessage = message("host-start", host);
  assert.equal(isImmediateGameCommand(games, hostMessage, "start", []), true);
  assert.equal(await start(hostMessage.id, host), undefined);
  const { state } = games.groups.current(channel, "poker");
  assert.equal(state.stage, "betting");
  assert.deepEqual(
    state.seats.map(({ cards }) => cards.length),
    [2, 2],
  );
});

test("Hold’em side pots split ties, retain dead money and refund the unmatched raise", () => {
  // A and B play the board's wheel. C makes a six-high straight, and D folded.
  const seats = [
    { cards: [21, 32], stake: 3 },
    { cards: [22, 33], stake: 9 },
    { cards: [17, 34], stake: 3 },
    { cards: [20, 31], stake: 8, folded: true },
  ];
  const state = { seats, board: [12, 13, 27, 41, 3], first: 0 };
  holdemSettlement(state);
  assert.deepEqual(
    seats.map(({ payout }) => payout),
    [0, 10, 12, 0],
  );
  assert.equal(seats[1].refund, 1);
  assert.equal(seats[1].stake, 8);

  const tied = {
    seats: [
      { cards: [21, 32], stake: 3.01 },
      { cards: [22, 33], stake: 3.01 },
      { cards: [20, 31], stake: 3.01, folded: true },
    ],
    board: state.board,
    first: 1,
  };
  holdemSettlement(tied);
  assert.deepEqual(
    tied.seats.map(({ payout }) => payout),
    [4.51, 4.51, 0],
  );
  assert.equal(tied.seats[1].refund, 0.01);
  assert.equal(tied.seats[1].stake, 3);

  const foldedSidePot = {
    seats: [{ stake: 3 }, { stake: 8, folded: true }, { stake: 9, folded: true }],
    first: 0,
  };
  holdemSettlement(foldedSidePot);
  assert.equal(foldedSidePot.seats[0].payout, 19);
  assert.equal(foldedSidePot.seats[2].refund, 1);
});

test("a Hold’em short call after a site penalty can only use the player's remaining coins", () => {
  const seat = { user: "caller", stake: 5, streetStake: 0 };
  const state = { seats: [seat], turn: 0, high: 10 };
  assert.equal(
    playHoldem(state, "call", undefined, -3, () => assert.fail("No debit is owed")),
    undefined,
  );
  assert.equal(seat.stake, 5);
  assert.equal(seat.streetStake, 0);
  assert.equal(seat.allIn, true);
});

test("Hold’em wager presets size from the pot after calling and respect the table cap", () => {
  const state = {
    high: 10,
    minRaise: 5,
    betLimit: 65,
    turn: 0,
    seats: [{ stake: 20, streetStake: 0 }, { stake: 30, streetStake: 10 }],
  };
  assert.deepEqual(holdemPresetWager(state, "halfpot", 80), { action: "raise", amount: 40 });
  assert.deepEqual(holdemPresetWager(state, "pot", 80), { action: "raise", amount: 65 });
  assert.equal(holdemPresetWager(state, "allin", 80), undefined);
  assert.deepEqual(holdemPresetWager(state, "allin", 8), { action: "call", amount: 8 });
});

test("Hold’em counts the ante and earlier streets toward the hand limit", () => {
  const seat = { user: "caller", stake: 995.5, streetStake: 0 };
  const state = {
    high: 10, minRaise: 5, betLimit: 100, turn: 0,
    seats: [seat, { stake: 20, streetStake: 10 }],
  };
  assert.ok(playHoldem(state, "raise", 15, 100, () => assert.fail("No debit is owed")));
  assert.equal(playHoldem(state, "call", undefined, 100, (user, debit) => {
    assert.equal(user, "caller");
    assert.equal(debit, 4.5);
  }), undefined);
  assert.equal(seat.stake, 1_000);
  assert.equal(seat.allIn, true);
});

test("a short Hold’em call settles the shared wallet and side pot together", async (t) => {
  const [host, short, guest] = players;
  const remote = { [host]: 100, [short]: 7, [guest]: 100 };
  const games = openGames(":memory:", {
    sharedWallet: {
      links: { list: () => players.map((discordId) => ({ discordId, username: discordId })) },
      reconcile: async () => {},
      balances: async () => ({ ...remote }),
      apply: async ({ entries }) => {
        assert.ok(entries.every(({ discordId, expected }) => expected === remote[discordId]));
        for (const { discordId, delta } of entries) remote[discordId] += delta;
        return "applied";
      },
    },
  });
  t.after(games.close);
  await games.groups.openPoker("open", channel, host, { ante: 5 }, 0);
  await games.groups.joinPoker("short-join", channel, short, undefined, 1);
  await games.groups.joinPoker("guest-join", channel, guest, undefined, 2);
  await games.groups.start("start", channel, host, "poker", 3);
  for (let i = 0; i < 18; i++) {
    const table = games.groups.current(channel, "poker");
    if (!table) break;
    const { state } = table;
    const seat = state.seats[state.turn];
    const action =
      state.street === 0 && !state.high && seat.user !== short
        ? "bet"
        : state.high > seat.streetStake
          ? "call"
          : "check";
    const outcome = await games.groups.actPoker(
      `turn-${i}`,
      channel,
      seat.user,
      action,
      10,
      undefined,
      4 + i,
    );
    assert.equal(outcome.played, action);
  }
  assert.equal(games.groups.current(channel, "poker"), null);
  assert.equal(games.last(short).stake, 7);
  assert.ok(games.last(short).payout <= 21);
  assert.equal(games.last(guest).stake, 15);
  assert.equal(
    Object.values(remote).reduce((sum, balance) => sum + balance),
    207,
  );
});

test("Hold’em reveals the all-in board one card at a time after a silent call", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const [host, guest] = players;
  const id = "999999999999999999";
  for (const user of [host, guest]) {
    games.creditDiscordCoins({ id: user, discordId: user, amount: 10 });
  }
  const current = () => games.groups.current(channel, "poker");
  games.groups.openPoker(id, channel, host, { ante: 5 });
  games.groups.joinPoker("join", channel, guest, id);
  games.groups.start("start", channel, host, "poker");
  const actor = () => current().state.seats[current().state.turn].user;
  const bettor = actor();
  const refreshed = [];
  const act = (action, customId) =>
    pokerInteraction(
      games,
      {
        id: action,
        channelId: channel,
        user: { id: actor() },
        customId: customId ?? `holdem:${id}:${current().revision}:${action}`,
        isButton: () => true,
        inGuild: () => true,
        deferUpdate: async () => {},
        followUp: async () => assert.fail("A successful move should only update the table"),
      },
      () => refreshed.push(action),
    );
  const prompt = await holdemPayload(current(), false, games.balance);
  const presets = prompt.components[1].toJSON().components;
  assert.deepEqual(presets.map(({ label }) => label), [
    "½ pot · 5",
    "1× pot · 5",
    "All in · 5",
    "Bet…",
  ]);
  assert.ok(
    games.groups.actPoker("changed-size", channel, bettor, "allin", 4).error,
  );
  assert.equal(games.balance(bettor), 5);
  await act("allin", presets[2].custom_id);
  assert.equal(current().state.stage, "betting");
  await act("call");
  assert.deepEqual(refreshed, ["allin", "call"]);
  assert.equal(current().state.stage, "runout");
  assert.equal(current().state.board.length, 0);
  const payload = await holdemPayload(current(), false, games.balance);
  assert.deepEqual(payload.components[0].toJSON().components.map(({ label }) => label), [
    "My cards",
  ]);
  for (let count = 1; count <= 5; count++) {
    const due = current().next_at;
    games.groups.advance(due - 1);
    assert.equal(current().state.board.length, count - 1);
    games.groups.advance(due);
    assert.equal(current().state.board.length, count);
    assert.equal(games.last(bettor), null);
  }
  assert.deepEqual(
    [current().state.street, current().state.deck.length],
    [3, 40],
  );
  const settleAt = current().next_at;
  games.groups.advance(settleAt);
  games.groups.advance(settleAt);
  assert.equal(current(), null);
  assert.equal(games.balance(host) + games.balance(guest), 20);
  assert.equal(games.betStats(host, "poker").rounds, 1);
});

test("a heads-up invitation reserves the seat and a missed turn facing a bet folds", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const [host, guest, outsider] = players;
  for (const user of players) games.creditDiscordCoins({ id: user, discordId: user, amount: 20 });
  const options = { ante: 5, opponent: guest };
  games.groups.openPoker("expired", channel, host, options, 0);
  assert.ok(games.groups.joinPoker("intruder", channel, outsider, "expired", 1).error);
  games.groups.advance(holdemTimeout);
  assert.equal(games.balance(host), 20);
  assert.equal(games.betStats(host, "poker").rounds, 0);

  const now = holdemTimeout + 1;
  const duel = "999999999999999999";
  const duelCommand = (id, user, opponent, args) =>
    handleCommand(
      { games },
      {
        id,
        channelId: channel,
        author: { id: user },
        mentions: { members: new Map([[opponent, { user: { id: opponent, bot: false } }]]) },
        reply: async (payload) => payload,
      },
      aliases.get("pd"),
      args,
    );
  await duelCommand(duel, host, guest, [`<@${guest}>`, "5", "18"]);
  assert.ok(games.groups.joinPoker("old-button", channel, guest, "expired", now).error);
  const invitation = await holdemPayload(games.groups.current(channel, "poker"), false, games.balance);
  const [accept] = invitation.components[0].toJSON().components;
  const feedback = [];
  await pokerInteraction(
    games,
    {
      id: "accepted",
      channelId: channel,
      user: { id: guest },
      customId: accept.custom_id,
      isButton: () => true,
      inGuild: () => true,
      deferUpdate: async () => {
        feedback.push("acknowledged");
      },
      followUp: async (payload) => {
        feedback.push(payload);
      },
    },
    () => feedback.push(games.groups.current(channel, "poker").state.stage),
  );
  const table = games.groups.current(channel, "poker");
  const hand = table.state.seats.find(({ user }) => user === guest).cards;
  assert.deepEqual(feedback, [
    "acknowledged",
    "betting",
    { content: `**Your Hold’em cards** ${hand.map((card) => `\`${describeCard(card)}\``).join("  ")}`, flags: 64 },
  ]);
  assert.equal(
    table.state.seats.every(({ cards }) => cards.length === 2),
    true,
  );
  const first = table.state.seats[table.state.turn].user;
  assert.equal(
    games.groups.actPoker("bet", channel, first, "bet", 5, undefined, Date.now()).played,
    "bet",
  );
  games.groups.advance(Date.now() + holdemTimeout);
  assert.equal(games.groups.current(channel, "poker"), null);
  assert.equal(games.balance(first), 25);
  assert.equal(games.last(first).stake, 5);
  assert.match(
    (await duelCommand("outsider-rematch", outsider, host, ["again"])).content,
    /haven’t finished a poker duel/,
  );
  const hostBalance = games.balance(host);
  await duelCommand("rematch", guest, host, ["again"]);
  const rematch = games.groups.current(channel, "poker");
  assert.equal(rematch.state.stage, "lobby");
  assert.deepEqual(
    [rematch.state.host, rematch.state.opponent, rematch.state.ante, rematch.state.betLimit],
    [guest, host, 5, 18],
  );
  assert.equal(games.balance(host), hostBalance);
});
