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
      warning_stage INTEGER NOT NULL DEFAULT 0
    ) STRICT
  `);
  const rewardTable = `
    CREATE TABLE IF NOT EXISTS elo_round_rewards (
      round_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0),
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
  const find = db.prepare("SELECT * FROM elo_rounds WHERE channel_id = ?");
  const save = db.prepare(`
    INSERT INTO elo_rounds(channel_id, round_id, expires_at, answer, host_id, announced) VALUES (?, ?, ?, ?, ?, 0)
    ON CONFLICT(channel_id) DO UPDATE SET round_id=excluded.round_id,
      expires_at=excluded.expires_at, answer=excluded.answer, host_id=excluded.host_id, guesses='{}',
      published_pages=0, announced=0, warning_stage=0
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
  });
  const current = (channel) => {
    const row = find.get(channel);
    return row && unpack(row);
  };

  return {
    current,
    save(channel, round, answer, expiresAt, hostId = null) {
      save.run(channel, round, expiresAt, JSON.stringify(answer), hostId);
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
        for (const { user, amount } of rewards) {
          const next = balance(user) + amount;
          if (!Number.isSafeInteger(next))
            throw new RangeError("Guess the Elo reward exceeds the supported balance.");
          setBalance(user, next);
          saveReward.run(round.round_id, user, amount);
        }
        return rewards;
      });
    },
    guess(channel, user, guess, now = Date.now()) {
      return transaction(() => {
        const round = current(channel);
        if (!round || round.announced || round.expires_at <= now) {
          return { error: "There’s no active round. Use `.gte` to start one." };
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
