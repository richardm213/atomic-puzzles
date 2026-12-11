// Preserve the stored representation of old rows so pending wallet changesets can still replay.
const coinColumns = {
  wallets: ["points"],
  discord_coin_deposits: ["amount"],
  coin_gifts: ["amount"],
  coin_bank: ["balance"],
  coin_bank_receipts: ["delta", "bank_balance", "wallet_balance"],
  coin_raffles: ["prize"],
  coin_raffle_entries: ["stake"],
  elo_round_rewards: ["amount"],
};

export function upgradeCoinColumns(db) {
  const schema = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?");
  const indexes = db.prepare(
    "SELECT sql FROM sqlite_schema WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL",
  );
  const upgrades = Object.entries(coinColumns).flatMap(([table, columns]) => {
    const original = schema.get(table)?.sql;
    if (!original) return [];
    const updated = original.replace(
      new RegExp(`\\b(${columns.join("|")}) INTEGER\\b`, "g"),
      "$1 ANY",
    );
    return original === updated ? [] : [{ table, updated, extras: indexes.all(table) }];
  });
  if (!upgrades.length) return;

  db.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE");
  try {
    for (const { table, updated, extras } of upgrades) {
      db.exec(`CREATE TEMP TABLE coin_upgrade AS SELECT * FROM ${table};
        DROP TABLE ${table};
        ${updated};
        INSERT INTO ${table} SELECT * FROM coin_upgrade ORDER BY rowid;
        DROP TABLE coin_upgrade;`);
      for (const { sql } of extras) db.exec(sql);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}
