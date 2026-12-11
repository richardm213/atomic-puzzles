import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import { ChannelType } from "discord.js";

import { handleCommand, preservesCase } from "./commands.js";

test("module help and command aliases use the same registered metadata", async () => {
  const show = (name, ...args) =>
    handleCommand(
      {},
      {
        author: { id: "reader" },
        reply: async (payload) => payload,
      },
      name,
      args,
    );

  const directory = await show("modules");
  for (const module of ["economy", "gambling", "chess", "fishing", "quests", "raffles", "help"]) {
    assert.ok(directory.content.includes(`.commands ${module}`));
  }
  const fishing = await show("cmds", "fish");
  assert.match(fishing.content, /## Fishing/);
  assert.match(fishing.content, /fishing log/);
  assert.doesNotMatch(fishing.content, /roulette|\.buy/);

  const questHelp = await show("h", ".claim");
  assert.match(questHelp.content, /<game-1-id> \[game-2-id\]/);
  assert.match((await show("help", ".buy")).content, /server channel/);
  assert.match((await show("help", ".fi")).content, /## \.fish/);
});

test("Urban Dictionary buttons page through the same fetched definitions", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.searchParams.get("term"), "touch grass");
    return Response.json({
      list: [
        {
          word: "touch grass",
          definition: "Definition one",
          permalink: "https://www.urbandictionary.com/define.php?defid=1",
          thumbs_up: 0,
          thumbs_down: 0,
        },
        {
          word: "touch grass",
          definition: "Definition two",
          example: "Take a break.",
          thumbs_up: 7,
        },
      ],
    });
  });
  const collector = new EventEmitter();
  let initial;
  let canInteract;
  const message = {
    author: { id: "reader" },
    channel: { type: ChannelType.DM },
    reply: async (payload) => {
      initial = payload;
      return {
        createMessageComponentCollector: ({ filter }) => {
          canInteract = filter;
          return collector;
        },
      };
    },
  };
  await handleCommand({}, message, "ud", ["touch", "grass"]);
  assert.equal(initial.embeds[0].description, "Definition one");
  assert.equal(initial.embeds[0].footer.text, "Urban Dictionary · 1/2");
  assert.equal(initial.components[0].components[0].data.disabled, true);
  assert.equal(canInteract({ user: { id: "other" } }), false);
  assert.equal(canInteract({ user: { id: "reader" } }), true);

  const click = (customId) =>
    new Promise((resolve) => {
      collector.emit("collect", {
        customId,
        deferUpdate: async () => {},
        editReply: async (payload) => resolve(payload),
      });
    });
  const second = await click("page-next");
  assert.equal(second.embeds[0].description, "Definition two");
  assert.equal(second.embeds[0].fields[0].value, ">>> Take a break.");
  assert.match(second.embeds[0].footer.text, /↑ 7/);
  assert.equal(second.components[0].components[1].data.disabled, true);
  assert.equal((await click("page-prev")).embeds[0].description, "Definition one");
  assert.equal(fetch.mock.callCount(), 1);
});

test("translation preserves input case and validates the UTF-8 provider limit", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.searchParams.get("langpair"), "en|es");
    assert.equal(url.searchParams.get("q"), "Where is María?");
    return Response.json({
      responseStatus: 200,
      responseData: { translatedText: "¿Dónde está María?" },
    });
  });
  const message = {
    author: { id: "reader" },
    channel: { type: ChannelType.DM },
    reply: async (payload) => payload,
  };
  assert.ok(preservesCase("trans"));
  const translated = await handleCommand({}, message, "trans", [
    "en",
    "es",
    "Where",
    "is",
    "María?",
  ]);
  assert.match(translated.content, /¿Dónde está María\?/u);
  const long = await handleCommand({}, message, "trans", ["en", "es", "🌊".repeat(126)]);
  assert.match(long.content, /500 bytes/);
  assert.equal(fetch.mock.callCount(), 1);
});
