import {
  baccaratPayout,
  blackjackNatural,
  blackjackPayout,
  blackjackTotal,
  blackjackMoves,
  coinFlipPayout,
  roulettePayout,
  rouletteWagers,
  shuffledDeck,
  singleRound,
  splitBlackjackCards,
} from "./casino-rules.js";

const joinTime = (kind) => (kind === "blackjack" ? 30_000 : 20_000);
const baccaratCardInterval = 2_000;
const blackjackSplitInterval = 3_000;
const dealerInterval = 1_000;
const turnTime = 30_000;
const seatLimit = 6;
const types = new Set(["blackjack", "betflip", "roulette", "baccarat"]);
const initialState = (host) => ({ stage: "lobby", host, seats: [], dealer: [] });
const canStart = (state, user) =>
  state.host === user || state.seats.some((seat) => seat.user === user);
const after = (now, delay) => now + delay;

export function createGroupGames(
  db,
  {
    transaction,
    balance,
    saveBalance,
    spendWallet,
    restoreEligible,
    remember,
    validateStake,
    validBet,
    hasSolo,
    maxAllIn,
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
  const activeTable = db.prepare(
    "SELECT * FROM group_game_tables WHERE channel_id = ? AND closed_at IS NULL LIMIT 1",
  );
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
      saveAction.run(id, user, JSON.stringify(result));
      return result;
    });
  }

  function write(table, nextAt, closedAt = null) {
    save.run(JSON.stringify(table.state), nextAt, closedAt, table.id);
  }

  function settle(table, now) {
    const { state, kind } = table;
    state.stage = "settled";
    state.seats.forEach((seat, index) => {
      let round;
      let stake = seat.stake;
      if (kind === "blackjack") {
        const hands = seat.hands.map((hand) => ({
          ...hand,
          ...blackjackPayout(hand.cards, state.dealer, hand.stake, !hand.split),
        }));
        stake = hands.reduce((sum, hand) => sum + hand.stake, 0);
        const payout = hands.reduce((sum, hand) => sum + hand.payout, 0);
        round = {
          kind,
          player: hands[0].cards,
          dealer: state.dealer,
          payout,
          outcome: hands.length === 1 ? hands[0].outcome : "Split hands settled",
          ...(hands.length > 1 ? { splitHands: hands } : {}),
        };
        seat.hands = hands;
      } else if (kind === "roulette") {
        const result = state.result;
        const wagers = rouletteWagers(seat);
        const payout = wagers.reduce(
          (sum, { bet, stake }) => sum + roulettePayout(result.number, bet, stake),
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
            : baccaratPayout(result.outcome, seat.bet, stake);
        round = { ...result, payout, bet: seat.bet };
      }
      const change = round.payout - stake;
      const next = balance(seat.user) + round.payout;
      if (!Number.isSafeInteger(next))
        throw new RangeError("Game payout exceeds the supported balance.");
      saveBalance(seat.user, next);
      const receipt = remember(
        state.solo ? table.id : `group:${table.id}:${seat.user}`,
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
      while (hand.cards.length < 2) hand.cards.push(state.deck.pop());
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
    state.stage = "dealer";
    state.turn = null;
    delete state.turnExpiresAt;
    if (state.fast) {
      state.dealerShown = true;
      while (dealerShouldHit(state)) state.dealer.push(state.deck.pop());
      settle(table, now);
      return;
    }
    write(table, after(now, dealerInterval));
  }

  function dealerShouldHit(state) {
    return (
      blackjackTotal(state.dealer) < 17 &&
      state.seats.some((seat) => seat.hands.some((hand) => blackjackTotal(hand.cards) <= 21))
    );
  }

  function revealBaccaratCard(table, now) {
    const { state } = table;
    const hand = state.order[state.dealt];
    state.visible[hand]++;
    state.dealt++;
    if (state.dealt === state.order.length) settle(table, now);
    else write(table, after(now, baccaratCardInterval));
  }

  function revealSplitCards(state, limit) {
    const split = state.splitDeal;
    const { hands } = state.seats[split.seat];
    while (split.index < limit) {
      hands[split.index].cards.push(split.cards[split.index]);
      split.index++;
    }
  }

  function finishBlackjackTable(table, now) {
    const { state } = table;
    if (state.splitDeal) {
      revealSplitCards(state, state.splitDeal.cards.length);
      delete state.splitDeal;
    }
    while (state.dealer.length < 2) state.dealer.push(state.deck.pop());
    for (const { hands } of state.seats) {
      for (const hand of hands) {
        while (hand.cards.length < 2) hand.cards.push(state.deck.pop());
        hand.done = true;
      }
    }
    while (dealerShouldHit(state)) state.dealer.push(state.deck.pop());
    state.turn = null;
    state.focusSeat = state.seats.length - 1;
    state.dealerShown = true;
    settle(table, now);
  }

  function progress(table, now) {
    const { state, kind } = table;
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
        state.result = singleRound(kind, 1, state.seats[0].bet);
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
        while (state.dealer.length < 2) state.dealer.push(state.deck.pop());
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
      for (const hand of state.seats[state.turn.seat].hands) hand.done = true;
      nextPlayer(table, now);
      return;
    }
    if (!state.dealerShown) {
      state.dealerShown = true;
      write(table, after(now, dealerInterval));
    } else if (dealerShouldHit(state)) {
      state.dealer.push(state.deck.pop());
      write(table, after(now, dealerInterval));
    } else {
      settle(table, now);
    }
  }

  return {
    channelBusy: (channel) => Boolean(activeChannel.get(channel)),
    current(channel, kind) {
      const row = kind ? active.get(channel, kind) : activeTable.get(channel);
      return row ? unpack(row) : null;
    },
    join(id, channel, user, kind, requested, bet, now = Date.now(), { solo = false } = {}) {
      if (!types.has(kind)) throw new RangeError("Unknown group game.");
      if (requested !== undefined) {
        validateStake(requested);
        if (kind !== "blackjack" && !validBet(kind, bet)) throw new RangeError("Invalid bet.");
      }
      return perform(id, user, () => {
        const row = active.get(channel, kind);
        if ((!row || solo) && (activeChannel.get(channel) || hasSolo(channel))) {
          return { error: "There’s already a game in progress in this channel." };
        }
        const table = row
          ? unpack(row)
          : { id, channel_id: channel, kind, state: initialState(user) };
        const { state } = table;
        if (solo) state.solo = true;
        if (row && (state.stage !== "lobby" || row.next_at <= now))
          return { error: "This table is already playing." };
        const seat = state.seats.find((entry) => entry.user === user);
        if (seat && kind !== "roulette") return { error: "You’re already seated at this table." };
        if (!seat && state.seats.length >= seatLimit) return { error: "This table is full." };
        const entry = kind === "blackjack" ? (requested ?? state.defaultStake) : requested;
        if (entry === undefined) {
          if (row) return { error: "Choose an amount to join the open table." };
          open.run(id, channel, kind, JSON.stringify(state), now + joinTime(kind));
          return { opened: true, stake: 0 };
        }
        const funds = balance(user);
        const stake = entry === "all" ? funds : entry;
        if (stake < 1 || stake > funds) return { error: "You don’t have enough spendable coins." };
        if (stake > maxAllIn) return { error: "This balance is too large to wager all at once." };
        if (seat && seat.stake + stake > maxAllIn)
          return { error: "The combined bet is too large for one spin." };
        const eligibleStake = spendWallet(user, stake);
        if (seat) {
          seat.eligibleStake = (seat.eligibleStake ?? 0) + eligibleStake;
          const wagers = rouletteWagers(seat);
          const existing = wagers.find((wager) => wager.bet === bet);
          if (existing) existing.stake += stake;
          else wagers.push({ bet, stake });
          seat.wagers = wagers;
          seat.stake += stake;
        } else {
          state.seats.push({
            user,
            stake,
            eligibleStake,
            bet,
            hands: [{ cards: [], stake, done: false }],
          });
        }
        if (kind === "blackjack" && state.defaultStake === undefined && entry !== "all") {
          state.defaultStake = stake;
        }
        if (!row) {
          open.run(id, channel, kind, JSON.stringify(state), now + joinTime(kind));
          if (solo) progress(table, now);
        } else write(table, row.next_at);
        return { opened: !row, stake, ...(seat ? { added: true } : {}) };
      });
    },
    stop(id, channel, user, kind, isSeaside, now = Date.now()) {
      return perform(id, user, () => {
        const row = kind ? active.get(channel, kind) : activeTable.get(channel);
        if (!row) return { error: "There’s no matching table to end." };
        const table = unpack(row);
        const { state } = table;
        if (state.host !== user && !isSeaside) {
          return { error: "Only the table host or Seaside can end this game." };
        }
        if (state.stage === "lobby") {
          for (const { user: player, stake, eligibleStake } of state.seats) {
            const refunded = balance(player) + stake;
            if (!Number.isSafeInteger(refunded))
              throw new RangeError("Refund exceeds the supported balance.");
            saveBalance(player, refunded);
            restoreEligible(player, eligibleStake ?? 0);
          }
          state.stage = "cancelled";
          state.stopped = true;
          write(table, null, now);
        } else if (table.kind === "blackjack") {
          finishBlackjackTable(table, now);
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
      const row = active.get(channel, kind);
      if (!row) return false;
      const { state } = unpack(row);
      return state.stage === "lobby" && state.seats.length > 0 && canStart(state, user);
    },
    start(id, channel, user, kind, now = Date.now()) {
      return perform(id, user, () => {
        const row = active.get(channel, kind);
        if (!row) return { error: "There’s no open lobby for this game." };
        const table = unpack(row);
        const { state } = table;
        if (state.stage !== "lobby") return { error: "This table is already playing." };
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
        if (
          !blackjackMoves(hand.cards, hand.stake, funds, seat.hands.length === 1).includes(action)
        ) {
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
          seat.hands = splitBlackjackCards(hand.cards, state.deck, hand.stake);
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
            hand.stake *= 2;
          }
          if (action !== "stand") hand.cards.push(state.deck.pop());
          hand.done = action !== "hit" || blackjackTotal(hand.cards) >= 21;
        }
        nextPlayer(table, now);
        return { played: action };
      });
    },
    advance(now = Date.now()) {
      if (!due.get(now)) return;
      for (const { id } of due.all(now))
        transaction(() => {
          const row = findDue.get(id, now);
          if (row) progress(unpack(row), now);
        });
    },
    pending: () => pending.all().map(unpack),
    markPublished: (id, messageId, revision, seat = null) => ack.run(messageId, seat, revision, id),
  };
}
