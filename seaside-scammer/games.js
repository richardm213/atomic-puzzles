import { isCoinAmount, isPositiveCoinAmount, maxSharedCoins, maxWagerCoins, payoutCoins, wagerLimitMessage } from "./coin-limits.js";
import { DatabaseSync } from "node:sqlite";

import {
  ALL_IN_CONFIRMATION_THRESHOLD,
  baccaratWagerFits,
  blackjackEnd,
  blackjackPayout,
  blackjackTotal,
  blackjackMoves,
  blackjackStake,
  dealHand,
  isBaccaratBet,
  isSlotStyle,
  coinEmotes,
  coinStyles,
  pokerEnd,
  rouletteWheel,
  singleRound,
  splitBlackjackCards,
} from "./modules/gambling/casino-rules.js";
import { createCoinBank } from "./modules/economy/coin-bank.js";
import { createGroupGames } from "./modules/gambling/group-games.js";
import { createEloRounds } from "./modules/chess/elo-rounds.js";
import { createMoveRounds, moveRoundActive } from "./modules/chess/move-rounds.js";
import { createFishing, createFishingSession } from "./modules/fishing/fishing.js";
import { createFishingVerification } from "./modules/fishing/fishing-verification.js";
import { createFreeDecks } from "./modules/gambling/free-deck.js";
import { createRaffles } from "./modules/raffles/raffles.js";
import { createSharedWallet, SharedWalletPendingError } from "./modules/economy/shared-wallet.js";

const BLACKJACK_TURN_MS = 30_000;
const POKER_HAND_MS = 5 * 60_000;
const TIMELY_COINS = 2;
const TIMELY_COOLDOWN_MS = 2 * 60 * 60_000;

function holdChannel(reservations, channel) {
  if (!channel) return;
  reservations.set(channel, (reservations.get(channel) ?? 0) + 1);
  return () => {
    const remaining = reservations.get(channel) - 1;
    if (remaining) reservations.set(channel, remaining);
    else reservations.delete(channel);
  };
}

const simpleBets = {
  slots: (bet) => bet === undefined,
  betflip: (bet) => bet === "heads" || bet === "tails",
  betdraw: (bet) =>
    Array.isArray(bet) &&
    bet.length >= 1 &&
    bet.length <= 2 &&
    bet.every((item) => ["red", "black", "high", "low"].includes(item)) &&
    bet.filter((item) => item === "red" || item === "black").length <= 1 &&
    bet.filter((item) => item === "high" || item === "low").length <= 1,
  baccarat: isBaccaratBet,
  roulette: (bet) =>
    rouletteWheel.includes(bet) ||
    ["red", "black", "odd", "even", "low", "high", "1st", "2nd", "3rd"].includes(bet),
};

const validateStake = (stake) => {
  if (stake === "all") return;
  if (!isPositiveCoinAmount(stake)) {
    throw new RangeError("Enter a positive whole-coin amount or use all.");
  }
};

function handView(hand, now, result = {}) {
  const part = hand.splitHands?.find((item) => !item.done);
  const player = part?.cards ?? hand.player;
  const showMoves = hand.kind === "blackjack" && !result.outcome && result.balance !== undefined;
  return {
    kind: hand.kind,
    player,
    ...(hand.splitHands ? { splitHands: hand.splitHands } : {}),
    dealer: result.outcome
      ? hand.dealer
      : hand.kind === "blackjack"
        ? [hand.dealer[0], null]
        : [null, null, null, null, null],
    stake: hand.stake,
    expiresAt: now,
    ...(showMoves
      ? {
          moves: blackjackMoves(
            player,
            part?.stake ?? hand.stake,
            result.balance,
            !hand.splitHands,
            hand.splitHands ? blackjackStake(hand.splitHands) : hand.stake,
          ),
        }
      : {}),
    ...result,
  };
}

export function openGames(path, { sharedWallet } = {}) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout = 3000");
  // Historical receipts stay in SQLite. A pre-cutover backup may still have reserved coins.
  if (
    db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'discord_coin_returns'").get() &&
    db.prepare("SELECT 1 FROM discord_coin_returns WHERE status = 'pending' LIMIT 1").get()
  ) {
    db.close();
    throw new Error("Resolve pending legacy Discord coin returns before starting the bot.");
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;

    CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT PRIMARY KEY,
      points INTEGER NOT NULL CHECK (points >= 0)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS discord_coin_deposits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS slot_preferences (
      user_id TEXT PRIMARY KEY,
      style TEXT NOT NULL CHECK (style IN ('classic', 'emotes', 'players'))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS coin_face_preferences (
      user_id TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('heads', 'tails')),
      emote TEXT NOT NULL CHECK (emote IN (${coinEmotes.map((emote) => `'${emote}'`).join(", ")})),
      PRIMARY KEY (user_id, side)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS bet_preferences (
      user_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL CHECK (mode IN ('slow', 'fast'))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS timely_claims (
      user_id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      claimed_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS coin_gifts (
      message_id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS coin_awards (
      message_id TEXT PRIMARY KEY,
      moderator_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS game_receipts (
      event_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      result TEXT NOT NULL
    ) STRICT;

    CREATE INDEX IF NOT EXISTS game_receipts_user ON game_receipts(user_id);
    CREATE INDEX IF NOT EXISTS game_receipts_roulette_channel
      ON game_receipts(json_extract(result, '$.channelId'))
      WHERE json_extract(result, '$.kind') = 'roulette';

    CREATE TABLE IF NOT EXISTS active_hands (
      user_id TEXT PRIMARY KEY,
      hand_id TEXT NOT NULL UNIQUE,
      state TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS active_hands_expiry ON active_hands(expires_at);
    CREATE INDEX IF NOT EXISTS active_hands_channel ON active_hands(json_extract(state, '$.channelId'));
  `);

  const slotSchema = db
    .prepare("SELECT sql FROM sqlite_schema WHERE name = 'slot_preferences'")
    .get();
  if (!slotSchema.sql.includes("'players'")) {
    db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE slot_preferences RENAME TO slot_preferences_old;
      CREATE TABLE slot_preferences (
        user_id TEXT PRIMARY KEY,
        style TEXT NOT NULL CHECK (style IN ('classic', 'emotes', 'players'))
      ) STRICT;
      INSERT INTO slot_preferences SELECT user_id, style FROM slot_preferences_old;
      DROP TABLE slot_preferences_old;
      COMMIT;
    `);
  }

  const coinPreferenceSchema = `
    CREATE TABLE IF NOT EXISTS coin_preferences (
      user_id TEXT PRIMARY KEY,
      style TEXT NOT NULL CHECK (style IN (${coinStyles.map((style) => `'${style}'`).join(", ")}))
    ) STRICT;
  `;
  const coinSchema = db
    .prepare("SELECT sql FROM sqlite_schema WHERE name = 'coin_preferences'")
    .get();
  if (!coinSchema) db.exec(coinPreferenceSchema);
  else if (coinStyles.some((style) => !coinSchema.sql.includes(`'${style}'`))) {
    const style = coinSchema.sql.includes("'letter'")
      ? "style"
      : "CASE WHEN style = 'modern' THEN 'letter' ELSE style END";
    db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE coin_preferences RENAME TO coin_preferences_old;
      ${coinPreferenceSchema}
      INSERT INTO coin_preferences SELECT user_id, ${style} FROM coin_preferences_old;
      DROP TABLE coin_preferences_old;
      COMMIT;
    `);
  }

  const getBalance = db.prepare("SELECT points FROM wallets WHERE user_id = ?");
  const setBalance = db.prepare(`
    INSERT INTO wallets (user_id, points) VALUES (?, ?)
    ON CONFLICT (user_id) DO UPDATE SET points = excluded.points
  `);
  const findSlotStyle = db.prepare("SELECT style FROM slot_preferences WHERE user_id = ?");
  const saveSlotStyle = db.prepare(`
    INSERT INTO slot_preferences (user_id, style) VALUES (?, ?)
    ON CONFLICT (user_id) DO UPDATE SET style = excluded.style
  `);
  const slotStyle = (user) => findSlotStyle.get(user)?.style ?? "classic";
  const findCoinStyle = db.prepare("SELECT style FROM coin_preferences WHERE user_id = ?");
  const saveCoinStyle = db.prepare(`
    INSERT INTO coin_preferences (user_id, style) VALUES (?, ?)
    ON CONFLICT (user_id) DO UPDATE SET style = excluded.style
  `);
  const findCoinFaces = db.prepare("SELECT side, emote FROM coin_face_preferences WHERE user_id = ?");
  const saveCoinFace = db.prepare(`
    INSERT INTO coin_face_preferences (user_id, side, emote) VALUES (?, ?, ?)
    ON CONFLICT (user_id, side) DO UPDATE SET emote = excluded.emote
  `);
  const clearCoinFace = db.prepare(
    "DELETE FROM coin_face_preferences WHERE user_id = ? AND side = ?",
  );
  const findBetMode = db.prepare("SELECT mode FROM bet_preferences WHERE user_id = ?");
  const saveBetMode = db.prepare(`
    INSERT INTO bet_preferences VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET mode = excluded.mode
  `);
  const betMode = (user) => findBetMode.get(user)?.mode ?? "slow";
  const insertDeposit = db.prepare(
    "INSERT INTO discord_coin_deposits VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
  );
  const findDeposit = db.prepare("SELECT user_id, amount FROM discord_coin_deposits WHERE id = ?");
  const readReceipt = db.prepare("SELECT user_id, result FROM game_receipts WHERE event_id = ?");
  const readLast = db.prepare(
    "SELECT result FROM game_receipts WHERE user_id = ? ORDER BY rowid DESC LIMIT 1",
  );
  const saveReceipt = db.prepare("INSERT INTO game_receipts VALUES (?, ?, ?)");
  const readRouletteTable = db.prepare(`
    SELECT json_extract(result, '$.number') AS number, json_extract(result, '$.outcome') AS outcome
    FROM game_receipts
    WHERE json_extract(result, '$.kind') = 'roulette'
      AND json_extract(result, '$.channelId') IS NOT NULL
      AND (? IS NULL OR json_extract(result, '$.channelId') = ?)
    ORDER BY rowid DESC LIMIT ? OFFSET ?
  `);
  const countRouletteTable = db.prepare(`
    SELECT count(*) AS total FROM game_receipts
    WHERE json_extract(result, '$.kind') = 'roulette'
      AND json_extract(result, '$.channelId') IS NOT NULL
      AND (? IS NULL OR json_extract(result, '$.channelId') = ?)
  `);
  const readRoulettePlayer = db.prepare(`
    SELECT result FROM game_receipts
    WHERE user_id = ? AND json_extract(result, '$.kind') = 'roulette'
    ORDER BY rowid DESC LIMIT ? OFFSET ?
  `);
  const countRoulettePlayer = db.prepare(`
    SELECT count(*) AS total FROM game_receipts
    WHERE user_id = ? AND json_extract(result, '$.kind') = 'roulette'
  `);

  // An action that expires a hand stores both the canonical expiry and a replay
  // receipt for that command. Only count the canonical settlement.
  const settledReceipts = `
    SELECT user_id AS userId, json_extract(result, '$.kind') AS kind,
           json_extract(result, '$.stake') AS stake,
           json_extract(result, '$.change') AS change
    FROM game_receipts
    WHERE json_type(result, '$.change') IN ('integer', 'real')
      AND (json_extract(result, '$.expired') IS NOT 1 OR event_id GLOB 'expiry:*')
  `;
  const settledBets = `
    WITH settled AS (
      ${settledReceipts}
        AND (? IS NULL OR user_id = ?)
        AND (? IS NOT NULL OR json_extract(result, '$.variant') IS NOT 'duel')
        AND (? IS NULL OR json_extract(result, '$.kind') = ?)
    )
  `;
  const betTotals = `count(*) AS rounds, coalesce(sum(stake), 0) AS wagered,
    coalesce(sum(change), 0) AS net`;
  const readBetStats = db.prepare(`${settledBets} SELECT ${betTotals} FROM settled`);
  const readBetStatsReport = db.prepare(`
    ${settledBets},
    report_bets AS (SELECT * FROM settled WHERE ? IS NOT NULL OR kind <> 'poker')
    SELECT NULL AS kind, ${betTotals} FROM report_bets
    UNION ALL
    SELECT kind, ${betTotals} FROM report_bets GROUP BY kind
  `);
  const readGamblingRankings = db.prepare(`
    SELECT userId, sum(change) AS pnl
    FROM (${settledReceipts}) AS receipts
    WHERE stake > 0 AND kind IN ('slots', 'betflip', 'betdraw', 'baccarat', 'roulette', 'blackjack', 'poker')
    GROUP BY userId
    ORDER BY pnl DESC, userId
  `);
  const lastTimely = db.prepare("SELECT message_id, claimed_at FROM timely_claims WHERE user_id=?");
  const saveTimely = db.prepare(`
    INSERT INTO timely_claims VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET message_id=excluded.message_id, claimed_at=excluded.claimed_at
  `);
  const findGift = db.prepare(
    "SELECT sender_id, recipient_id, amount FROM coin_gifts WHERE message_id = ?",
  );
  const insertGift = db.prepare("INSERT INTO coin_gifts VALUES (?, ?, ?, ?)");
  const findAward = db.prepare(
    "SELECT moderator_id, recipient_id, amount FROM coin_awards WHERE message_id = ?",
  );
  const insertAward = db.prepare("INSERT INTO coin_awards VALUES (?, ?, ?, ?)");
  const getHand = db.prepare("SELECT * FROM active_hands WHERE user_id = ?");
  const saveHand = db.prepare("INSERT INTO active_hands VALUES (?, ?, ?, ?)");
  const updateHand = db.prepare(
    "UPDATE active_hands SET state = ?, expires_at = ? WHERE user_id = ?",
  );
  const clearHand = db.prepare("DELETE FROM active_hands WHERE user_id = ?");
  const expiredHands = db.prepare("SELECT * FROM active_hands WHERE expires_at <= ?");
  const soloInChannel = db.prepare(
    "SELECT 1 FROM active_hands WHERE json_extract(state, '$.channelId') = ? LIMIT 1",
  );

  let wallet;
  const localBalance = (user) => getBalance.get(user)?.points ?? 0;
  const balance = (user) =>
    wallet ? wallet.balance(user, localBalance(user)) : localBalance(user);
  const remember = (id, user, result) => {
    saveReceipt.run(id, user, JSON.stringify(result));
    return result;
  };

  function transaction(operation) {
    if (wallet?.active) return operation();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function once(id, user, operation) {
    return transaction(() => {
      const previous = readReceipt.get(id);
      if (previous)
        return previous.user_id === user
          ? JSON.parse(previous.result)
          : { error: "Invalid game request." };
      const result = operation();
      return result.error || result.confirmation ? result : remember(id, user, result);
    });
  }

  function settle(user, hand, result) {
    const next = balance(user) + result.payout;
    saveBalance(user, next);
    clearHand.run(user);
    return handView(hand, null, {
      ...result,
      change: result.payout - (result.stake ?? hand.stake),
      balance: next,
    });
  }

  function settleSplit(user, hand, expired = false) {
    if (hand.splitHands.some((part) => blackjackTotal(part.cards) <= 21)) {
      while (blackjackTotal(hand.dealer) < 17) hand.dealer.push(hand.deck.pop());
    }
    const splitHands = hand.splitHands.map((part) => ({
      ...part,
      done: true,
      ...blackjackPayout(part.cards, hand.dealer, part.stake, false),
    }));
    const stake = splitHands.reduce((sum, part) => sum + part.stake, 0);
    const payout = splitHands.reduce((sum, part) => sum + part.payout, 0);
    return settle(user, hand, {
      outcome: "Split hands settled",
      splitHands,
      stake,
      payout,
      expired,
    });
  }

  function finishHand(user, hand, expired) {
    if (hand.splitHands) return settleSplit(user, hand, expired);
    const result =
      hand.kind === "blackjack" ? blackjackEnd(hand, "stand") : pokerEnd(hand, [1, 2, 3, 4, 5]);
    return settle(user, hand, { ...result, expired });
  }

  function settleExpired(row) {
    return remember(
      `expiry:${row.hand_id}`,
      row.user_id,
      finishHand(row.user_id, JSON.parse(row.state), true),
    );
  }

  const saveBalance = (user, next) => {
    if (!isCoinAmount(next))
      throw new RangeError("Coin balance exceeds the supported range.");
    if (!wallet?.write(user, next)) setBalance.run(user, next);
  };
  const spendWallet = (user, amount) => {
    const funds = balance(user);
    if (!isPositiveCoinAmount(amount) || amount > funds) {
      throw new RangeError(
        "A wager must be a positive amount within your spendable balance.",
      );
    }
    saveBalance(user, funds - amount);
  };
  const bank = createCoinBank(db, transaction, balance, saveBalance);
  const eloRounds = createEloRounds(db, transaction, { balance, setBalance: saveBalance });
  const moveRounds = createMoveRounds(db);
  const pendingQuizzes = new Map();
  const pendingWagers = new Map();
  const quizBusy = (channel) => {
    if (pendingQuizzes.has(channel)) return true;
    const elo = eloRounds.current(channel);
    return Boolean(elo && !elo.announced && (elo.expires_at > Date.now() || (elo.wager && !elo.wager.settled)))
      || moveRoundActive(moveRounds.current(channel));
  };
  const hasOtherGame = (channel, includeFishing = true) => Boolean(
    soloInChannel.get(channel) || raffles.current(channel) ||
      (includeFishing && fishing.channelBusy(channel)),
  );
  const nonQuizActive = (channel, includeFishing) =>
    groups.channelBusy(channel) || hasOtherGame(channel, includeFishing);
  const activeGame = (channel) => Boolean(channel && (nonQuizActive(channel) || quizBusy(channel)));
  const nonQuizChannelBusy = (channel, includeFishing) => Boolean(
    channel && (nonQuizActive(channel, includeFishing) || pendingWagers.has(channel) || wallet?.pendingInChannel(channel)),
  );
  const channelBusy = (channel) => Boolean(channel && (nonQuizChannelBusy(channel) || quizBusy(channel)));
  const blocksFishing = (channel) => Boolean(
    channel && (nonQuizChannelBusy(channel, false) || quizBusy(channel)),
  );
  const raffles = createRaffles(db, transaction, balance, saveBalance, activeGame);
  const groups = createGroupGames(db, {
    transaction,
    balance,
    saveBalance,
    spendWallet,
    remember,
    validateStake,
    validBet: (kind, bet) => simpleBets[kind]?.(bet),
    hasOtherGame: (channel) => hasOtherGame(channel) || quizBusy(channel),
    hasPersonalHand: (user, now) => (getHand.get(user)?.expires_at ?? 0) > now,
    betMode,
  });
  const {
    settle: settleCast,
    checkDailyLimit: checkFishingDailyLimit,
    progress: fishingProgress,
    channelSpot: fishingSpot,
    setChannelSpot: setFishingSpot,
    collection: fishingCollection,
    leaderboard: fishingLeaderboard,
  } = createFishing(db, transaction, balance, saveBalance);
  const fishing = createFishingSession((...args) =>
    wallet ? wallet.run("fish", () => settleCast(...args), legacyGames) : settleCast(...args),
  );
  const fishingVerification = createFishingVerification(db);
  const games = {
    balance,
    bank,
    fish(id, user, spot, now = Date.now(), onCast, channel) {
      const limit = checkFishingDailyLimit(id, user, now);
      if (limit) return limit;
      if (!fishingVerification.ready(user)) {
        return {
          error: "Use .fish again to complete the fishing check.",
          verificationRequired: true,
        };
      }
      if (blocksFishing(channel)) return { error: "There’s already a game in progress in this channel." };
      return fishing.cast(id, user, spot, now, onCast, channel);
    },
    fishingProgress,
    fishingVerification,
    fishingSpot,
    setFishingSpot,
    fishingCollection,
    fishingLeaderboard,
    groups,
    channelBusy,
    nonQuizChannelBusy,
    holdQuizChannel: (channel) => holdChannel(pendingQuizzes, channel),
    eloRounds,
    moveRounds,
    slotStyle,
    coinAppearance(user) {
      return {
        style: findCoinStyle.get(user)?.style ?? "classic",
        ...Object.fromEntries(findCoinFaces.all(user).map(({ side, emote }) => [side, emote])),
      };
    },
    setCoinFace(user, side, emote) {
      if (side !== "heads" && side !== "tails") throw new RangeError("Choose heads or tails.");
      if (emote === "default") {
        clearCoinFace.run(user, side);
      } else {
        if (!coinEmotes.includes(emote)) throw new RangeError("Choose one of the four coin emotes.");
        saveCoinFace.run(user, side, emote);
      }
    },
    setCoinStyle(user, style) {
      if (!coinStyles.includes(style)) throw new RangeError(`Choose one of: ${coinStyles.join(", ")}.`);
      saveCoinStyle.run(user, style);
    },
    betMode,
    setBetMode(user, mode) {
      if (mode !== "slow" && mode !== "fast") throw new RangeError("Choose slow or fast.");
      saveBetMode.run(user, mode);
    },
    setSlotStyle(user, style) {
      if (!isSlotStyle(style)) throw new RangeError("Choose classic, emotes, or players.");
      saveSlotStyle.run(user, style);
    },
    totalCoins: (user) => localBalance(user) + bank.balance(user),
    claimTimely(id, user, claimedAt = Date.now()) {
      return transaction(() => {
        const previous = lastTimely.get(user);
        if (previous) {
          const nextAt = previous.claimed_at + TIMELY_COOLDOWN_MS;
          if (previous.message_id === id) return { amount: TIMELY_COINS, nextAt };
          if (claimedAt < nextAt) return { amount: 0, nextAt };
        }

        const nextBalance = balance(user) + TIMELY_COINS;
        if (!isCoinAmount(nextBalance)) {
          return { error: "That balance would be too large." };
        }
        saveBalance(user, nextBalance);
        saveTimely.run(user, id, claimedAt);
        return { amount: TIMELY_COINS, nextAt: claimedAt + TIMELY_COOLDOWN_MS };
      });
    },
    give(id, sender, recipient, amount) {
      if (!isPositiveCoinAmount(amount) || sender === recipient) {
        return { error: "Enter a positive whole-coin amount and choose another member." };
      }
      return transaction(() => {
        const receipt = findGift.get(id);
        if (receipt) {
          return receipt.sender_id === sender &&
            receipt.recipient_id === recipient &&
            receipt.amount === amount
            ? { amount }
            : { error: "That gift was already recorded with different details." };
        }
        const senderBalance = balance(sender);
        const recipientBalance = balance(recipient) + amount;
        if (senderBalance < amount) return { error: "You don't have enough Discord coins." };
        if (!isCoinAmount(recipientBalance))
          return { error: "That balance would be too large." };
        spendWallet(sender, amount);
        saveBalance(recipient, recipientBalance);
        insertGift.run(id, sender, recipient, amount);
        return { amount };
      });
    },
    awardCoins(id, moderator, recipient, amount) {
      if (!isPositiveCoinAmount(amount) || amount > maxSharedCoins) {
        return { error: "Enter a valid positive whole-coin amount." };
      }
      return transaction(() => {
        const receipt = findAward.get(id);
        if (receipt) {
          return receipt.moderator_id === moderator &&
            receipt.recipient_id === recipient &&
            receipt.amount === amount
            ? { amount }
            : { error: "That award was already recorded with different details." };
        }
        const next = balance(recipient) + amount;
        if (!isCoinAmount(next) || next > maxSharedCoins) {
          return { error: "That balance would be too large." };
        }
        saveBalance(recipient, next);
        insertAward.run(id, moderator, recipient, amount);
        return { amount };
      });
    },
    raffles,
    betStats: (user, game = null) => readBetStats.get(user, user, user, game, game),
    betStatsReport: (user = null) => readBetStatsReport.all(user, user, user, null, null, user),
    gamblingRankings: () => readGamblingRankings.all(),
    creditDiscordCoins({ id, discordId, amount }) {
      if (!isPositiveCoinAmount(amount)) throw new RangeError("Invalid Discord coin deposit.");
      return transaction(() => {
        if (insertDeposit.run(id, discordId, amount).changes === 1) {
          const next = localBalance(discordId) + amount;
          if (!isCoinAmount(next))
            throw new RangeError("Discord coin balance is too large.");
          setBalance.run(discordId, next);
          return;
        }
        const receipt = findDeposit.get(id);
        if (receipt.user_id !== discordId || receipt.amount !== amount) {
          throw new Error("Discord coin transfer does not match its existing receipt.");
        }
      });
    },
    freeDecks: createFreeDecks(db, transaction),
    receipt(id, user) {
      const receipt = readReceipt.get(id);
      return receipt?.user_id === user ? JSON.parse(receipt.result) : null;
    },
    expire(now = Date.now(), user) {
      return transaction(() => {
        if (!user) return expiredHands.all(now).map(settleExpired);
        const hand = getHand.get(user);
        return hand?.expires_at <= now ? [settleExpired(hand)] : [];
      });
    },
    last(user) {
      const receipt = readLast.get(user);
      return receipt ? JSON.parse(receipt.result) : null;
    },
    current(user, channel) {
      const row = getHand.get(user);
      const hand = row && JSON.parse(row.state);
      return hand && (channel === undefined || channel === hand.channelId)
        ? handView(hand, row.expires_at, { balance: balance(user) })
        : null;
    },
    stopHand(id, user, channel, kind) {
      return once(id, user, () => {
        const row = getHand.get(user);
        const hand = row && JSON.parse(row.state);
        if (!hand || hand.channelId !== channel || (kind && hand.kind !== kind)) {
          return { error: "You have no matching hand in this channel." };
        }
        return finishHand(user, hand, false);
      });
    },
    rouletteTableCount: (channelId = null) => countRouletteTable.get(channelId, channelId).total,
    roulettePlayerCount: (user) => countRoulettePlayer.get(user).total,
    rouletteTable: (channelId, limit, offset) =>
      readRouletteTable.all(channelId, channelId, limit, offset),
    rouletteHistory: (user, limit, offset) =>
      readRoulettePlayer.all(user, limit, offset).map(({ result }) => JSON.parse(result)),
    play(id, user, kind, requestedStake, bet, channelId = null) {
      validateStake(requestedStake);
      if (!Object.hasOwn(simpleBets, kind) || !simpleBets[kind](bet))
        throw new RangeError("Invalid bet.");
      return once(id, user, () => {
        if (activeGame(channelId))
          return { error: "There’s already a game in progress in this channel." };
        const current = balance(user);
        const stake = requestedStake === "all" ? current : requestedStake;
        if (stake > maxWagerCoins) return { error: wagerLimitMessage };
        if (stake <= 0 || current < stake) return { error: "You don't have enough Discord coins." };
        if (kind === "baccarat" && !baccaratWagerFits(bet, stake, current))
          return { error: "Choose a smaller Perfect Pair wager." };
        if (requestedStake === "all" && stake > ALL_IN_CONFIRMATION_THRESHOLD)
          return { confirmation: { stake } };
        const round = singleRound(kind, stake, bet, kind === "slots" ? slotStyle(user) : undefined);
        const result = kind === "roulette" ? { ...round, bet, channelId } : round;
        const change = result.payout - stake;
        const next = current + change;
        if (!isCoinAmount(next)) throw new RangeError("Discord coin balance is too large.");
        saveBalance(user, next);
        return { ...result, stake, change, balance: next };
      });
    },
    deal(id, user, kind, requestedStake, now = Date.now(), channelId = null) {
      validateStake(requestedStake);
      if (!["blackjack", "poker"].includes(kind)) throw new RangeError("Unknown card game.");
      return once(id, user, () => {
        const current = getHand.get(user);
        if (current && current.expires_at <= now) settleExpired(current);
        else if (current)
          return { error: "Finish your open hand first. Use .blackjack or .poker solo to show it." };
        if (groups.personalBlackjack(user)) return { error: "Finish your open hand first." };
        if (activeGame(channelId))
          return { error: "There’s already a game in progress in this channel." };
        const points = balance(user);
        const stake = requestedStake === "all" ? points : requestedStake;
        if (stake > maxWagerCoins) return { error: wagerLimitMessage };
        if (stake <= 0 || points < stake) return { error: "You don't have enough Discord coins." };
        if (requestedStake === "all" && stake > ALL_IN_CONFIRMATION_THRESHOLD)
          return { confirmation: { stake } };

        const hand = { ...dealHand(kind, stake), channelId };
        spendWallet(user, stake);
        const initial = kind === "blackjack" ? blackjackEnd(hand, "deal") : null;
        if (initial) return settle(user, hand, initial);
        const expiry = now + (kind === "blackjack" ? BLACKJACK_TURN_MS : POKER_HAND_MS);
        saveHand.run(user, id, JSON.stringify(hand), expiry);
        return handView(hand, expiry, { balance: balance(user) });
      });
    },
    act(id, user, kind, action, now = Date.now(), channel) {
      if (kind === "blackjack" && !["hit", "stand", "double", "split"].includes(action))
        throw new RangeError("Invalid blackjack action.");
      if (
        kind === "poker" &&
        (!Array.isArray(action) ||
          action.length > 5 ||
          new Set(action).size !== action.length ||
          action.some((n) => !Number.isInteger(n) || n < 1 || n > 5))
      ) {
        throw new RangeError("Hold positions must be distinct numbers from 1 to 5.");
      }
      if (!["blackjack", "poker"].includes(kind)) throw new RangeError("Unknown card game.");
      return once(id, user, () => {
        const row = getHand.get(user);
        if (!row)
          return { error: "You don't have an open hand. Use .last to see your last result." };
        const hand = JSON.parse(row.state);
        if (hand.kind !== kind) return { error: `Your open hand is ${hand.kind}.` };
        if (channel !== undefined && hand.channelId && hand.channelId !== channel) {
          return { error: "Play your hand in the channel where it was dealt." };
        }
        if (row.expires_at <= now) return settleExpired(row);

        const part = hand.splitHands?.find((item) => !item.done);
        const points = balance(user);
        if (action === "split" || action === "double") {
          const totalStake = hand.splitHands ? blackjackStake(hand.splitHands) : hand.stake;
          if (totalStake + (part?.stake ?? hand.stake) > maxWagerCoins)
            return { error: wagerLimitMessage };
          const moves = blackjackMoves(
            part?.cards ?? hand.player,
            part?.stake ?? hand.stake,
            points,
            !hand.splitHands,
            totalStake,
          );
          if (!moves.includes(action)) {
            return {
              error:
                action === "split"
                  ? "You can split one matching pair per round if you can cover the second bet."
                  : "You can double on two cards if you can cover the additional bet.",
            };
          }
        }
        if (kind === "blackjack" && (action === "split" || hand.splitHands)) {
          if (action === "split") {
            spendWallet(user, hand.stake);
            hand.splitHands = splitBlackjackCards(hand.player, hand.deck, hand.stake);
          } else {
            if (action === "double") {
              spendWallet(user, part.stake);
              part.stake = payoutCoins(part.stake, 2);
            }
            if (action !== "stand") part.cards.push(hand.deck.pop());
            part.done = action !== "hit" || blackjackTotal(part.cards) >= 21;
          }
          if (hand.splitHands.every((part) => part.done)) return settleSplit(user, hand);
          const expiry = now + BLACKJACK_TURN_MS;
          updateHand.run(JSON.stringify(hand), expiry, user);
          return handView(hand, expiry, { balance: balance(user) });
        }

        if (action === "double") {
          spendWallet(user, hand.stake);
          hand.stake = payoutCoins(hand.stake, 2);
        }

        const result = kind === "blackjack" ? blackjackEnd(hand, action) : pokerEnd(hand, action);
        if (result) return settle(user, hand, result);
        const expiry = kind === "blackjack" ? now + BLACKJACK_TURN_MS : row.expires_at;
        updateHand.run(JSON.stringify(hand), expiry, user);
        return handView(hand, expiry, { balance: balance(user) });
      });
    },
    async close() {
      await fishing.idle();
      db.close();
    },
  };

  if (!sharedWallet) return games;
  wallet = createSharedWallet(db, sharedWallet);
  const legacyGames = {
    totalCoins: games.totalCoins,
    creditDiscordCoins: games.creditDiscordCoins,
    takeBalance(user) {
      const walletCoins = localBalance(user);
      const bankCoins = bank.balance(user);
      if (walletCoins) setBalance.run(user, 0);
      if (bankCoins) bank.adjustBalance(user, -bankCoins);
      return walletCoins + bankCoins;
    },
  };
  const openWagers = db.prepare(`
    SELECT 1 FROM active_hands WHERE user_id = ?
    UNION ALL
    SELECT 1 FROM group_game_tables t, json_each(t.state, '$.seats') seat
    WHERE t.closed_at IS NULL AND json_extract(seat.value, '$.user') = ?
    UNION ALL
    SELECT 1 FROM coin_raffles WHERE closed_at IS NULL AND creator_id = ?
    UNION ALL
    SELECT 1 FROM coin_raffle_entries e JOIN coin_raffles r ON r.id = e.raffle_id
    WHERE r.closed_at IS NULL AND e.stake > 0 AND e.user_id = ?
    UNION ALL
    SELECT 1 FROM elo_rounds e, json_each(e.wager, '$.players') player
    WHERE e.announced = 0 AND json_extract(e.wager, '$.settled') IS NOT 1 AND player.value = ?
    LIMIT 1
  `);
  games.changeWalletLink = (user, work) =>
    wallet.changeLink(() => {
      if (openWagers.get(user, user, user, user, user)) {
        throw new RangeError(
          "Settle the member’s open bets and raffles before changing their wallet link.",
        );
      }
      return work();
    }, legacyGames);

  function queueMethods(target, methods, operationName = (method) => method, channelFor = () => undefined) {
    for (const method of methods) {
      const original = target[method];
      target[method] = (...args) => {
        const channel = channelFor(method, args);
        const release = holdChannel(pendingWagers, channel);
        return wallet.run(operationName(method, args), () => original(...args), legacyGames, channel)
          .finally(() => release?.());
      };
    }
  }
  function queueDue(target, method, operation, dueIds) {
    const settle = target[method];
    target[method] = async (now = Date.now()) => {
      let failure;
      const results = [];
      for (const id of dueIds(now)) {
        try {
          const result = await wallet.run(operation, () => settle(now, id), legacyGames);
          if (result) results.push(...result);
        } catch (error) {
          if (error instanceof SharedWalletPendingError) throw error;
          failure ??= error;
        }
      }
      if (failure) throw failure;
      return results;
    };
  }
  // Queue all writes that can touch staged game records, including publish acknowledgements.
  queueMethods(
    games, ["claimTimely", "give", "awardCoins", "stopHand", "play", "deal", "act"],
    (method, args) => ["play", "deal", "act"].includes(method) ? `${args[2]}.${method}` : method,
    (method, args) => ["play", "deal"].includes(method) ? args[5] : undefined,
  );
  queueMethods(groups, [
    "join",
    "openCoinDuel",
    "answerCoinDuel",
    "openPoker",
    "joinPoker",
    "actPoker",
    "stop",
    "finishBaccaratReveal",
    "start",
    "act",
    "markPublished",
  ], (method) => method, (method, args) =>
    ["join", "openPoker", "openCoinDuel", "answerCoinDuel"].includes(method) ? args[1] : undefined,
  );
  queueMethods(
    raffles,
    ["create", "wager", "join", "stop", "markAnnounced"],
    (method) => `raffle.${method}`,
    (method, args) => ["create", "wager"].includes(method) ? args[1] : undefined,
  );
  queueDue(games, "expire", "expire", (now) => expiredHands.all(now).map(({ user_id }) => user_id));
  queueDue(groups, "advance", "advance", groups.dueIds);
  queueDue(raffles, "settleDue", "raffle.settleDue", raffles.dueIds);
  queueMethods(games.eloRounds, [
    "save",
    "openWager",
    "joinWager",
    "beginWager",
    "startWagerRound",
    "cancelWager",
    "failWager",
    "settleWager",
    "finish",
    "cancel",
    "guess",
    "award",
    "markPublished",
    "markWarning",
  ], (method) => `elo.${method}`, (method, args) =>
    ["openWager", "joinWager", "beginWager", "startWagerRound", "cancelWager", "failWager"].includes(method)
      ? args[0]
      : undefined,
  );

  const moveBank = bank.move;
  bank.move = (...args) =>
    wallet.run(
      "bank",
      () =>
        wallet.isLinked(args[1])
          ? { error: "Your linked coins are in your shared balance. Use .$ to see them." }
          : moveBank(...args),
      legacyGames,
    );
  games.readWalletBalance = (user) => wallet.read(user, localBalance, legacyGames);
  games.syncWalletLinks = () => wallet.initialize(legacyGames);
  games.recoverWallet = () => wallet.recoverPending();
  games.close = async () => {
    await fishing.idle();
    await wallet.idle();
    db.close();
  };
  return games;
}
