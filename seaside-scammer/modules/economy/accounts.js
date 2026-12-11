import { DatabaseSync } from "node:sqlite";

export const isAtomicUsername = (text) => /^[a-z0-9_-]{1,50}$/.test(text);

export function openAccountLinks(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS account_links (
      discord_id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      linked_by TEXT NOT NULL,
      linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
  `);

  const list = db.prepare(
    "SELECT username, discord_id AS discordId FROM account_links ORDER BY username",
  );
  const find = db.prepare("SELECT username FROM account_links WHERE discord_id = ?");
  const findDiscord = db.prepare("SELECT discord_id FROM account_links WHERE username = ?");
  const insert = db.prepare(`
    INSERT INTO account_links (discord_id, username, linked_by) VALUES (?, ?, ?)
    ON CONFLICT DO NOTHING
  `);
  const remove = db.prepare("DELETE FROM account_links WHERE discord_id = ?");

  return {
    list: () => list.all(),
    get: (discordId) => find.get(discordId)?.username,
    discordIdFor: (username) => findDiscord.get(username)?.discord_id,
    link(discordId, username, ownerId) {
      if (!isAtomicUsername(username)) throw new RangeError("Invalid Atomic Puzzles username.");
      return insert.run(discordId, username, ownerId).changes === 1;
    },
    unlink: (discordId) => remove.run(discordId).changes === 1,
    close: () => db.close(),
  };
}

export function discordMemberNames(member) {
  return [member?.nickname, member?.user.globalName, member?.user.username].filter(Boolean);
}

export async function linkedGuildMember(guild, links, username) {
  const id = links?.discordIdFor?.(username);
  return id && guild?.members.fetch(id).catch(() => null);
}

const compact = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const withoutDiscordSuffix = (value) => value.replace(/_\d{4,}$/, "");

export function accountSearchTerms(names) {
  const terms = [];
  for (const name of names) {
    const normalized = name.toLowerCase().trim();
    if (isAtomicUsername(normalized)) terms.push(normalized);
    const base = withoutDiscordSuffix(normalized);
    if (base !== normalized && isAtomicUsername(base)) terms.push(base);
    terms.push(compact(normalized), ...normalized.split(/[^a-z0-9]+/));
  }
  return [...new Set(terms)].filter((term) => term.length >= 3).slice(0, 8);
}

export function suggestAccounts(names, aliases, wallets) {
  const evidence = [...aliases, ...wallets.map(({ username }) => ({ username, alias: username }))];
  const normalized = names.map((name) => name.trim().toLowerCase()).filter(Boolean);
  const needles = normalized.flatMap((name) => [
    compact(name),
    compact(withoutDiscordSuffix(name)),
  ]);
  const tokens = accountSearchTerms(names)
    .map(compact)
    .filter((name) => name.length >= 4);
  const suggestions = new Map();

  for (const row of evidence) {
    const username = row.username?.toLowerCase() ?? "";
    const alias = row.alias?.toLowerCase() ?? "";
    if (row.bot || !isAtomicUsername(username) || !alias) continue;

    const key = compact(alias);
    if (key.length < 3) continue;
    const prefixLength = Math.max(
      0,
      ...tokens
        .filter((token) => key.startsWith(token) || token.startsWith(key))
        .map((token) => Math.min(token.length, key.length)),
    );
    const score = normalized.includes(alias) ? 3 : needles.includes(key) ? 2 : prefixLength ? 1 : 0;
    const previous = suggestions.get(username);
    if (
      score &&
      (!previous ||
        score > previous.score ||
        (score === previous.score && prefixLength > previous.prefixLength))
    ) {
      suggestions.set(username, { username, alias, score, prefixLength });
    }
  }

  return [...suggestions.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.prefixLength - a.prefixLength ||
        a.username.localeCompare(b.username),
    )
    .slice(0, 5);
}
