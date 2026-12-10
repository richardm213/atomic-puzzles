import { randomInt } from "node:crypto";

export const maxRaffleDuration = 7 * 24 * 60 * 60_000;

export function createRaffles(
  db,
  transaction,
  balance,
  updateBalance,
  { spendWallet, restoreEligible },
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coin_raffles (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      creator_id TEXT NOT NULL,
      prize INTEGER NOT NULL CHECK (prize > 0),
      closes_at INTEGER NOT NULL,
      closed_at INTEGER,
      winner_id TEXT,
      announced_at INTEGER,
      eligible_prize INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS coin_raffles_active_channel
      ON coin_raffles(channel_id) WHERE closed_at IS NULL;
    CREATE INDEX IF NOT EXISTS coin_raffles_due
      ON coin_raffles(closes_at) WHERE closed_at IS NULL;
    CREATE INDEX IF NOT EXISTS coin_raffles_unannounced
      ON coin_raffles(closed_at) WHERE closed_at IS NOT NULL AND announced_at IS NULL;
    CREATE TABLE IF NOT EXISTS coin_raffle_entries (
      raffle_id TEXT NOT NULL REFERENCES coin_raffles(id),
      user_id TEXT NOT NULL,
      PRIMARY KEY (raffle_id, user_id)
    ) STRICT;
  `);

  if (
    !db
      .prepare("PRAGMA table_info(coin_raffles)")
      .all()
      .some(({ name }) => name === "eligible_prize")
  ) {
    db.exec("ALTER TABLE coin_raffles ADD COLUMN eligible_prize INTEGER NOT NULL DEFAULT 0");
  }

  const find = db.prepare("SELECT * FROM coin_raffles WHERE id = ?");
  const active = db.prepare(
    "SELECT * FROM coin_raffles WHERE channel_id = ? AND closed_at IS NULL",
  );
  const insert = db.prepare(
    "INSERT INTO coin_raffles (id, channel_id, creator_id, prize, closes_at, eligible_prize) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const join = db.prepare("INSERT INTO coin_raffle_entries VALUES (?, ?) ON CONFLICT DO NOTHING");
  const count = db.prepare("SELECT count(*) AS total FROM coin_raffle_entries WHERE raffle_id = ?");
  const entrants = db.prepare(
    "SELECT user_id FROM coin_raffle_entries WHERE raffle_id = ? ORDER BY user_id",
  );
  const due = db.prepare(
    "SELECT * FROM coin_raffles WHERE closed_at IS NULL AND closes_at <= ? ORDER BY closes_at",
  );
  const close = db.prepare("UPDATE coin_raffles SET closed_at = ?, winner_id = ? WHERE id = ?");
  const pending = db.prepare(
    "SELECT * FROM coin_raffles WHERE closed_at IS NOT NULL AND announced_at IS NULL ORDER BY closed_at LIMIT 20",
  );
  const announce = db.prepare(
    "UPDATE coin_raffles SET announced_at = ? WHERE id = ? AND announced_at IS NULL",
  );

  function settle(raffle, now) {
    const players = entrants.all(raffle.id);
    const winner = players.length ? players[randomInt(players.length)].user_id : null;
    const recipient = winner ?? raffle.creator_id;
    const nextBalance = balance(recipient) + raffle.prize;
    if (!Number.isSafeInteger(nextBalance))
      throw new RangeError("Raffle recipient balance is too large.");
    updateBalance(recipient, nextBalance);
    if (!winner) restoreEligible(recipient, raffle.eligible_prize);
    close.run(now, winner, raffle.id);
  }

  return {
    create(id, channel, creator, prize, duration, now = Date.now()) {
      if (
        !Number.isSafeInteger(prize) ||
        prize < 1 ||
        !Number.isSafeInteger(duration) ||
        duration < 1_000 ||
        duration > maxRaffleDuration
      ) {
        return { error: "Use whole coins and a duration from 1 second to 7 days." };
      }
      return transaction(() => {
        const prior = find.get(id);
        if (prior) {
          return prior.channel_id === channel &&
            prior.creator_id === creator &&
            prior.prize === prize
            ? prior
            : { error: "That raffle request was already used." };
        }
        if (active.get(channel)) return { error: "This channel already has a raffle." };
        const funds = balance(creator);
        if (funds < prize) return { error: "You don't have enough Discord coins for that prize." };
        const eligible = spendWallet(creator, prize);
        insert.run(id, channel, creator, prize, now + duration, eligible);
        return find.get(id);
      });
    },
    current(channel, now = Date.now()) {
      const raffle = active.get(channel);
      return raffle && raffle.closes_at > now
        ? { ...raffle, entries: count.get(raffle.id).total }
        : null;
    },
    join(channel, user, now = Date.now()) {
      return transaction(() => {
        const raffle = active.get(channel);
        if (!raffle || raffle.closes_at <= now)
          return { error: "There’s no open raffle in this channel." };
        if (raffle.creator_id === user) return { error: "You can’t enter your own raffle." };
        if (join.run(raffle.id, user).changes === 0) return { error: "You’re already entered." };
        return { entries: count.get(raffle.id).total };
      });
    },
    stop(channel, user, isSeaside, now = Date.now()) {
      return transaction(() => {
        const raffle = active.get(channel);
        if (!raffle) return { error: "There’s no open raffle in this channel." };
        if (raffle.creator_id !== user && !isSeaside)
          return { error: "Only the raffle host or Seaside can end this raffle." };
        settle(raffle, now);
        return { ended: true };
      });
    },
    settleDue(now = Date.now()) {
      if (!due.get(now)) return;
      transaction(() => {
        for (const raffle of due.all(now)) settle(raffle, now);
      });
    },
    unannounced: () => pending.all(),
    markAnnounced: (id) => announce.run(Date.now(), id),
  };
}
