import assert from "node:assert/strict";
import test from "node:test";

import { handleCommand, knownCommands } from "./commands.js";

test(".bets shows the cost and full winning payout for each open site position", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url.pathname, "/api/betting");
    assert.deepEqual(JSON.parse(body), { action: "bettorProfile", username: "linked-player" });
    return Response.json({
      result: {
        openCost: 12.5,
        markets: {
          awc: { title: "AWC quarterfinal", yes: "Player A", no: "Player B" },
          ban: { title: "Ban by the end of the year?", yes: "Ban", no: "No ban" },
        },
        openPositions: [
          { marketId: "awc", outcome: "yes", quantity: 20, cost: 8.25 },
          { marketId: "ban", outcome: "no", quantity: 10, cost: 4.25 },
        ],
      },
    });
  });
  assert.ok(knownCommands.has("bets"));
  const message = {
    id: "request",
    author: { id: "discord-user" },
    channel: { guild: { members: { me: {} } }, permissionsFor: () => ({ has: () => true }) },
    reply: async (payload) => payload,
  };
  const result = await handleCommand(
    { links: new Map([[message.author.id, "linked-player"]]) },
    message,
    "bets",
    [],
  );
  const [embed] = result.embeds;
  assert.match(embed.description, /12\.5 coins staked.*2 open bets/);
  const [awc, ban] = embed.fields;
  assert.match(awc.value, /Player A.*Staked:\*\* 8\.25\n.*20 payout.*\+11\.75 net/);
  assert.match(ban.value, /No ban.*Staked:\*\* 4\.25\n.*10 payout.*\+5\.75 net/);
  const [button] = result.components[0].toJSON().components;
  assert.equal(new URL(button.url).pathname, "/@/linked-player/betting");
  assert.equal(fetch.mock.callCount(), 1);
});
