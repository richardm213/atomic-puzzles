import assert from "node:assert/strict";
import test from "node:test";

import { ChannelType } from "discord.js";

import { handleCommand } from "./commands.js";

test("Discord checkout requires the linked buyer to confirm the quoted purchase", async (t) => {
  const user = "111111111111111111";
  const id = "222222222222222222";
  const context = { links: { get: () => "buyer" } };
  const settings = {
    SUPABASE_URL: "https://checkout.example",
    SUPABASE_ANON_KEY: "test-public-key",
    DISCORD_SHOP_TOKEN: "test-shop-key",
  };
  for (const [key, value] of Object.entries(settings)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const charges = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.pathname, "/rest/v1/rpc/buy_discord_shop_item");
    assert.deepEqual(JSON.parse(options.body), {
      p_request_id: id,
      p_discord_id: user,
      p_username: "buyer",
      p_item: "theme_amethyst",
      p_quoted_price: 100,
      p_listing_version: null,
    });
    return Response.json({ status: "fulfilled", redemptionId: 123 });
  });
  const attempt = (customId) => handleCommand(context, {
    id,
    author: { id: user },
    reply: async ({ content }) => {
      assert.match(content, /Amethyst theme.*100 coins/);
      const before = charges.mock.callCount();
      return {
        async awaitMessageComponent({ filter }) {
          assert.equal(charges.mock.callCount(), before);
          assert.equal(filter({ user: { id: "333333333333333333" }, customId }), false);
          assert.equal(filter({ user: { id: user }, customId }), true);
          return {
            customId,
            update: async () => {},
            editReply: async (payload) => payload,
          };
        },
      };
    },
  }, "buy", ["2"]);

  await attempt("shop-cancel");
  assert.equal(charges.mock.callCount(), 0);
  const inDm = await handleCommand(context, {
    id,
    author: { id: user },
    channel: { type: ChannelType.DM },
    reply: async (payload) => payload,
  }, "buy", ["2"]);
  assert.match(inDm.content, /server channel/);
  assert.deepEqual(inDm.components, []);
  assert.equal(charges.mock.callCount(), 0);
  const outcome = await attempt("shop-confirm");
  assert.equal(charges.mock.callCount(), 1);
  assert.match(outcome.content, /Purchased.*Amethyst theme/);
});

test("numbered categories keep catalog numbers and opening checkout uses the displayed quote", async (t) => {
  const id = "a74c56d1-4dd6-47f0-8cdf-15a8f0dc17d8";
  const source = [{ id, title: "Atomic starter line", price: 90, version: 2 }];
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ result: source }));
  const context = { links: { get: () => "buyer" } };
  const call = (command, args, reply = async (payload) => ({
    ...payload,
    createMessageComponentCollector: () => ({ on: () => {} }),
  })) => handleCommand(context, { author: { id: "buyer-id" }, reply }, command, args);

  const discord = await call("shop", ["discord"]);
  assert.match(discord.content, /#3 · 1 month Discord Nitro Basic.*\n`\.buy 3`/);

  const openings = await call("shop", ["openings"]);
  const number = /#(\d+) · Atomic starter line/.exec(openings.content)?.[1];
  assert.ok(number);
  assert.ok(openings.content.includes(`\`.buy ${number}\``));

  source.unshift({ id: "96ab030a-7afa-4c1e-8386-f143c242aba0", title: "New listing", price: 20, version: 1 });
  await call("buy", [number], async ({ content }) => {
    assert.match(content, /Atomic starter line.*90 coins/);
    return {
      awaitMessageComponent: async () => ({ customId: "shop-cancel", update: async () => {} }),
    };
  });
  assert.equal(fetch.mock.callCount(), 1);
});
