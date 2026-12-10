import { seedRefundableBalances } from "./legacy-coin-returns.js";

const maxAmount = 2_147_483_647;

export function createCoinReturns(
  db,
  transaction,
  balance,
  setBalance,
  { bank: coinBank, depositTimes = {} },
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS discord_coin_returns (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0),
      reservation TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'returned', 'rejected'))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS discord_coin_returns_user
      ON discord_coin_returns(user_id);
    CREATE INDEX IF NOT EXISTS discord_coin_returns_pending
      ON discord_coin_returns(id) WHERE status = 'pending';
  `);

  transaction(() => {
    if (
      !db
        .prepare("PRAGMA table_info(discord_coin_returns)")
        .all()
        .some(({ name }) => name === "reservation")
    ) {
      db.exec("ALTER TABLE discord_coin_returns ADD COLUMN reservation TEXT");
    }
    const created = !db
      .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'refundable_coin_balances'")
      .get();
    if (!created) return;
    db.exec(`
      CREATE TABLE refundable_coin_balances (
        user_id TEXT PRIMARY KEY,
        wallet INTEGER NOT NULL CHECK (wallet >= 0),
        bank INTEGER NOT NULL CHECK (bank >= 0)
      ) STRICT;
    `);
    seedRefundableBalances(
      db,
      db.prepare("INSERT INTO refundable_coin_balances VALUES (?, ?, ?)"),
      depositTimes,
    );
  });

  const receiptColumns = `id, user_id AS discordId, username, amount, status, reservation,
    json_extract(reservation, '$.operatorId') AS operatorId`;
  const find = db.prepare(`SELECT ${receiptColumns} FROM discord_coin_returns WHERE id = ?`);
  const pending = db.prepare(`SELECT ${receiptColumns} FROM discord_coin_returns
    WHERE status = 'pending' ORDER BY id LIMIT 50`);
  const insert = db.prepare(
    "INSERT INTO discord_coin_returns (id, user_id, username, amount, reservation) VALUES (?, ?, ?, ?, ?)",
  );
  const settle = db.prepare("UPDATE discord_coin_returns SET status = ? WHERE id = ?");

  const read = db.prepare("SELECT wallet, bank FROM refundable_coin_balances WHERE user_id = ?");
  const save = db.prepare(`
    INSERT INTO refundable_coin_balances VALUES (?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET wallet=excluded.wallet, bank=excluded.bank
  `);
  const clearEligibility = db.prepare("DELETE FROM refundable_coin_balances WHERE user_id = ?");
  const refundable = (user) => read.get(user) ?? { wallet: 0, bank: 0 };
  const debitEligible = (spendable, eligible, amount) =>
    Math.max(0, amount - (spendable - eligible));

  return {
    clearEligibility: (user) => clearEligibility.run(user),
    credit(user, amount) {
      if (!amount) return;
      const { wallet, bank } = refundable(user);
      save.run(user, wallet + amount, bank);
    },
    spend(user, amount) {
      const { wallet, bank } = refundable(user);
      const used = debitEligible(balance(user), wallet, amount);
      if (used) save.run(user, wallet - used, bank);
      return used;
    },
    spendBank(user, amount, bankBalance) {
      const { wallet, bank } = refundable(user);
      const used = debitEligible(bankBalance, bank, amount);
      if (used) save.run(user, wallet, bank - used);
    },
    moveBank(user, delta, bankBalance) {
      const { wallet, bank } = refundable(user);
      const moved =
        delta > 0
          ? debitEligible(balance(user), wallet, delta)
          : -debitEligible(bankBalance, bank, -delta);
      if (moved) save.run(user, wallet - moved, bank + moved);
    },
    reserve(id, discordId, username, amount, operatorId = null) {
      if (!Number.isInteger(amount) || amount < 1 || amount > maxAmount) {
        return { error: "Enter a positive whole number of coins up to 2,147,483,647." };
      }
      return transaction(() => {
        const existing = find.get(id);
        if (existing) {
          return existing.discordId === discordId &&
            existing.username === username &&
            existing.amount === amount &&
            existing.operatorId === operatorId
            ? existing
            : { error: "That return request was already used." };
        }
        const walletFunds = balance(discordId);
        const { wallet, bank } = refundable(discordId);
        const bankFunds = operatorId ? coinBank.balance(discordId) : 0;
        if (amount > (operatorId ? walletFunds + bankFunds : wallet)) {
          return {
            error: operatorId
              ? "That member does not have enough available Discord coins."
              : `You can return up to ${wallet.toLocaleString("en-US")} coins from your spendable balance.`,
          };
        }
        const walletDebit = Math.min(walletFunds, amount);
        const bankDebit = amount - walletDebit;
        const walletEligible = operatorId
          ? debitEligible(walletFunds, wallet, walletDebit)
          : amount;
        const bankEligible = bankDebit ? debitEligible(bankFunds, bank, bankDebit) : 0;
        const reservation = operatorId
          ? JSON.stringify({ operatorId, bankDebit, walletEligible, bankEligible })
          : null;
        insert.run(id, discordId, username, amount, reservation);
        save.run(discordId, wallet - walletEligible, bank - bankEligible);
        setBalance(discordId, walletFunds - walletDebit);
        if (bankDebit) coinBank.adjustBalance(discordId, -bankDebit);
        return find.get(id);
      });
    },
    pending: () => pending.all(),
    finish(id, status) {
      if (status !== "returned" && status !== "rejected") throw new Error("Invalid return status.");
      return transaction(() => {
        const receipt = find.get(id);
        if (!receipt || receipt.status !== "pending") return receipt;
        if (status === "rejected") {
          const { bankDebit, walletEligible, bankEligible } = receipt.reservation
            ? JSON.parse(receipt.reservation)
            : { bankDebit: 0, walletEligible: receipt.amount, bankEligible: 0 };
          const restored = balance(receipt.discordId) + receipt.amount - bankDebit;
          if (!Number.isSafeInteger(restored))
            throw new RangeError("Discord coin balance is too large.");
          const { wallet, bank } = refundable(receipt.discordId);
          save.run(receipt.discordId, wallet + walletEligible, bank + bankEligible);
          setBalance(receipt.discordId, restored);
          if (bankDebit) coinBank.adjustBalance(receipt.discordId, bankDebit);
        }
        settle.run(status, id);
        return find.get(id);
      });
    },
  };
}
