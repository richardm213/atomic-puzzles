import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { handleCommand } from "./commands.js";
import { openGames } from "./games.js";

const message = {
  id: "leaderboard-message",
  author: { id: "111111111111111111" },
  reply: async (payload) => payload,
};

test("prediction rankings use realized prediction P&L regardless of the coin balance", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.pathname, "/api/coins");
    assert.deepEqual(JSON.parse(options.body), { action: "leaderboard" });
    return Response.json({
      result: [
        { username: "richest", realizedPnl: -12, netWorth: 10000 },
        { username: "nonbettor", realizedPnl: 0, netWorth: 2000 },
        { username: "almost", realizedPnl: 50.256, netWorth: 200 },
        { username: "profitable", realizedPnl: 50.258, netWorth: 100 },
      ],
    });
  });
  const { content } = await handleCommand({}, message, "plb", []);
  assert.match(content, /#1.*profitable.*\+50\.26/);
  assert.match(content, /#2.*almost.*\+50\.26/);
  assert.match(content, /#3.*richest.*-12\.00/);
  assert.doesNotMatch(content, /nonbettor|10,000/);
});

test("Discord gambling rankings total only settled game receipts and count expiry once", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "seaside-gambling-rankings-"));
  const path = join(dir, "games.sqlite");
  const games = openGames(path);
  t.after(async () => {
    await games.close();
    await rm(dir, { recursive: true, force: true });
  });
  const first = "111111111111111111";
  const second = "222222222222222222";
  games.creditDiscordCoins({ id: "deposit", discordId: second, amount: 5000 });
  const seed = new DatabaseSync(path);
  try {
    const insert = seed.prepare("INSERT INTO game_receipts VALUES (?, ?, ?)");
    const add = (id, user, kind, details) =>
      insert.run(id, user, JSON.stringify({ kind, stake: 30, ...details }));
    add("flip", first, "betflip", { change: 9 });
    add("duel:example", first, "betdraw", { change: 30, variant: "duel" });
    add("expiry:hand", first, "blackjack", { expired: true, change: -30 });
    add("late-hit", first, "blackjack", { expired: true, change: -30 });
    add("open-hand", first, "poker", { balance: 100 });
    add("raffle", second, "raffle", { change: 3000 });
    add("slots", second, "slots", { change: -30 });
  } finally {
    seed.close();
  }
  const { content } = await handleCommand({ games }, message, "glb", []);
  assert.match(content, /#1.*<@111111111111111111>.*\+9/);
  assert.match(content, /#2.*<@222222222222222222>.*-30/);
});
