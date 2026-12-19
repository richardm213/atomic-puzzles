import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { ChannelType } from "discord.js";
import sharp from "sharp";

import { handleCommand } from "./commands.js";
import { openGames } from "./games.js";
import {
  createFishingVerification,
  fishingVerificationInterval,
} from "./modules/fishing/fishing-verification.js";
import { handleFishingCaptcha } from "./modules/fishing/fishing-captcha.js";

test("fishing verification is per user, expires every 30 minutes, and cannot be replayed", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const first = createFishingVerification(db);
  assert.equal(first.ready("angler", 0), true);
  const overdue = fishingVerificationInterval;
  const second = createFishingVerification(db);
  assert.equal(second.ready("angler", overdue), false);

  const { id, code } = second.prompt("angler", overdue);
  assert.equal(second.submit("other-user", id, code, overdue).status, "expired");
  assert.equal(second.submit("angler", id, "BAD", overdue).remaining, 2);
  assert.equal(second.submit("angler", id, "BAD", overdue).remaining, 1);
  const { retryAt } = second.submit("angler", id, "BAD", overdue);
  assert.equal(second.submit("angler", id, code, overdue).status, "expired");
  assert.deepEqual(second.prompt("angler", retryAt - 1), { retryAt });

  const newChallenge = second.prompt("angler", retryAt);
  assert.notEqual(newChallenge.id, id);
  assert.equal(
    second.submit("angler", newChallenge.id, newChallenge.code, retryAt).status,
    "passed",
  );
  assert.equal(second.ready("angler", retryAt + fishingVerificationInterval - 1), true);
  assert.equal(second.ready("angler", retryAt + fishingVerificationInterval), false);
  assert.equal(
    second.submit("angler", newChallenge.id, newChallenge.code, retryAt).status,
    "expired",
  );
});

test("an overdue fishing cast serves a private-answer CAPTCHA before any catch can settle", async (t) => {
  const games = openGames(":memory:");
  t.after(games.close);
  const user = "angler";
  const startedAt = Date.now() - fishingVerificationInterval - 100;
  games.fishingVerification.ready(user, startedAt);
  assert.match((await games.fish("blocked", user, "river")).error, /fishing check/);
  const message = {
    id: "fish-bot-message",
    author: { id: user },
    channel: { type: ChannelType.DM },
    reply: async (payload) => payload,
  };
  const gate = await handleCommand({ games }, message, "fi", []);
  assert.equal((await sharp(gate.files[0].attachment).metadata()).format, "png");
  const { custom_id: customId } = gate.components[0].toJSON().components[0];
  const state = games.fishingVerification;
  const issued = state.prompt(user, Date.now() + 11_000);
  assert.ok(customId.endsWith(issued.id));
  assert.ok(!JSON.stringify({ ...gate, files: [] }).includes(issued.code));
  assert.ok(!gate.files[0].description.includes(issued.code));

  const privateResponse = await handleFishingCaptcha(state, {
    customId,
    user: { id: user },
    isButton: () => false,
    isModalSubmit: () => true,
    inGuild: () => false,
    fields: { getTextInputValue: () => issued.code.toLowerCase() },
    reply: async (payload) => payload,
  });
  assert.match(privateResponse.content, /Verified for 30 minutes/);
  assert.equal(state.ready(user), true);
  assert.equal(games.fishingProgress(user).totalXp, 0);
  assert.equal(games.balance(user), 0);
});
