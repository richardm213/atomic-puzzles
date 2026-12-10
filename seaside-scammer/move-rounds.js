export const theoryWarningMs = 10_000;

export function moveRoundActive(round) {
  return Boolean(round && !round.stopped && round.ply < round.game.moves.length);
}

export function createMoveRounds(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS move_rounds (
      channel_id TEXT PRIMARY KEY,
      state TEXT NOT NULL
    ) STRICT
  `);
  const find = db.prepare("SELECT state FROM move_rounds WHERE channel_id=?");
  const due = db.prepare(`
    SELECT channel_id FROM move_rounds
    WHERE json_extract(state, '$.kind') IN ('gtt', 'gttg')
      AND (json_extract(state, '$.expiresAt') <= ?1 OR (
        json_extract(state, '$.kind') = 'gttg'
        AND json_extract(state, '$.expiresAt') <= ?1 + ${theoryWarningMs}
        AND json_extract(state, '$.warningSent') IS NOT 1
      ))
      AND json_extract(state, '$.stopped') IS NOT 1
      AND (json_extract(state, '$.kind') = 'gttg' OR json_extract(state, '$.revealed') IS NOT 1)
  `);
  const save = db.prepare(`
    INSERT INTO move_rounds(channel_id, state) VALUES (?, ?)
    ON CONFLICT(channel_id) DO UPDATE SET state=excluded.state
  `);
  const markWarning = db.prepare(`
    UPDATE move_rounds SET state = json_set(state, '$.warningSent', 1)
    WHERE channel_id = ? AND json_extract(state, '$.roundId') = ?
  `);
  return {
    current(channel) {
      const row = find.get(channel);
      return row && JSON.parse(row.state);
    },
    save: (channel, round) => save.run(channel, JSON.stringify(round)),
    markTheoryWarning: (channel, roundId) => markWarning.run(channel, roundId),
    dueTheoryRounds: (now) => due.all(now).map(({ channel_id }) => channel_id),
  };
}
