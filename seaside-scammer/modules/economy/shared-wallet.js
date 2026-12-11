import { randomUUID } from "node:crypto";

import { addCoins, isCoinAmount, maxSharedCoins } from "../../coin-limits.js";
import { withGameRandomness } from "../../game-random.js";

const loadBalances = Symbol("load linked wallet balances");

export class SharedWalletPendingError extends Error {
  constructor(cause) {
    super("Could not confirm the shared wallet operation.", { cause });
  }
}

export function createSharedWallet(db, { links, reconcile, balances, apply }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS shared_wallet_outbox (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      request TEXT NOT NULL,
      changeset BLOB NOT NULL
    ) STRICT;
  `);
  const pending = db.prepare("SELECT request, changeset FROM shared_wallet_outbox");
  const save = db.prepare("INSERT INTO shared_wallet_outbox VALUES (1, ?, ?)");
  const clear = db.prepare("DELETE FROM shared_wallet_outbox WHERE singleton = 1 AND request = ?");
  let linked = new Map();
  let linkSnapshot;
  let snapshot;
  let entries;
  let cache = {};
  let tail = Promise.resolve();

  async function finishPending() {
    const row = pending.get();
    if (!row) return;
    let status;
    try {
      const request = JSON.parse(row.request);
      delete request.channel;
      status = await apply(request);
      if (status !== "applied" && status !== "changed") {
        throw new Error("Invalid shared wallet receipt.");
      }
    } catch (error) {
      throw new SharedWalletPendingError(error);
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      if (pending.get()?.request === row.request) {
        if (status === "applied" && row.changeset.length && !db.applyChangeset(row.changeset)) {
          throw new Error("Could not recover the local game transaction.");
        }
        clear.run(row.request);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return status;
  }

  function stage(operation, work, initialBalances, channel) {
    db.exec("BEGIN IMMEDIATE; SAVEPOINT wallet_work");
    const session = db.createSession();
    snapshot = initialBalances;
    entries = new Map();
    try {
      if (pending.get()) {
        throw new SharedWalletPendingError(new Error("Wallet settlement is already pending."));
      }
      const result = work();
      const changes = [...entries.values()];
      if (changes.length) {
        // Persist the SQLite changes and RPC request before calling the site. Recovery
        // can safely replay the same request even if the previous response was lost.
        const changeset = session.changeset();
        db.exec("ROLLBACK TO wallet_work; RELEASE wallet_work");
        save.run(JSON.stringify({ id: randomUUID(), operation, entries: changes, channel, precision: 2 }), changeset);
      }
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    } finally {
      session.close();
      snapshot = undefined;
      entries = undefined;
    }
  }

  async function syncLinks(legacyGames) {
    const current = links.list();
    const next = JSON.stringify(current);
    if (next === linkSnapshot) return;
    // Verify the shared wallet migration is available before touching legacy balances.
    await balances();
    await reconcile(current, legacyGames);
    linked = new Map(current.map(({ discordId, username }) => [discordId, username]));
    if (current.length) {
      stage("merge", () => {
        for (const { discordId, username } of current) {
          const delta = legacyGames.takeBalance(discordId);
          if (delta) entries.set(discordId, { discordId, username, expected: null, delta });
        }
      });
      await finishPending();
    }
    cache = current.length ? await balances() : {};
    linkSnapshot = next;
  }

  const enqueue = (work) => {
    const next = tail.then(work);
    tail = next.catch(() => {});
    return next;
  };

  return {
    get active() {
      return Boolean(entries);
    },
    isLinked: (user) => linked.has(user),
    balance(user, local) {
      if (!linked.has(user)) return local;
      if (!entries) return cache[user] ?? 0;
      if (!snapshot) throw loadBalances;
      const expected = snapshot[user];
      if (!isCoinAmount(expected)) throw new Error("Linked wallet is unavailable.");
      return addCoins(expected, entries.get(user)?.delta ?? 0);
    },
    write(user, next) {
      if (!linked.has(user)) return false;
      if (!entries) throw new Error("Linked balance changes require a shared wallet operation.");
      const current = this.balance(user, 0);
      const expected = snapshot[user];
      const delta = addCoins(next, -expected);
      if (
        !isCoinAmount(current) ||
        !isCoinAmount(next) ||
        !isCoinAmount(delta) ||
        next > maxSharedCoins ||
        next < -maxSharedCoins - 1 ||
        Math.abs(delta) > maxSharedCoins
      ) {
        throw new RangeError("Discord coin balance is too large.");
      }
      entries.set(user, { discordId: user, username: linked.get(user), expected, delta });
      return true;
    },
    read: (user, localBalance, legacyGames) =>
      enqueue(async () => {
        await finishPending();
        await syncLinks(legacyGames);
        if (!linked.has(user)) return localBalance(user);
        cache = await balances();
        const amount = cache[user];
        if (!isCoinAmount(amount)) throw new Error("Linked wallet is unavailable.");
        return amount;
      }),
    initialize: (legacyGames) =>
      enqueue(async () => {
        await finishPending();
        await syncLinks(legacyGames);
      }),
    recoverPending: () => enqueue(finishPending),
    changeLink: (work, legacyGames) =>
      enqueue(async () => {
        await finishPending();
        await syncLinks(legacyGames);
        const changed = work();
        if (changed) await syncLinks(legacyGames);
        return changed;
      }),
    pendingInChannel: (channel) => {
      const request = pending.get()?.request;
      return request && JSON.parse(request).channel === channel;
    },
    run: (operation, work, legacyGames, channel) =>
      enqueue(async () => {
        await finishPending();
        await syncLinks(legacyGames);
        let initialBalances;
        const draws = new Map();
        const replay = () => withGameRandomness(draws, work);
        for (let attempt = 0; attempt < 3; attempt++) {
          let result;
          try {
            result = stage(operation, replay, initialBalances, channel);
          } catch (error) {
            if (error !== loadBalances) throw error;
            initialBalances = cache = await balances();
            result = stage(operation, replay, initialBalances, channel);
          }
          const request = pending.get()?.request;
          if ((await finishPending()) !== "changed") {
            if (request) {
              for (const { discordId, expected, delta } of JSON.parse(request).entries) {
                cache[discordId] = addCoins(expected ?? 0, delta);
              }
            }
            return result;
          }
          initialBalances = cache = await balances();
        }
        throw new RangeError("Your shared balance is changing. Try the command again.");
      }),
    idle: () => tail,
  };
}
