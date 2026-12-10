const messageTime = (id) => {
  const snowflake = id.match(/\d{17,20}/)?.[0];
  return snowflake ? Number(BigInt(snowflake) >> 22n) + 1_420_070_400_000 : 0;
};

// Older receipts record stakes but lack provenance. Charge those stakes against the
// deposits that could already have arrived, so wins never become refundable by inference.
export function seedRefundableBalances(db, save, depositTimes) {
  const events = [];
  const add = (id, user, delta, at = messageTime(id)) => events.push({ user, delta, at });
  for (const { id, user_id, amount } of db.prepare("SELECT * FROM discord_coin_deposits").all()) {
    add(id, user_id, amount, Date.parse(depositTimes[id] ?? "") || 0);
  }

  const groupSettlement = new Map(
    db
      .prepare("SELECT id,closed_at FROM group_game_tables WHERE closed_at IS NOT NULL")
      .all()
      .map(({ id, closed_at }) => [id, closed_at]),
  );
  for (const { event_id, user_id, result } of db
    .prepare("SELECT * FROM game_receipts ORDER BY rowid")
    .iterate()) {
    const { kind, stake, change, expired } = JSON.parse(result);
    if (!(stake > 0) || !Number.isSafeInteger(change)) continue;
    const groupId = event_id.startsWith("group:") ? event_id.split(":")[1] : event_id;
    if (expired && !event_id.startsWith("expiry:")) continue;
    const settledAt =
      groupSettlement.get(groupId) ??
      (expired
        ? messageTime(event_id) + (kind === "poker" ? 300_000 : 30_000)
        : messageTime(event_id));
    add(event_id, user_id, -stake, settledAt);
  }
  for (const { hand_id, user_id, state } of db.prepare("SELECT * FROM active_hands").iterate()) {
    const { stake, splitHands } = JSON.parse(state);
    add(hand_id, user_id, -(splitHands?.reduce((total, hand) => total + hand.stake, 0) ?? stake));
  }
  for (const { id, state } of db
    .prepare("SELECT id,state FROM group_game_tables WHERE closed_at IS NULL")
    .iterate()) {
    for (const seat of JSON.parse(state).seats) {
      const handStake = seat.hands.reduce((total, hand) => total + hand.stake, 0);
      add(id, seat.user, -Math.max(seat.stake, handStake));
    }
  }
  for (const { message_id, sender_id, amount } of db
    .prepare("SELECT * FROM coin_gifts")
    .iterate()) {
    add(message_id, sender_id, -amount);
  }
  for (const { id, creator_id, prize } of db
    .prepare("SELECT * FROM coin_raffles WHERE closed_at IS NULL OR winner_id IS NOT NULL")
    .iterate())
    add(id, creator_id, -prize);
  for (const { id, user_id, amount } of db
    .prepare("SELECT * FROM discord_coin_returns WHERE status <> 'rejected'")
    .iterate())
    add(id, user_id, -amount);

  const refundable = new Map();
  const order = ({ at, delta }) => at || (delta > 0 ? 0 : Infinity);
  for (const { user, delta } of events.sort((a, b) => order(a) - order(b) || b.delta - a.delta)) {
    refundable.set(user, Math.max(0, (refundable.get(user) ?? 0) + delta));
  }
  for (const { user_id, points, bank } of db
    .prepare(
      "SELECT w.user_id, w.points, coalesce(b.balance,0) AS bank FROM wallets w LEFT JOIN coin_bank b USING(user_id)",
    )
    .iterate()) {
    const eligible = refundable.get(user_id) ?? 0;
    const stored = Math.min(bank, eligible);
    if (eligible) save.run(user_id, Math.min(points, eligible - stored), stored);
  }
}
