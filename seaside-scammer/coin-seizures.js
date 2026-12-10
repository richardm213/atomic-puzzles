export function createCoinSeizures(db, transaction, balance, spendWallet, bank) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coin_seizures (
      id TEXT PRIMARY KEY,
      operator_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      requested TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0),
      note TEXT NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
  `);
  const find = db.prepare("SELECT * FROM coin_seizures WHERE id = ?");
  const save = db.prepare("INSERT INTO coin_seizures VALUES (?, ?, ?, ?, ?, ?, ?)");

  return (id, operator, user, requested, note) => {
    if (requested !== "all" && (!Number.isSafeInteger(requested) || requested < 1)) {
      return { error: "Enter a positive whole number of coins or use all." };
    }
    return transaction(() => {
      const prior = find.get(id);
      if (prior) {
        return prior.operator_id === operator &&
          prior.user_id === user &&
          prior.requested === String(requested) &&
          prior.note === note
          ? { amount: prior.amount }
          : { error: "That seizure request was already used." };
      }
      const wallet = balance(user);
      const available = wallet + bank.balance(user);
      const amount = requested === "all" ? available : requested;
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > available) {
        return { error: "That member does not have enough available Discord coins." };
      }
      const walletDebit = Math.min(wallet, amount);
      const bankDebit = amount - walletDebit;
      if (walletDebit) spendWallet(user, walletDebit);
      if (bankDebit) bank.debit(user, bankDebit);
      save.run(id, operator, user, String(requested), amount, note, Date.now());
      return { amount };
    });
  };
}
