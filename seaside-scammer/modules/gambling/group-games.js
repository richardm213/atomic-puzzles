import { addCoins, isCoinAmount, isPositiveCoinAmount, maxWagerCoins, payoutCoins, wagerLimitMessage } from "../../coin-limits.js";
import {
  ALL_IN_CONFIRMATION_THRESHOLD,
  baccaratPayout,
  baccaratRound,
  baccaratWagerFits,
  blackjackNatural,
  blackjackPayout,
  blackjackTotal,
  blackjackMoves,
  blackjackPlayerStake,
  coinFlipPayout,
  randomCoinSide,
  roulettePayout,
  rouletteWagers,
  shuffledDeck,
  spinRoulette,
  splitBlackjackCards,
} from "./casino-rules.js";
import {
  dealHoldem,
  holdemMoves,
  holdemPresetWager,
  holdemSeatLimit,
  holdemSettlement,
  holdemTimeout,
  holdemWagerLabels,
  nextHoldemTurn,
  playHoldem,
  revealHoldemCard,
} from "./holdem.js";
import { oppositeDuelBet, rollCoinDuel } from "./coin-duels.js";

const joinTime = 20_000;
const cardRevealInterval = 2_000;
const blackjackSplitInterval = 3_000;
const dealerInterval = 1_500;
const dealerPublishGrace = 4_000;
const turnTime = 30_000;
const seatLimit = 6;
const types = new Set(["blackjack", "betflip", "roulette", "baccarat"]);
const initialState = (host) => ({ stage: "lobby", host, seats: [], dealer: [] });
const canStart = (state, user) =>
  state.host === user || state.seats.some((seat) => seat.user === user);
const after = (now, delay) => now + delay;

function blackjackDeck(state, needed = 1) {
  if (state.deck.length < needed) state.deck.unshift(...shuffledDeck());
  return state.deck;
}

export function createGroupGames(
  db,
  {
    transaction,
    balance,
    saveBalance,
    spendWallet,
    remember,
    validateStake,
    validBet,
    hasOtherGame,
    hasPersonalHand,
    betMode,
  },
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS group_game_tables (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      state TEXT NOT NULL,
      next_at INTEGER,
      revision INTEGER NOT NULL DEFAULT 1,
      published INTEGER NOT NULL DEFAULT 0,
      message_id TEXT,
      message_seat INTEGER,
      closed_at INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS group_active_channel_kind
      ON group_game_tables(channel_id, kind) WHERE closed_at IS NULL;
    CREATE INDEX IF NOT EXISTS group_due
      ON group_game_tables(next_at) WHERE closed_at IS NULL;
    CREATE TABLE IF NOT EXISTS group_game_actions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      result TEXT NOT NULL
    ) STRICT;
  `);

  if (
    !db
      .prepare("PRAGMA table_info(group_game_tables)")
      .all()
      .some(({ name }) => name === "message_seat")
  ) {
    db.exec("ALTER TABLE group_game_tables ADD COLUMN message_seat INTEGER");
  }

  const active = db.prepare(
    "SELECT * FROM group_game_tables WHERE channel_id = ? AND kind = ? AND closed_at IS NULL",
  );
  const activeChannel = db.prepare(
    "SELECT 1 FROM group_game_tables WHERE channel_id = ? AND closed_at IS NULL LIMIT 1",
  );
  const personalBlackjack = db.prepare(`
    SELECT 1 FROM group_game_tables
    WHERE kind = 'blackjack' AND closed_at IS NULL
      AND json_extract(state, '$.solo') = 1 AND json_extract(state, '$.host') = ?
    LIMIT 1
  `);
  const activeTable = db.prepare(
    "SELECT * FROM group_game_tables WHERE channel_id = ? AND closed_at IS NULL LIMIT 1",
  );
  const lastDuel = db.prepare(`
    SELECT state FROM group_game_tables
    WHERE channel_id = ? AND kind = 'poker' AND closed_at IS NOT NULL
      AND json_extract(state, '$.stage') = 'settled'
      AND json_extract(state, '$.opponent') IS NOT NULL
      AND ? IN (json_extract(state, '$.host'), json_extract(state, '$.opponent'))
    ORDER BY closed_at DESC, id DESC LIMIT 1
  `);
  const open = db.prepare(
    "INSERT INTO group_game_tables (id, channel_id, kind, state, next_at) VALUES (?, ?, ?, ?, ?)",
  );
  const save = db.prepare(`
    UPDATE group_game_tables SET state = ?, next_at = ?, revision = revision + 1, closed_at = ? WHERE id = ?
  `);
  const due = db.prepare(
    "SELECT * FROM group_game_tables WHERE closed_at IS NULL AND next_at <= ? ORDER BY next_at",
  );
  const findDue = db.prepare(
    "SELECT * FROM group_game_tables WHERE id = ? AND closed_at IS NULL AND next_at <= ?",
  );
  const pending = db.prepare(
    "SELECT * FROM group_game_tables WHERE published < revision ORDER BY id",
  );
  const ack = db.prepare(
    "UPDATE group_game_tables SET message_id = ?, message_seat = ?, published = max(published, ?) WHERE id = ?",
  );
  const findAction = db.prepare("SELECT * FROM group_game_actions WHERE id = ?");
  const saveAction = db.prepare("INSERT INTO group_game_actions VALUES (?, ?, ?)");

  const unpack = (row) => ({ ...row, state: JSON.parse(row.state) });

  function perform(id, user, operation) {
    return transaction(() => {
      const old = findAction.get(id);
      if (old)
        return old.user_id === user ? JSON.parse(old.result) : { error: "Invalid table request." };
      const result = operation();
      if (!result.confirmation) saveAction.run(id, user, JSON.stringify(result));
      return result;
    });
  }

  function write(table, nextAt, closedAt = null) {
    save.run(JSON.stringify(table.state), nextAt, closedAt, table.id);
  }

  function credit(user, amount) {
    const next = addCoins(balance(user), amount);
    if (!isCoinAmount(next)) throw new RangeError("Payout exceeds the supported balance.");
    if (amount) saveBalance(user, next);
    return next;
  }

  function cancel(table, now, stopped = false) {
    for (const { user, stake } of table.state.seats) credit(user, stake);
    table.state.stage = "cancelled";
    table.state.stopped = stopped;
    write(table, null, now);
  }

  function finishPokerTurn(table, activeTurn, now) {
    if (activeTurn) write(table, now + holdemTimeout);
    else if (table.state.stage === "runout") write(table, after(now, cardRevealInterval));
    else settlePoker(table, now);
  }

  function settlePoker(table, now) {
    holdemSettlement(table.state);
    for (const seat of table.state.seats) {
      const { user, stake, payout, refund = 0 } = seat;
      const balance = credit(user, addCoins(payout, refund));
      seat.change = addCoins(payout, -stake);
      remember(`group:${table.id}:${user}`, user, {
        kind: "poker",
        variant: "holdem",
        stake,
        payout,
        change: seat.change,
        balance,
        outcome: seat.folded ? "Folded" : (seat.handName ?? "Won by folds"),
      });
    }
    write(table, null, now);
  }

  function playPoker(table, action, amount, now) {
    const { state } = table;
    const seat = state.seats[state.turn];
    const spendable = action === "fold" ? 0 : balance(seat.user);
    if (Object.hasOwn(holdemWagerLabels, action)) {
      const preset = holdemPresetWager(state, action, spendable);
      if (!preset || preset.amount !== amount)
        return { error: "That bet size has changed. Use `.poker status` or enter a custom bet." };
      ({ action, amount } = preset);
    }
    const error = playHoldem(state, action, amount, spendable, spendWallet);
    if (error) return { error };
    const activeTurn = nextHoldemTurn(state, state.turn + 1);
    finishPokerTurn(table, activeTurn, now);
    return { played: action };
  }

  function settle(table, now) {
    const { state, kind } = table;
    state.stage = "settled";
    const paidUsers = new Set();
    state.seats.forEach((seat, index) => {
      let round;
      let stake = seat.stake;
      if (kind === "blackjack") {
        const hands = seat.hands.map((hand) => ({
          ...hand,
          ...blackjackPayout(hand.cards, state.dealer, hand.stake, !hand.split),
        }));
        stake = hands.reduce((sum, hand) => addCoins(sum, hand.stake), 0);
        const payout = hands.reduce((sum, hand) => addCoins(sum, hand.payout), 0);
        round = {
          kind,
          player: hands[0].cards,
          dealer: state.dealer,
          payout,
          outcome: hands.length === 1 ? hands[0].outcome : "Split hands settled",
          ...(hands.length > 1 ? { splitHands: hands } : {}),
          ...(state.expired ? { expired: true } : {}),
        };
        seat.hands = hands;
      } else if (kind === "roulette") {
        const result = state.result;
        const wagers = rouletteWagers(seat);
        const payout = wagers.reduce(
          (sum, { bet, stake }) => addCoins(sum, roulettePayout(result.number, bet, stake)),
          0,
        );
        round = {
          ...result,
          payout,
          bet: seat.bet,
          ...(wagers.length > 1 ? { wagers } : {}),
          ...(index === 0 ? { channelId: table.channel_id } : {}),
        };
      } else {
        const result = state.result;
        const payout =
          kind === "betflip"
            ? coinFlipPayout(result.outcome, seat.bet, stake)
            : baccaratPayout(result, seat.bet, stake);
        round = { ...result, payout, bet: seat.bet };
      }
      const change = addCoins(round.payout, -stake);
      const next = addCoins(balance(seat.user), round.payout);
      if (!isCoinAmount(next))
        throw new RangeError("Game payout exceeds the supported balance.");
      saveBalance(seat.user, next);
      const receiptId = `group:${table.id}:${seat.user}`;
      const entryId = paidUsers.has(seat.user) ? `${receiptId}:${index}` : receiptId;
      paidUsers.add(seat.user);
      const receipt = remember(
        state.solo ? table.id : entryId,
        seat.user,
        {
          ...round,
          change,
          stake,
          balance: next,
        },
      );
      if (state.solo) seat.result = receipt;
      seat.change = change;
    });
    delete state.deck;
    write(table, null, now);
  }

  function nextPlayer(table, now) {
    const { state } = table;
    for (const [seatIndex, seat] of state.seats.entries()) {
      const handIndex = seat.hands.findIndex((hand) => !hand.done);
      if (handIndex < 0) continue;

      state.focusSeat = seatIndex;
      const hand = seat.hands[handIndex];
      const newHand = hand.cards.length < 2 || state.stage === "dealing";
      while (hand.cards.length < 2) hand.cards.push(blackjackDeck(state).pop());
      if (newHand && (blackjackNatural(state.dealer) || blackjackNatural(hand.cards))) {
        hand.done = true;
        continue;
      }

      const expiresAt =
        state.turn?.seat === seatIndex && state.turnExpiresAt !== undefined
          ? state.turnExpiresAt
          : after(now, turnTime);
      if (expiresAt <= now) {
        for (const part of seat.hands) part.done = true;
        continue;
      }

      state.stage = "turn";
      state.turn = { seat: seatIndex, hand: handIndex };
      state.turnExpiresAt = expiresAt;
      write(table, expiresAt);
      return;
    }
    beginDealer(table, now);
  }

  function beginDealer(table, now) {
    const { state } = table;
    state.stage = "dealer";
    state.turn = null;
    delete state.turnExpiresAt;
    write(table, after(now, dealerInterval));
  }

  function dealerShouldHit(state) {
    return (
      blackjackTotal(state.dealer) < 17 &&
      state.seats.some((seat) =>
        seat.hands.some(
          (hand) =>
            (hand.split || !blackjackNatural(hand.cards)) && blackjackTotal(hand.cards) <= 21,
        ),
      )
    );
  }

  function revealBaccaratCard(table, now) {
    const { state } = table;
    const hand = state.order[state.dealt];
    state.visible[hand]++;
    state.dealt++;
    if (state.dealt === state.order.length) settle(table, now);
    else write(table, after(now, cardRevealInterval));
  }

  function revealSplitCards(state, limit) {
    const split = state.splitDeal;
    const { hands } = state.seats[split.seat];
    while (split.index < limit) {
      hands[split.index].cards.push(split.cards[split.index]);
      split.index++;
    }
  }

  function standBlackjackTable(table, now) {
    const { state } = table;
    if (state.stage === "dealer") return;
    if (state.splitDeal) {
      revealSplitCards(state, state.splitDeal.cards.length);
      delete state.splitDeal;
    }
    while (state.dealer.length < 2) state.dealer.push(blackjackDeck(state).pop());
    for (const { hands } of state.seats) {
      for (const hand of hands) {
        while (hand.cards.length < 2) hand.cards.push(blackjackDeck(state).pop());
        hand.done = true;
      }
    }
    if (!state.solo) state.focusSeat = state.seats.length - 1;
    beginDealer(table, now);
  }

  function progress(table, now) {
    const { state, kind } = table;
    if (kind === "coin-duel") {
      cancel(table, now);
      return;
    }
    if (kind === "poker") {
      if (state.stage === "lobby") {
        if (state.seats.length < 2) cancel(table, now);
        else finishPokerTurn(table, dealHoldem(state, balance), now);
      } else if (state.stage === "runout") {
        if (state.board.length === 5) settlePoker(table, now);
        else {
          revealHoldemCard(state);
          write(table, after(now, cardRevealInterval));
        }
      } else {
        const seat = state.seats[state.turn];
        playPoker(table, seat.streetStake < state.high ? "fold" : "check", undefined, now);
      }
      return;
    }
    if (state.stage === "lobby") {
      state.fast = betMode(state.host) === "fast";
      if (!state.seats.length) {
        state.stage = "cancelled";
        write(table, null, now);
      } else if (kind === "blackjack") {
        state.deck = shuffledDeck();
        state.dealer = [state.deck.pop(), state.deck.pop()];
        nextPlayer(table, now);
      } else {
        if (kind === "roulette") {
          // Honor double-zero wagers saved before the single-zero wheel went live.
          state.result = spinRoulette(
            state.seats.some((seat) => rouletteWagers(seat).some(({ bet }) => bet === "00")),
          );
        } else {
          state.result =
            kind === "baccarat"
              ? { kind, ...baccaratRound(shuffledDeck(8)) }
              : { kind, outcome: randomCoinSide() };
        }
        if (kind !== "baccarat" || state.fast) {
          settle(table, now);
          return;
        }
        state.stage = "dealing";
        state.dealt = 0;
        state.visible = { player: 0, dealer: 0 };
        state.order = ["player", "dealer", "player", "dealer"];
        if (state.result.player.length === 3) state.order.push("player");
        if (state.result.dealer.length === 3) state.order.push("dealer");
        revealBaccaratCard(table, now);
      }
      return;
    }
    if (state.stage === "dealing") {
      if (kind === "blackjack") {
        while (state.dealer.length < 2) state.dealer.push(blackjackDeck(state).pop());
        nextPlayer(table, now);
      } else revealBaccaratCard(table, now);
      return;
    }
    if (state.stage === "splitDeal") {
      const split = state.splitDeal;
      const limit = state.turnExpiresAt <= now ? split.cards.length : split.index + 1;
      revealSplitCards(state, limit);
      if (split.index === split.cards.length) {
        delete state.splitDeal;
        nextPlayer(table, now);
      } else {
        write(table, Math.min(after(now, blackjackSplitInterval), state.turnExpiresAt ?? Infinity));
      }
      return;
    }
    if (state.stage === "turn") {
      if (state.solo) state.expired = true;
      for (const hand of state.seats[state.turn.seat].hands) hand.done = true;
      nextPlayer(table, now);
      return;
    }
    if (!state.dealerShown) {
      state.dealerShown = true;
      write(table, after(now, dealerInterval));
    } else if (dealerShouldHit(state)) {
      state.dealer.push(blackjackDeck(state).pop());
      write(table, after(now, dealerInterval));
    } else {
      settle(table, now);
    }
  }

  return {
    channelBusy: (channel) => Boolean(activeChannel.get(channel)),
    personalBlackjack: (user) => Boolean(personalBlackjack.get(user)),
    current(channel, kind) {
      const row = kind ? active.get(channel, kind) : activeTable.get(channel);
      return row ? unpack(row) : null;
    },
    openCoinDuel(id, channel, user, game, stake, choice, opponent, now = Date.now()) {
      return perform(id, user, () => {
        if (!isPositiveCoinAmount(stake)) return { error: "Choose a positive coin stake." };
        if (stake > maxWagerCoins) return { error: wagerLimitMessage };
        if (!oppositeDuelBet(game, choice)) return { error: "Choose a valid duel side." };
        if (opponent === user) return { error: "Choose another player for a duel." };
        if (activeChannel.get(channel) || hasOtherGame(channel))
          return { error: "There’s already a game in progress in this channel." };
        if (balance(user) < stake) return { error: "You don’t have enough spendable coins." };
        spendWallet(user, stake);
        const state = { ...initialState(user), game, opponent, seats: [{ user, stake, bet: choice }] };
        open.run(id, channel, "coin-duel", JSON.stringify(state), now + 60_000);
        return { opened: true };
      });
    },
    answerCoinDuel(id, channel, user, accept, tableId, now = Date.now()) {
      return perform(id, user, () => {
        const row = active.get(channel, "coin-duel");
        if (!row || (tableId && row.id !== tableId) || row.next_at <= now)
          return { error: "There’s no open coin duel here." };
        const table = unpack(row);
        const { state } = table;
        if (!accept) {
          if (user !== state.host && user !== state.opponent)
            return { error: "Only the host or invited player can decline." };
          cancel(table, now, true);
          return { declined: true };
        }
        if (user === state.host) return { error: "Another player must accept your duel." };
        if (state.opponent && user !== state.opponent)
          return { error: "This duel is reserved for the invited player." };
        const { stake, bet } = state.seats[0];
        if (stake > maxWagerCoins) return { error: wagerLimitMessage };
        if (balance(user) < stake) return { error: "You don’t have enough spendable coins." };
        spendWallet(user, stake);
        state.seats.push({ user, stake, bet: oppositeDuelBet(state.game, bet) });
        const { result, winner } = rollCoinDuel(state.game, bet);
        state.result = result;
        state.stage = "settled";
        for (const seat of state.seats) {
          const payout = winner === null ? stake : seat.bet === winner ? payoutCoins(stake, 2) : 0;
          seat.change = addCoins(payout, -stake);
          remember(`duel:${table.id}:${seat.user}`, seat.user, {
            ...result, kind: state.game, variant: "duel", bet: seat.bet,
            stake, payout, change: seat.change, balance: credit(seat.user, payout),
          });
        }
        write(table, null, now);
        return { settled: true };
      });
    },
    lastPokerDuel(channel, user) {
      const row = lastDuel.get(channel, user);
      if (!row) return;
      const { host, opponent, ante, betLimit } = JSON.parse(row.state);
      return { opponent: host === user ? opponent : host, ante, betLimit };
    },
    openPoker(id, channel, user, { ante, betLimit, opponent }, now = Date.now()) {
      return perform(id, user, () => {
        if (!isPositiveCoinAmount(ante)) return { error: "Choose a positive coin ante." };
        if (ante > maxWagerCoins || betLimit > maxWagerCoins) return { error: wagerLimitMessage };
        const cap = betLimit ?? Math.min(payoutCoins(ante, 10), maxWagerCoins);
        if (!isPositiveCoinAmount(cap) || cap < ante)
          return { error: "Choose a coin bet cap at least as large as the ante." };
        if (opponent === user) return { error: "Choose another player for a duel." };
        if (activeChannel.get(channel) || hasOtherGame(channel))
          return { error: "There’s already a game in progress in this channel." };
        if (balance(user) < ante) return { error: "You don’t have enough coins for the ante." };
        spendWallet(user, ante);
        const state = { ...initialState(user), ante, betLimit: cap, opponent };
        state.seats.push({ user, stake: ante });
        open.run(id, channel, "poker", JSON.stringify(state), now + holdemTimeout);
        return { opened: true };
      });
    },
    joinPoker(id, channel, user, tableId, now = Date.now()) {
      return perform(id, user, () => {
        const row = active.get(channel, "poker");
        if (!row || (tableId && row.id !== tableId) || row.next_at <= now)
          return { error: "There’s no open poker lobby here." };
        const table = unpack(row);
        const { state } = table;
        if (state.stage !== "lobby") return { error: "This hand has already started." };
        if (state.seats.some((seat) => seat.user === user))
          return { error: "You’re already seated." };
        if (state.opponent && state.opponent !== user)
          return { error: "This seat is reserved for the invited player." };
        if (state.seats.length >= holdemSeatLimit) return { error: "This table is full." };
        if (state.ante > maxWagerCoins) return { error: wagerLimitMessage };
        if (balance(user) < state.ante)
          return { error: "You don’t have enough coins for the ante." };
        spendWallet(user, state.ante);
        state.seats.push({ user, stake: state.ante });
        if (state.opponent) {
          finishPokerTurn(table, dealHoldem(state, balance), now);
          return { joined: true, started: true, settled: state.stage === "settled" };
        }
        write(table, row.next_at);
        return { joined: true };
      });
    },
    actPoker(id, channel, user, action, amount, expected, now = Date.now()) {
      if (!holdemMoves.has(action) && !Object.hasOwn(holdemWagerLabels, action))
        throw new RangeError("Unknown poker move.");
      return perform(id, user, () => {
        const row = active.get(channel, "poker");
        if (!row) return { error: "There’s no active poker hand here." };
        if (expected && (row.id !== expected.id || row.revision !== expected.revision))
          return { error: "The table has moved on. Use its latest controls." };
        const table = unpack(row);
        const { state } = table;
        if (
          state.stage !== "betting" ||
          state.seats[state.turn].user !== user ||
          row.next_at <= now
        )
          return { error: "It isn’t your turn at this table." };
        return playPoker(table, action, amount, now);
      });
    },
    join(
      id,
      channel,
      user,
      kind,
      requested,
      bet,
      now = Date.now(),
      { solo = false, tableId, confirmation } = {},
    ) {
      if (!types.has(kind)) throw new RangeError("Unknown group game.");
      if (requested !== undefined) {
        validateStake(requested);
        if (kind !== "blackjack" && !validBet(kind, bet)) throw new RangeError("Invalid bet.");
      }
      return perform(id, user, () => {
        const row = active.get(channel, kind);
        if (tableId && row?.id !== tableId)
          return { error: "That table has closed. Enter your bet again." };
        if (confirmation && (row?.id ?? null) !== confirmation.tableId)
          return { error: "The table has changed. Enter your bet again." };
        if ((!row || solo) && (activeChannel.get(channel) || hasOtherGame(channel))) {
          return { error: "There’s already a game in progress in this channel." };
        }
        if (
          solo && kind === "blackjack" &&
          (hasPersonalHand(user, now) || personalBlackjack.get(user))
        ) {
          return { error: "Finish your open hand first." };
        }
        const table = row
          ? unpack(row)
          : { id, channel_id: channel, kind, state: initialState(user) };
        const { state } = table;
        if (solo) state.solo = true;
        if (row && (state.stage !== "lobby" || row.next_at <= now))
          return { error: "This table is already playing." };
        const seat =
          kind === "blackjack" ? undefined : state.seats.find((entry) => entry.user === user);
        if (seat && kind !== "roulette") return { error: "You’re already seated at this table." };
        if (!seat && state.seats.length >= seatLimit) return { error: "This table is full." };
        const entry = kind === "blackjack" ? (requested ?? state.defaultStake) : requested;
        if (entry === undefined) {
          if (row) return { error: "Choose an amount to join the open table." };
          open.run(id, channel, kind, JSON.stringify(state), now + joinTime);
          return { opened: true, stake: 0 };
        }
        const funds = balance(user);
        const stake = entry === "all" ? (confirmation?.stake ?? funds) : entry;
        const alreadyStaked = kind === "blackjack"
          ? blackjackPlayerStake(state.seats, user)
          : (seat?.stake ?? 0);
        if (addCoins(alreadyStaked, stake) > maxWagerCoins) return { error: wagerLimitMessage };
        if (stake <= 0 || stake > funds) return { error: "You don’t have enough spendable coins." };
        if (kind === "baccarat" && !baccaratWagerFits(bet, stake, funds))
          return { error: "Choose a smaller Perfect Pair wager." };
        if (entry === "all" && !confirmation && stake > ALL_IN_CONFIRMATION_THRESHOLD)
          return { confirmation: { stake, tableId: row?.id ?? null } };
        spendWallet(user, stake);
        if (seat) {
          const wagers = rouletteWagers(seat);
          const existing = wagers.find((wager) => wager.bet === bet);
          if (existing) existing.stake = addCoins(existing.stake, stake);
          else wagers.push({ bet, stake });
          seat.wagers = wagers;
          seat.stake = addCoins(seat.stake, stake);
        } else {
          state.seats.push({
            user,
            stake,
            bet,
            hands: [{ cards: [], stake, done: false }],
          });
        }
        if (kind === "blackjack" && state.defaultStake === undefined && entry !== "all") {
          state.defaultStake = stake;
        }
        if (!row) {
          open.run(id, channel, kind, JSON.stringify(state), now + joinTime);
          if (solo) progress(table, now);
        } else write(table, row.next_at);
        return { opened: !row, stake, ...(seat ? { added: true } : {}) };
      });
    },
    stop(id, channel, user, kind, now = Date.now(), tableId) {
      return perform(id, user, () => {
        const row = kind ? active.get(channel, kind) : activeTable.get(channel);
        if (!row || (tableId && row.id !== tableId)) return { error: "There’s no matching table to end." };
        const table = unpack(row);
        const { state } = table;
        if (state.host !== user) {
          return { error: "Only the table host can end this game." };
        }
        if (state.stage === "lobby") {
          cancel(table, now, true);
        } else if (table.kind === "poker") {
          if (state.stage === "runout") return { error: "The remaining cards are being dealt." };
          return { error: "The hand has started. Use `.poker fold` on your turn." };
        } else if (table.kind === "blackjack") {
          standBlackjackTable(table, now);
        } else {
          settle(table, now);
        }
        return { ended: true };
      });
    },
    finishBaccaratReveal(id, channel, user, now = Date.now()) {
      return perform(id, user, () => {
        const row = active.get(channel, "baccarat");
        if (!row) return { finished: false };
        const table = unpack(row);
        if (table.state.host !== user || table.state.stage !== "dealing")
          return { finished: false };
        settle(table, now);
        return { finished: true };
      });
    },
    canStart(channel, user, kind) {
      const row = kind ? active.get(channel, kind) : activeTable.get(channel);
      if (!row || row.kind === "coin-duel") return false;
      const { state } = unpack(row);
      if (state.stage !== "lobby") return false;
      if (row.kind === "poker") return state.seats.length >= 2 && state.host === user;
      return state.seats.length > 0 && canStart(state, user);
    },
    start(id, channel, user, kind, now = Date.now(), tableId) {
      return perform(id, user, () => {
        const row = kind ? active.get(channel, kind) : activeTable.get(channel);
        if (!row || (tableId && row.id !== tableId))
          return { error: "There’s no open lobby for this game." };
        if (row.kind === "coin-duel") return { error: "The challenger must accept the duel." };
        const table = unpack(row);
        const { state } = table;
        if (state.stage !== "lobby") return { error: "This table is already playing." };
        if (table.kind === "poker") {
          if (state.host !== user) return { error: "Only the host can deal early." };
          if (state.seats.length < 2) return { error: "At least two players are needed to deal." };
          finishPokerTurn(table, dealHoldem(state, balance), now);
          return { started: true, settled: state.stage === "settled" };
        }
        if (!canStart(state, user))
          return { error: "Only the host or a seated player can start this game." };
        if (!state.seats.length)
          return { error: "At least one player needs to place a bet first." };
        progress(table, now);
        return { started: true };
      });
    },
    act(id, channel, user, action, now = Date.now()) {
      if (!["hit", "stand", "double", "split"].includes(action))
        throw new RangeError("Invalid blackjack move.");
      return perform(id, user, () => {
        const row = active.get(channel, "blackjack");
        if (!row) return { error: "There’s no group blackjack table here." };
        const table = unpack(row);
        const { state } = table;
        const seat = state.seats[state.turn?.seat];
        if (state.stage !== "turn" || seat?.user !== user || row.next_at <= now) {
          return { error: "It isn’t your turn at this table." };
        }
        const hand = seat.hands[state.turn.hand];
        const funds = balance(user);
        const totalStake = blackjackPlayerStake(state.seats, user);
        if ((action === "split" || action === "double") && addCoins(totalStake, hand.stake) > maxWagerCoins)
          return { error: wagerLimitMessage };
        if (!blackjackMoves(hand.cards, hand.stake, funds, seat.hands.length === 1, totalStake).includes(action)) {
          return {
            error:
              action === "split"
                ? "You can split one matching pair per round if you can cover the second bet."
                : "You can double on two cards if you can cover the additional bet.",
          };
        }
        state.turnExpiresAt ??= row.next_at;
        if (action === "split") {
          spendWallet(user, hand.stake);
          seat.hands = splitBlackjackCards(hand.cards, blackjackDeck(state, 2), hand.stake);
          if (state.fast) {
            nextPlayer(table, now);
            return { played: action };
          }
          state.splitDeal = {
            seat: state.turn.seat,
            index: 0,
            cards: seat.hands.map((part) => part.cards.pop()),
          };
          state.stage = "splitDeal";
          write(table, Math.min(after(now, blackjackSplitInterval), state.turnExpiresAt));
          return { played: action };
        } else {
          if (action === "double") {
            spendWallet(user, hand.stake);
            hand.stake = payoutCoins(hand.stake, 2);
          }
          if (action !== "stand") hand.cards.push(blackjackDeck(state).pop());
          hand.done = action !== "hit" || blackjackTotal(hand.cards) >= 21;
        }
        nextPlayer(table, now);
        return { played: action };
      });
    },
    dueIds: (now) => due.all(now).map(({ id }) => id),
    advance(now = Date.now(), tableId) {
      const tables = tableId ? [{ id: tableId }] : due.all(now);
      for (const { id } of tables)
        transaction(() => {
          const row = findDue.get(id, now);
          if (!row) return;
          const table = unpack(row);
          // Give Discord time to show each dealer frame before revealing another card.
          if (
            table.kind === "blackjack" &&
            !table.state.solo &&
            table.state.stage === "dealer" &&
            table.message_id &&
            table.published < table.revision &&
            now < table.next_at + dealerPublishGrace
          ) {
            return;
          }
          progress(table, now);
        });
    },
    pending: () => pending.all().map(unpack),
    markPublished: (id, messageId, revision, seat = null) => ack.run(messageId, seat, revision, id),
  };
}
