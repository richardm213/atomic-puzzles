import { addCoins, isCoinAmount, isPositiveCoinAmount, maxWagerCoins, payoutCoins, wagerLimitMessage } from "../../coin-limits.js";

const wagerLobbyMs = 60_000;
const wagerPreparationMs = 120_000;
const wagerPlayerLimit = 8;

export function createEloRounds(db, transaction, { balance, setBalance }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS elo_rounds (
      channel_id TEXT PRIMARY KEY,
      round_id TEXT NOT NULL,
      host_id TEXT,
      expires_at INTEGER NOT NULL,
      answer TEXT NOT NULL,
      guesses TEXT NOT NULL DEFAULT '{}',
      published_pages INTEGER NOT NULL DEFAULT 0,
      announced INTEGER NOT NULL DEFAULT 0,
      warning_stage INTEGER NOT NULL DEFAULT 0,
      wager TEXT
    ) STRICT
  `);
  const rewardTable = `
    CREATE TABLE IF NOT EXISTS elo_round_rewards (
      round_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      amount ANY NOT NULL CHECK (amount > 0),
      PRIMARY KEY (round_id, user_id)
    ) STRICT
  `;
  transaction(() => {
    const priorSchema = db.prepare("PRAGMA table_info(elo_round_rewards)").all();
    const singleWinner = priorSchema.some(({ name, pk }) => name === "user_id" && !pk);
    if (singleWinner) db.exec("ALTER TABLE elo_round_rewards RENAME TO single_elo_round_rewards");
    db.exec(rewardTable);
    if (singleWinner) {
      db.exec(`
        INSERT INTO elo_round_rewards SELECT round_id, user_id, amount FROM single_elo_round_rewards;
        DROP TABLE single_elo_round_rewards;
      `);
    }
  });
  const schema = db.prepare("PRAGMA table_info(elo_rounds)").all();
  if (!schema.some(({ name }) => name === "announced")) {
    db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE elo_rounds ADD COLUMN published_pages INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE elo_rounds ADD COLUMN announced INTEGER NOT NULL DEFAULT 1;
      COMMIT;
    `);
  }
  if (!schema.some(({ name }) => name === "warning_stage")) {
    db.exec("ALTER TABLE elo_rounds ADD COLUMN warning_stage INTEGER NOT NULL DEFAULT 0");
  }
  if (!schema.some(({ name }) => name === "host_id")) {
    db.exec("ALTER TABLE elo_rounds ADD COLUMN host_id TEXT");
  }
  if (!schema.some(({ name }) => name === "wager")) {
    db.exec("ALTER TABLE elo_rounds ADD COLUMN wager TEXT");
  }
  const find = db.prepare("SELECT * FROM elo_rounds WHERE channel_id = ?");
  const save = db.prepare(`
    INSERT INTO elo_rounds(channel_id, round_id, expires_at, answer, host_id, announced) VALUES (?, ?, ?, ?, ?, 0)
    ON CONFLICT(channel_id) DO UPDATE SET round_id=excluded.round_id,
      expires_at=excluded.expires_at, answer=excluded.answer, host_id=excluded.host_id, guesses='{}',
      published_pages=0, announced=0, warning_stage=0, wager=NULL
  `);
  const updateWager = db.prepare("UPDATE elo_rounds SET wager=?, expires_at=? WHERE channel_id=? AND round_id=?");
  const startWager = db.prepare(`
    UPDATE elo_rounds SET answer=?, wager=?, expires_at=?, warning_stage=0
    WHERE channel_id=? AND round_id=?
  `);
  const update = db.prepare("UPDATE elo_rounds SET guesses=? WHERE channel_id=?");
  const drop = db.prepare("DELETE FROM elo_rounds WHERE channel_id=? AND round_id=?");
  const finish = db.prepare(`
    UPDATE elo_rounds SET expires_at=?
    WHERE channel_id=? AND round_id=? AND announced=0 AND expires_at>?
  `);
  const due = db.prepare(
    "SELECT * FROM elo_rounds WHERE announced=0 AND expires_at<=? ORDER BY expires_at",
  );
  const mark = db.prepare(
    "UPDATE elo_rounds SET published_pages=?, announced=? WHERE channel_id=? AND round_id=?",
  );
  const upcoming = db.prepare(`
    SELECT channel_id, round_id, expires_at, warning_stage FROM elo_rounds
    WHERE announced=0 AND warning_stage<3 AND expires_at>? AND expires_at<=?
      AND (wager IS NULL OR json_extract(wager, '$.phase') = 'playing')
  `);
  const markWarning = db.prepare(`
    UPDATE elo_rounds SET warning_stage=max(warning_stage, ?) WHERE channel_id=? AND round_id=?
  `);
  const readReward = db.prepare(
    "SELECT user_id AS user, amount FROM elo_round_rewards WHERE round_id=?",
  );
  const saveReward = db.prepare("INSERT INTO elo_round_rewards VALUES (?, ?, ?)");
  const unpack = (row) => ({
    ...row,
    answer: JSON.parse(row.answer),
    guesses: JSON.parse(row.guesses),
    ...(row.wager && { wager: JSON.parse(row.wager) }),
  });
  const current = (channel) => {
    const row = find.get(channel);
    return row && unpack(row);
  };
  const writeWager = (round, wager, expiresAt = round.expires_at) =>
    updateWager.run(JSON.stringify(wager), expiresAt, round.channel_id, round.round_id);
  const eligible = (round, roundId, now) =>
    round?.round_id === roundId && !round.announced && round.expires_at > now;

  function pay(round, rewards) {
    for (const { user, amount } of rewards) {
      const next = addCoins(balance(user), amount);
      if (!isCoinAmount(next))
        throw new RangeError("Guess the Elo reward exceeds the supported balance.");
      setBalance(user, next);
      saveReward.run(round.round_id, user, amount);
    }
    return rewards;
  }

  return {
    current,
    save(channel, round, answer, expiresAt, hostId = null) {
      save.run(channel, round, expiresAt, JSON.stringify(answer), hostId);
    },
    openWager(channel, roundId, host, { mode, stake, opponent, filters }, now = Date.now()) {
      return transaction(() => {
        const previous = current(channel);
        if (previous?.round_id === roundId) return { error: "This offer was already opened." };
        if (previous && !previous.announced) return { error: "A Guess the Elo round is already open here." };
        if (!isPositiveCoinAmount(stake)) return { error: "Choose a positive coin stake." };
        if (stake > maxWagerCoins) return { error: wagerLimitMessage };
        if (opponent === host) return { error: "Choose another player for a duel." };
        const funds = balance(host);
        if (funds < stake) return { error: "You don’t have enough spendable coins." };
        const expiresAt = now + wagerLobbyMs;
        setBalance(host, addCoins(funds, -stake));
        save.run(channel, roundId, expiresAt, JSON.stringify(previous?.answer ?? {}), host);
        writeWager({ channel_id: channel, round_id: roundId, expires_at: expiresAt }, {
          phase: "lobby", mode, stake, opponent, filters, players: [host],
        });
        return { expiresAt };
      });
    },
    joinWager(channel, roundId, user, now = Date.now()) {
      return transaction(() => {
        const round = current(channel);
        const wager = round?.wager;
        if (!eligible(round, roundId, now) || wager?.phase !== "lobby")
          return { error: "There’s no open Guess the Elo wager here." };
        if (wager.mode === "duel" && user === round.host_id)
          return { error: "Another player must accept your duel." };
        if (wager.opponent && wager.opponent !== user)
          return { error: "This duel is reserved for the invited player." };
        if (wager.players.includes(user)) return { joined: true };
        if (wager.players.length >= (wager.mode === "duel" ? 2 : wagerPlayerLimit))
          return { error: "This round is full." };
        if (wager.stake > maxWagerCoins) return { error: wagerLimitMessage };
        const funds = balance(user);
        if (funds < wager.stake) return { error: "You don’t have enough spendable coins." };
        setBalance(user, addCoins(funds, -wager.stake));
        writeWager(round, { ...wager, players: [...wager.players, user] });
        return { joined: true };
      });
    },
    beginWager(channel, roundId, user, now = Date.now()) {
      return transaction(() => {
        const round = current(channel);
        const wager = round?.wager;
        if (!eligible(round, roundId, now) || wager?.phase !== "lobby")
          return { error: "There’s no open Guess the Elo wager here." };
        if (wager.mode === "group" ? round.host_id !== user : !wager.players.includes(user))
          return { error: "You can’t start this wager." };
        if (wager.players.length < 2) return { error: "At least two players must join before starting." };
        writeWager(round, { ...wager, phase: "starting" }, now + wagerPreparationMs);
        return { starting: true };
      });
    },
    startWagerRound(channel, roundId, answer, expiresAt, now = Date.now()) {
      return transaction(() => {
        const round = current(channel);
        if (!eligible(round, roundId, now) || round.wager?.phase !== "starting") return false;
        startWager.run(
          JSON.stringify(answer), JSON.stringify({ ...round.wager, phase: "playing" }),
          expiresAt, channel, roundId,
        );
        return true;
      });
    },
    cancelWager(channel, roundId, user, now = Date.now()) {
      return transaction(() => {
        const round = current(channel);
        const wager = round?.wager;
        if (!eligible(round, roundId, now) || !wager || wager.phase !== "lobby")
          return { error: "There’s no open wager to cancel." };
        if (user !== round.host_id && user !== wager.opponent)
          return { error: "Only the host or invited player can cancel this wager." };
        writeWager(round, { ...wager, phase: "cancelled" }, now);
        return { cancelled: true };
      });
    },
    failWager(channel, roundId, now = Date.now()) {
      return transaction(() => {
        const round = current(channel);
        if (!eligible(round, roundId, now) || !round.wager ||
          !["starting", "playing"].includes(round.wager.phase)) return;
        writeWager(round, { ...round.wager, phase: "cancelled" }, now);
      });
    },
    settleWager(round, winner, now = Date.now()) {
      return transaction(() => {
        const live = current(round.channel_id);
        if (live?.round_id !== round.round_id || !live.wager || live.expires_at > now)
          return null;
        const { wager } = live;
        if (wager.settled) return { rewards: readReward.all(round.round_id), refunded: wager.refunded };
        const takesPot = wager.phase === "playing" && Object.hasOwn(live.guesses, winner ?? "");
        const rewards = takesPot
          ? [{ user: winner, amount: payoutCoins(wager.stake, wager.players.length) }]
          : wager.players.map((user) => ({ user, amount: wager.stake }));
        pay(live, rewards);
        writeWager(live, { ...wager, settled: true, refunded: !takesPot });
        return { rewards, refunded: !takesPot };
      });
    },
    finish(channel, round, now = Date.now()) {
      return finish.run(now, channel, round, now).changes === 1;
    },
    cancel: (channel, round) => drop.run(channel, round),
    due: (now = Date.now()) => due.all(now).map(unpack),
    upcoming: (now = Date.now()) => upcoming.all(now, now + 60_000),
    markWarning: (round, stage) => markWarning.run(stage, round.channel_id, round.round_id),
    markPublished: (round, pagesSent, complete) =>
      mark.run(pagesSent, Number(complete), round.channel_id, round.round_id),
    award(round, rewards) {
      return transaction(() => {
        const prior = readReward.all(round.round_id);
        if (prior.length || !rewards.length) return prior;
        const live = current(round.channel_id);
        if (
          live?.round_id !== round.round_id ||
          live.announced ||
          live.published_pages ||
          live.expires_at > Date.now()
        )
          return [];
        if (live.wager) return [];
        return pay(round, rewards);
      });
    },
    guess(channel, user, guess, now = Date.now(), roundId) {
      return transaction(() => {
        const round = current(channel);
        if (!round || (roundId && round.round_id !== roundId) || round.announced || round.expires_at <= now) {
          return { error: "There’s no active round. Use `.gte` to start one." };
        }
        if (round.wager?.phase === "lobby" || round.wager?.phase === "starting") {
          return { error: "The wager is still waiting for the replay." };
        }
        if (round.wager && (round.wager.phase !== "playing" || !round.wager.players.includes(user))) {
          return { error: "Only players who joined the wager can guess in this round." };
        }
        const previous = round.guesses[user];
        if (previous && previous.event !== guess.event) {
          return { error: "You already guessed in this round." };
        }
        if (!previous) update.run(JSON.stringify({ ...round.guesses, [user]: guess }), channel);
        return { accepted: true };
      });
    },
  };
}
