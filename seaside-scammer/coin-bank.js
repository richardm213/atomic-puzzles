export function createCoinBank(
  db,
  transaction,
  walletBalance,
  setWalletBalance,
  { moveEligibility, spendEligible },
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coin_bank (
      user_id TEXT PRIMARY KEY,
      balance INTEGER NOT NULL CHECK (balance >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS coin_bank_receipts (
      event_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      delta INTEGER NOT NULL CHECK (delta <> 0),
      bank_balance INTEGER NOT NULL CHECK (bank_balance >= 0),
      wallet_balance INTEGER NOT NULL CHECK (wallet_balance >= 0)
    ) STRICT;
  `);

  const get = db.prepare("SELECT balance FROM coin_bank WHERE user_id = ?");
  const set = db.prepare(`
    INSERT INTO coin_bank VALUES (?, ?)
    ON CONFLICT (user_id) DO UPDATE SET balance = excluded.balance
  `);
  const findReceipt = db.prepare("SELECT * FROM coin_bank_receipts WHERE event_id = ?");
  const saveReceipt = db.prepare("INSERT INTO coin_bank_receipts VALUES (?, ?, ?, ?, ?)");
  const balance = (user) => get.get(user)?.balance ?? 0;

  function adjustBalance(user, delta) {
    const next = balance(user) + delta;
    if (!Number.isSafeInteger(next) || next < 0) throw new RangeError("Invalid bank balance.");
    set.run(user, next);
  }

  return {
    balance,
    adjustBalance,
    debit(user, amount) {
      const funds = balance(user);
      spendEligible(user, amount, funds);
      adjustBalance(user, -amount);
    },
    move(id, user, direction, amount) {
      if (
        !["deposit", "withdraw"].includes(direction) ||
        !Number.isSafeInteger(amount) ||
        amount < 1
      ) {
        return { error: "Enter a positive whole number of coins." };
      }
      const delta = direction === "deposit" ? amount : -amount;
      return transaction(() => {
        const receipt = findReceipt.get(id);
        if (receipt) {
          return receipt.user_id === user && receipt.delta === delta
            ? { bank: receipt.bank_balance, wallet: receipt.wallet_balance }
            : { error: "That bank move was already recorded." };
        }
        const bankBalance = balance(user);
        const nextBank = bankBalance + delta;
        const nextWallet = walletBalance(user) - delta;
        if (nextBank < 0) return { error: "You don’t have enough banked coins." };
        if (nextWallet < 0) return { error: "You don’t have enough spendable coins." };
        if (!Number.isSafeInteger(nextBank) || !Number.isSafeInteger(nextWallet)) {
          return { error: "That balance would be too large." };
        }
        moveEligibility(user, delta, bankBalance);
        set.run(user, nextBank);
        setWalletBalance(user, nextWallet);
        saveReceipt.run(id, user, delta, nextBank, nextWallet);
        return { bank: nextBank, wallet: nextWallet };
      });
    },
  };
}
