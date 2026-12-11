import { positionAtPly } from "./elo-replay.js";
import { handleEloCommand } from "./guess-the-elo.js";
import { handleMoveCommand, moveSyntax } from "./guess-the-move.js";
import { handleTheoryCommand, parseTheoryEstimate, startTheoryRound } from "./guess-the-theory.js";
import { handleTheoryGroup, publishTheoryGroup } from "./guess-the-theory-group.js";
import { guessMove } from "./move-quiz-positions.js";
import { moveRoundActive, theoryWarningMs } from "./move-rounds.js";

const pendingChannels = new Map();
const theoryStarts = new Map();
const titles = {
  gte: "Guess the Elo",
  gtm: "Guess the Move",
  gtt: "Guess the Theory",
  gttg: "Guess the Theory group",
};
const moveHandlers = { gtm: handleMoveCommand, gtt: handleTheoryCommand, gttg: handleTheoryGroup };

export function activeQuiz(games, channel) {
  const elo = games.eloRounds.current(channel);
  if (elo && !elo.announced && elo.expires_at > Date.now()) return "gte";
  const move = games.moveRounds.current(channel);
  return moveRoundActive(move) ? (move.kind ?? "gtm") : null;
}

function activeQuizNotice(active) {
  return `${titles[active]} is active here. Use \`.stop\` to end it.`;
}

function withQuizLock(channel, work, release) {
  const pending = Promise.resolve()
    .then(work)
    .finally(() => {
      pendingChannels.delete(channel);
      release?.();
    });
  pendingChannels.set(channel, pending);
  return pending;
}

export function isTheoryStart(command, args) {
  if (command !== "gtt" && command !== "gttg") return false;
  const action = args[0]?.toLowerCase();
  if (["stop", "end", "c", "continue"].includes(action)) return false;
  const isMoveGuess =
    moveSyntax.test(args[0]) &&
    (args.length === 1 || (args.length === 2 && parseTheoryEstimate(args[1]) !== null));
  return command === "gttg" || !isMoveGuess;
}

function startLatestTheory(games, message, command, args, reply, links) {
  const channel = message.channelId;
  const previous = theoryStarts.get(channel) ?? pendingChannels.get(channel);
  const release = games.holdQuizChannel?.(channel);
  const pending = (async () => {
    const isCurrent = () => theoryStarts.get(channel) === pending;
    try {
      await previous?.catch(() => {});
      if (!isCurrent()) return;
      const active = activeQuiz(games, channel);
      if (active === "gte" || active === "gtm") return reply(message, activeQuizNotice(active));
      const previousRound = games.moveRounds.current(channel);
      if (previousRound?.event === message.id) return;
      return await startTheoryRound(games.moveRounds, message, args, reply, {
        links,
        previousRound,
        group: command === "gttg",
        isCurrent,
      });
    } catch (error) {
      if (isCurrent()) throw error;
    } finally {
      if (isCurrent()) theoryStarts.delete(channel);
      release?.();
    }
  })();
  theoryStarts.set(channel, pending);
  return pending;
}

export function bareMoveGuess(games, { channelId, content, author }) {
  const args = content.trim().split(/\s+/);
  const [move, estimate] = args;
  if (!moveSyntax.test(move) || pendingChannels.has(channelId) || theoryStarts.has(channelId))
    return null;
  const round = games.moveRounds.current(channelId);
  if (!moveRoundActive(round) || round.revealed) return null;
  if (round.expiresAt <= Date.now()) return null;
  if (
    args.length !== 1 &&
    (args.length !== 2 ||
      (round.kind !== "gtt" && round.kind !== "gttg") ||
      parseTheoryEstimate(estimate) === null)
  )
    return null;
  if (round.kind === "gttg" && Object.hasOwn(round.guesses, author?.id)) return null;
  const { position } = positionAtPly(round.game, round.ply);
  return guessMove(position, move) ? args.join(" ") : null;
}

export async function publishDueTheoryRound(rounds, channelId, getChannel) {
  if (pendingChannels.has(channelId) || theoryStarts.has(channelId)) return;
  const candidate = rounds.current(channelId);
  const remaining = candidate?.expiresAt - Date.now();
  if (candidate?.kind === "gttg" && remaining > 0) {
    if (!moveRoundActive(candidate) || candidate.warningSent || remaining > theoryWarningMs) return;
    const channel = await getChannel(channelId);
    const current = rounds.current(channelId);
    const seconds = Math.ceil((current?.expiresAt - Date.now()) / 1000);
    if (
      !moveRoundActive(current) ||
      current.roundId !== candidate.roundId ||
      current.warningSent ||
      !(seconds > 0)
    )
      return;
    await channel.send({
      content: `**${seconds} second${seconds === 1 ? "" : "s"} left** to guess.`,
      nonce: `tw${current.roundId}`,
      enforceNonce: true,
    });
    rounds.markTheoryWarning(channelId, current.roundId);
    return;
  }
  return withQuizLock(channelId, async () => {
    const round = rounds.current(channelId);
    if (
      !moveRoundActive(round) ||
      !Number.isFinite(round.expiresAt) ||
      round.expiresAt > Date.now()
    )
      return;
    if (round.kind === "gtt" && round.revealed) return;
    const channel = await getChannel(channelId);
    if (round.kind === "gttg") {
      await publishTheoryGroup(rounds, channel, round);
    } else if (round.kind === "gtt") {
      await channel.send({
        content: "Guess the Theory ended after 1 minute without a guess.",
        nonce: `te${round.event}`,
        enforceNonce: true,
      });
      rounds.save(channelId, { ...round, stopped: true });
    }
  });
}

export async function handleQuizCommand(
  { games, links, onEloStop },
  message,
  command,
  args,
  reply,
) {
  const channel = message.channelId;
  if (games.nonQuizChannelBusy?.(channel)) {
    return reply(message, "There’s already a game in progress in this channel.");
  }
  if (isTheoryStart(command, args)) {
    return startLatestTheory(games, message, command, args, reply, links);
  }
  if (pendingChannels.has(channel) || theoryStarts.has(channel)) {
    return reply(message, "The quiz is updating. Try again in a moment.");
  }

  return withQuizLock(channel, async () => {
    const active = activeQuiz(games, channel);
    if (command === "gc") {
      if (active === "gttg")
        return reply(message, "The group advances automatically when the timer ends.");
      if (args.length) return reply(message, "Use `.gc` to continue.");
      if (!moveHandlers[active]) {
        return reply(message, "No move quiz to continue. Start with `.gtm` or `.gtt`.");
      }
      return moveHandlers[active](games.moveRounds, message, ["c"], reply, { links });
    }
    const eloCommand = active === "gte" && ["gteg", "join", "start"].includes(command);
    if (active && command !== active && command !== "guess" && !eloCommand) {
      return reply(message, activeQuizNotice(active));
    }
    const target = command === "guess" ? active : command;
    if (moveHandlers[target]) {
      return moveHandlers[target](games.moveRounds, message, args, reply, {
        links,
        guessOnly: command === "guess",
      });
    }
    return handleEloCommand(games.eloRounds, message, command, args, reply, {
      links,
      onStop: onEloStop,
    });
  }, games.holdQuizChannel?.(channel));
}
