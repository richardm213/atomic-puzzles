import assert from "node:assert/strict";
import test from "node:test";

import { openAccountLinks, suggestAccounts } from "./modules/economy/accounts.js";
import { showAliases } from "./modules/economy/alias-command.js";

test("linking is one-to-one and requires unlinking before replacement", (t) => {
  const links = openAccountLinks(":memory:");
  t.after(links.close);
  assert.equal(links.link("discord-a", "atomic_a", "owner"), true);
  assert.equal(links.link("discord-a", "atomic_b", "owner"), false);
  assert.equal(links.link("discord-b", "atomic_a", "owner"), false);
  assert.equal(links.get("discord-a"), "atomic_a");
  assert.equal(links.unlink("discord-a"), true);
  assert.equal(links.link("discord-b", "atomic_a", "owner"), true);
});

test("an exact normalized alias outranks a similar account and collapses duplicate aliases", () => {
  const results = suggestAccounts(
    ["seaside_cliff", "seaside"],
    [
      { username: "seaside_tiramisu", alias: "seasidecliff" },
      { username: "seaside_tiramisu", alias: "seaside_tiramisu" },
      { username: "konalight", alias: "seaside_tiramisu2" },
    ],
    [],
  );
  assert.deepEqual(
    results.map(({ username, score }) => [username, score]),
    [
      ["seaside_tiramisu", 2],
      ["konalight", 1],
    ],
  );
});

test("alias lookup shows a linked Discord nickname and every distinct archived alt", async () => {
  const max = {
    id: "123456789012345678",
    nickname: "max",
    user: { username: "maxwell", globalName: null },
  };
  const links = { get: (id) => (id === max.id ? "maxwellssilvrhammer" : undefined) };
  const members = { search: async () => new Map([[max.id, max]]) };
  const message = { guild: { members } };
  const rows = [
    { username: "maxwellssilvrhammer", alias: "MaxwellsSilvrHammer" },
    { username: "maxwellssilvrhammer", alias: "f4f5gg" },
    { username: "maxwellssilvrhammer", alias: "notsonatso" },
    { username: "maxwellssilvrhammer", alias: "scenry1" },
  ];
  const load = async (name) => (name === "maxwellssilvrhammer" ? rows : []);
  const reply = async (_message, content) => content;
  const alias = await showAliases(links, message, ["max"], reply, load);
  assert(alias.includes("**maxwellssilvrhammer**"));
  assert.match(alias, /Nickname.*`max`/);
  assert.match(alias, /Alts.*`f4f5gg`.*`notsonatso`.*`scenry1`/);
  assert.doesNotMatch(alias, /MaxwellsSilvrHammer/);
  assert.match(await showAliases(links, message, ["ma"], reply, load), /No linked player/);
});
