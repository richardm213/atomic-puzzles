import { addCoins, coinCents, isCoinAmount, isPositiveCoinAmount, maxSharedCoins, maxWagerCoins, wagerLimitMessage } from "../../coin-limits.js";
import { randomInt } from "../../game-random.js";

export const maxRaffleDuration = 7 * 24 * 60 * 60_000;
const currencyRaffleDuration = 30_000;
const visibleRaffleEntries = 20;

export function createRaffles(db, transaction, balance, updateBalance, channelBusy) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coin_raffles (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      creator_id TEXT NOT NULL,
      prize ANY NOT NULL CHECK (prize > 0),
      closes_at INTEGER NOT NULL,
      closed_at INTEGER,
      winner_id TEXT,
      announced_at INTEGER,
      mode TEXT NOT NULL DEFAULT 'giveaway' CHECK (mode IN ('giveaway', 'fixed', 'mixed'))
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
      stake ANY NOT NULL DEFAULT 0 CHECK (stake >= 0),
      request_id TEXT,
      PRIMARY KEY (raffle_id, user_id)
    ) STRICT;
  `);

  const raffleColumns = db.prepare("PRAGMA table_info(coin_raffles)").all();
  const entryColumns = db.prepare("PRAGMA table_info(coin_raffle_entries)").all();
  if (!raffleColumns.some(({ name }) => name === "mode")) {
    db.exec(
      "ALTER TABLE coin_raffles ADD COLUMN mode TEXT NOT NULL DEFAULT 'giveaway' CHECK (mode IN ('giveaway', 'fixed', 'mixed'))",
    );
  }
  if (!entryColumns.some(({ name }) => name === "stake")) {
    db.exec(
      "ALTER TABLE coin_raffle_entries ADD COLUMN stake ANY NOT NULL DEFAULT 0 CHECK (stake >= 0)",
    );
  }
  if (!entryColumns.some(({ name }) => name === "request_id")) {
    db.exec("ALTER TABLE coin_raffle_entries ADD COLUMN request_id TEXT");
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS coin_raffle_entry_request ON coin_raffle_entries(request_id) WHERE request_id IS NOT NULL",
  );

  const find = db.prepare("SELECT * FROM coin_raffles WHERE id = ?");
  const active = db.prepare(
    "SELECT * FROM coin_raffles WHERE channel_id = ? AND closed_at IS NULL",
  );
  const insert = db.prepare(
    "INSERT INTO coin_raffles (id, channel_id, creator_id, prize, closes_at, mode) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const join = db.prepare(
    "INSERT INTO coin_raffle_entries (raffle_id, user_id, stake, request_id) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
  );
  const entry = db.prepare(
    "SELECT stake FROM coin_raffle_entries WHERE raffle_id = ? AND user_id = ?",
  );
  const request = db.prepare(
    "SELECT raffle_id, user_id, stake FROM coin_raffle_entries WHERE request_id = ?",
  );
  const growPot = db.prepare("UPDATE coin_raffles SET prize = ? WHERE id = ?");
  const count = db.prepare("SELECT count(*) AS total FROM coin_raffle_entries WHERE raffle_id = ?");
  const entrants = db.prepare(
    "SELECT user_id, stake FROM coin_raffle_entries WHERE raffle_id = ? ORDER BY user_id",
  );
  const roster = db.prepare(
    "SELECT user_id, stake FROM coin_raffle_entries WHERE raffle_id = ? ORDER BY rowid LIMIT ?",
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

  function describe(raffle) {
    return {
      ...raffle,
      entries: count.get(raffle.id).total,
      fixedStake: raffle.mode === "fixed" ? entry.get(raffle.id, raffle.creator_id).stake : null,
      ...(raffle.mode !== "giveaway"
        ? { roster: roster.all(raffle.id, visibleRaffleEntries) }
        : {}),
    };
  }

  function raffleWinner(raffle) {
    const players = entrants.all(raffle.id);
    if (raffle.mode === "mixed" && players.length > 1) {
      let ticket = randomInt(coinCents(raffle.prize));
      for (const { user_id, stake } of players) {
        if (ticket < coinCents(stake)) return user_id;
        ticket -= coinCents(stake);
      }
      throw new Error("Currency raffle stakes do not match the pot.");
    }
    const minPlayers = raffle.mode === "giveaway" ? 1 : 2;
    return players.length >= minPlayers ? players[randomInt(players.length)].user_id : null;
  }

  function settle(raffle, now) {
    const winner = raffleWinner(raffle);
    const recipient = winner ?? raffle.creator_id;
    const nextBalance = addCoins(balance(recipient), raffle.prize);
    if (!isCoinAmount(nextBalance))
      throw new RangeError("Raffle recipient balance is too large.");
    updateBalance(recipient, nextBalance);
    close.run(now, winner, raffle.id);
  }

  return {
    create(id, channel, creator, prize, duration, now = Date.now()) {
      if (
        !isPositiveCoinAmount(prize) ||
        !Number.isSafeInteger(duration) ||
        duration < 1_000 ||
        duration > maxRaffleDuration
      ) {
        return { error: "Use an amount and a duration from 1 second to 7 days." };
      }
      return transaction(() => {
        const prior = find.get(id);
        if (prior) {
          return prior.channel_id === channel &&
            prior.creator_id === creator &&
            prior.mode === "giveaway" &&
            prior.prize === prize
            ? prior
            : { error: "That raffle request was already used." };
        }
        if (active.get(channel)) return { error: "This channel already has a raffle." };
        if (channelBusy(channel))
          return { error: "There’s already a game in progress in this channel." };
        const funds = balance(creator);
        if (funds < prize) return { error: "You don't have enough Discord coins for that prize." };
        updateBalance(creator, addCoins(funds, -prize));
        insert.run(id, channel, creator, prize, now + duration, "giveaway");
        return find.get(id);
      });
    },
    current(channel, now = Date.now()) {
      const raffle = active.get(channel);
      return raffle && raffle.closes_at > now ? describe(raffle) : null;
    },
    join(channel, user, now = Date.now(), raffleId) {
      return transaction(() => {
        const raffle = active.get(channel);
        if (!raffle || (raffleId && raffle.id !== raffleId) || raffle.closes_at <= now)
          return { error: "There’s no open raffle in this channel." };
        if (raffle.mode !== "giveaway")
          return {
            error: "Use `.join` for a fixed raffle or `.join <amount>` for a mixed raffle.",
          };
        if (raffle.creator_id === user) return { error: "You can’t enter your own raffle." };
        if (join.run(raffle.id, user, 0, null).changes === 0)
          return { error: "You’re already entered." };
        return { entries: count.get(raffle.id).total };
      });
    },
    wager(id, channel, user, stake, { mixed = false, joinOnly = false, raffleId } = {}, now = Date.now()) {
      if (!isPositiveCoinAmount(stake)) {
        return { error: "Enter a positive amount with up to two decimal places." };
      }
      return transaction(() => {
        const prior = request.get(id);
        if (prior) {
          const raffle = find.get(prior.raffle_id);
          return raffle.channel_id === channel && prior.user_id === user && prior.stake === stake
            ? describe(raffle)
            : { error: "That raffle entry was already used." };
        }

        if (stake > maxWagerCoins) return { error: wagerLimitMessage };
        const raffle = active.get(channel);
        if (raffleId && raffle?.id !== raffleId) return { error: "That raffle has already ended." };
        if (raffle) {
          if (raffle.closes_at <= now) return { error: "The previous raffle is settling." };
          if (raffle.mode === "giveaway")
            return { error: "A giveaway is running. Use `.join` to enter for free." };
          if (entry.get(raffle.id, user)) return { error: "You’re already entered." };
          if (raffle.mode === "fixed") {
            const fixedStake = entry.get(raffle.id, raffle.creator_id).stake;
            if (mixed || stake !== fixedStake)
              return { error: `This fixed raffle requires ${fixedStake} coins per entry.` };
          }
          if (raffle.prize > addCoins(maxSharedCoins, -stake))
            return { error: "That entry would make the pot too large." };
        } else {
          if (joinOnly) return { error: "There’s no open currency raffle in this channel." };
          if (channelBusy(channel))
            return { error: "There’s already a game in progress in this channel." };
        }

        const funds = balance(user);
        if (funds < stake) return { error: "You don't have enough Discord coins for that entry." };
        updateBalance(user, addCoins(funds, -stake));
        if (raffle) {
          growPot.run(addCoins(raffle.prize, stake), raffle.id);
        } else {
          insert.run(
            id,
            channel,
            user,
            stake,
            now + currencyRaffleDuration,
            mixed ? "mixed" : "fixed",
          );
        }
        const entryRaffleId = raffle?.id ?? id;
        if (join.run(entryRaffleId, user, stake, id).changes !== 1)
          throw new Error("Could not reserve the raffle entry.");
        return describe(find.get(entryRaffleId));
      });
    },
    stop(channel, user, now = Date.now()) {
      return transaction(() => {
        const raffle = active.get(channel);
        if (!raffle) return { error: "There’s no open raffle in this channel." };
        if (raffle.creator_id !== user)
          return { error: "Only the raffle host can end this raffle." };
        if (raffle.mode !== "giveaway" && raffle.closes_at > now)
          return { error: "Currency raffles draw automatically when entries close." };
        settle(raffle, now);
        return { ended: true };
      });
    },
    dueIds: (now) => due.all(now).map(({ id }) => id),
    settleDue(now = Date.now(), id) {
      transaction(() => {
        if (id) {
          const raffle = find.get(id);
          if (raffle && raffle.closed_at === null && raffle.closes_at <= now) settle(raffle, now);
        } else {
          for (const raffle of due.all(now)) settle(raffle, now);
        }
      });
    },
    unannounced: () => pending.all(),
    markAnnounced: (id) => announce.run(Date.now(), id),
  };
}
