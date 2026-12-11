import { randomInt } from "node:crypto";
import { makeFen } from "chessops/fen";

import { modeLabels } from "../../../src/constants/matches.ts";
import { atomicDbPositionUrl } from "../../../shared/domain/chess/atomicDbPositionUrl.ts";
import { site } from "../../atomic-puzzles.js";
import { archiveGameUrl, archivePlayers, sampleEloGames } from "./elo-archive.js";
import { positionAtPly } from "./elo-replay.js";
import { showQuizBoard, stopMoveQuiz } from "./guess-the-move.js";
import { moveRoundActive } from "./move-rounds.js";
import { parseEloRoundOptions, resolveQuizFilters } from "./quiz-options.js";
import {
  candidatesFor,
  chooseQuizPosition,
  extendedMoveRankings,
  guessMove,
  lookupAtomicDbKey,
  nextSameSideCandidates,
} from "./move-quiz-positions.js";

const title = "Guess the Theory";
export const theoryGuessUsage =
  "Guess with `Nf3` or `Nf3 12.3`. Eval estimates are optional and use White’s point of view.";

export function parseTheoryEstimate(input) {
  const value = input?.replace(/^−/, "-");
  if (!value || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null;
  const estimate = Number(value);
  return Number.isFinite(estimate) ? estimate : null;
}

export function parseTheoryGuess(position, args) {
  const [input, rawEstimate] = args;
  if (args.length > 2) return null;
  const estimate = rawEstimate === undefined ? undefined : parseTheoryEstimate(rawEstimate);
  const san = guessMove(position, input);
  return san && estimate !== null ? { san, estimate } : null;
}
const startUsage =
  "Use `.gtt [opening] [white|black] [mode or clock] [-p player] [-y year] [-t tournament year]`.";
const openingCoveragePlies = 8;
const soloDuration = 60_000;

function drawRandom(pool, count) {
  return Array.from(
    { length: Math.min(pool.length, count) },
    () => pool.splice(randomInt(pool.length), 1)[0],
  );
}

function startCandidates(games, { opening, side }, previousTurn) {
  const candidates = drawRandom([...games], 4).flatMap((game) => {
    const first = opening?.moves.length ?? Math.min(6, game.moves.length - 1);
    const last = game.moves.length - 1;
    if (first > last) return [];
    const start = candidatesFor(game, [first])[0];
    if (!start) return [];
    const offset = side && start.position.turn !== side ? 1 : 0;
    const step = side ? 2 : 1;
    const openingPlies = [];
    const early = [];
    const later = [];
    for (let ply = first + offset; ply <= last; ply += step) {
      if (ply <= openingCoveragePlies) openingPlies.push(ply);
      else if (ply <= first + 24) early.push(ply);
      else later.push(ply);
    }
    const plies = [...openingPlies, ...drawRandom(early, 4), ...drawRandom(later, 3)];
    return candidatesFor(game, drawRandom(plies, plies.length));
  });
  if (side) return candidates;
  const preferredTurn = previousTurn
    ? previousTurn === "white"
      ? "black"
      : "white"
    : randomInt(2)
      ? "black"
      : "white";
  return candidates.sort(
    (a, b) => Number(b.position.turn === preferredTurn) - Number(a.position.turn === preferredTurn),
  );
}

export function theoryHistory(position, previousRound) {
  return {
    recentPositions: [
      ...new Set([position.positionKey, ...(previousRound?.recentPositions ?? [])]),
    ].slice(0, 32),
    recentGameIds: [
      ...new Set([position.game.game_id, ...(previousRound?.recentGameIds ?? [])]),
    ].slice(0, 16),
  };
}

export async function showTheoryPosition(message, round, reply) {
  const { game, ply, source } = round;
  const replay = positionAtPly(game, ply);
  const [white, black] = archivePlayers(game);
  const players = white.name && black.name ? { white, black } : undefined;
  const playerName = (name) => `\`${name.replaceAll("\`", "'")}\``;
  return showQuizBoard(message, reply, {
    title: round.duration ? "Guess the Theory · Group" : title,
    imageName: "guess-the-theory.png",
    replay,
    players,
    lines: [
      `${modeLabels[game.mode] ?? "Atomic"} · ${game.time_control} · ${source}`,
      ...(players
        ? [`**White** ${playerName(white.name)} · **Black** ${playerName(black.name)}`]
        : []),
      `**${round.duration ? `${round.duration / 1000}s` : "1 minute"}** to guess · ${theoryGuessUsage}`,
    ],
  });
}

export async function startTheoryRound(
  rounds,
  message,
  args,
  sendReply,
  { links, previousRound, group, isCurrent },
) {
  const reply = (...args) => (isCurrent() ? sendReply(...args) : undefined);
  const options = parseEloRoundOptions(
    args.map((word) => word.toLowerCase()),
    { timed: group, theory: true, theoryGroup: group },
  );
  if (!options) {
    return reply(message, group ? "Use `.gttg [filters] [-t seconds]`." : startUsage);
  }
  const filters = await resolveQuizFilters(options, message, links);
  if (!isCurrent()) return;
  if (filters.error) return reply(message, filters.error);
  const games = await sampleEloGames({
    ...filters,
    previousId: previousRound?.game.game_id,
    recentGameIds: previousRound?.recentGameIds,
  });
  if (!isCurrent()) return;
  const candidates = startCandidates(games, filters, previousRound?.turn);
  if (!candidates.length)
    return reply(message, "No playable archive position matched those filters.");
  const position = await chooseQuizPosition(candidates, {
    ranked: true,
    recentPositions: previousRound?.recentPositions,
  });
  if (!isCurrent()) return;
  if (!position)
    return reply(
      message,
      "No fresh position with a verified evaluation above −6 matched those filters.",
    );
  const round = {
    ...position,
    ...theoryHistory(position, previousRound),
    kind: group ? "gttg" : "gtt",
    hostId: message.author.id,
    event: message.id,
    ...(group ? { duration: options.duration, guesses: {} } : {}),
  };
  const sent = await showTheoryPosition(message, round, reply);
  if (!isCurrent()) return;
  round.expiresAt = Date.now() + (round.duration ?? soloDuration);
  if (group) {
    round.roundId = sent?.id ?? message.id;
  }
  rounds.save(message.channelId, round);
  return sent;
}

function ordinal(number) {
  const suffix =
    number % 100 >= 11 && number % 100 <= 13
      ? "th"
      : ({ 1: "st", 2: "nd", 3: "rd" }[number % 10] ?? "th");
  return `${number}${suffix}`;
}

function whiteEvaluation(evaluation, turn) {
  if (turn !== "black" || !evaluation) return evaluation;
  const score = parseTheoryEstimate(evaluation);
  if (score !== null) return score === 0 ? "0.00" : `${score < 0 ? "+" : ""}${(-score).toFixed(2)}`;
  const mate = /^([−-])?#(\d+)$/.exec(evaluation);
  return mate ? `${mate[1] ? "" : "−"}#${mate[2]}` : evaluation;
}

export function theoryMoveRating(moves, guess, extended, { estimate, turn } = {}) {
  const rank = moves.findIndex(({ san }) => san === guess);
  const extendedRank = rank < 0 ? extended.findIndex(({ san }) => san === guess) : -1;
  const evaluation = whiteEvaluation(
    rank >= 0 ? moves[rank].evaluation : extended[extendedRank]?.evaluation,
    turn,
  );
  const rating =
    rank >= 0
      ? `${ordinal(rank + 1)} best`
      : extendedRank >= 0
        ? `${ordinal(extendedRank + 1)} best · \`${evaluation}\``
        : moves.length === 5
          ? "outside the top 5"
          : "outside the ranked moves";

  if (estimate === undefined) return rating;
  const actual = parseTheoryEstimate(evaluation);
  const formatted = `${estimate > 0 ? "+" : ""}${estimate}`;
  const comparison =
    actual === null
      ? evaluation
        ? " · no numeric eval"
        : " · eval unavailable"
      : ` · off by ${Math.abs(estimate - actual).toFixed(2)}`;
  return `${rating} · eval guess \`${formatted}\`${comparison}`;
}

export async function theoryRankingsForGuesses(round, position, guesses) {
  if (guesses.every((guess) => round.moves.some(({ san }) => san === guess))) return [];
  return extendedMoveRankings(position, round.source).catch(() => []);
}

export async function theoryAnswer(round, position, guess) {
  const side = position.turn === "white" ? "White" : "Black";
  const actual = guessMove(position, round.game.moves[round.ply]);
  const lines = round.moves.map(({ san, evaluation }, index) => {
    const move = san === guess ? `**${san}**` : san;
    return `${index + 1}. ${move} · \`${whiteEvaluation(evaluation, position.turn)}\``;
  });
  const atomicDbKey =
    round.atomicDbKey ??
    (round.source === "AtomicDB" ? await lookupAtomicDbKey(position) : undefined);
  const link =
    round.source === "Atomic Stockfish"
      ? `[View position on Atomic Puzzles](<${site}/analysis/${makeFen(position.toSetup()).replaceAll(" ", "_")}>)`
      : atomicDbKey
        ? `[View position on AtomicDB](<${atomicDbPositionUrl(atomicDbKey)}>)`
        : null;
  const played = actual ? `In the game, ${side} played **${actual}**.` : null;
  return {
    evaluations: [`**Evals for ${side}${side === "Black" ? " · White POV" : ""}**`, ...lines].join(
      "\n",
    ),
    link,
    played,
  };
}

export async function handleTheoryCommand(
  rounds,
  message,
  args,
  reply,
  { links, guessOnly = false } = {},
) {
  const channel = message.channelId;
  const saved = rounds.current(channel);
  const current = saved?.kind === "gtt" ? saved : undefined;
  if (current?.event === message.id) return;
  const active = moveRoundActive(current);
  const input = args[0] ?? "";
  const action = input.toLowerCase();
  const continuing = !guessOnly && ["c", "continue"].includes(action);

  if (!guessOnly && ["stop", "end"].includes(action)) {
    return stopMoveQuiz(rounds, current, message, args, reply, { command: "gtt", title });
  }

  if (!active) return reply(message, "Use `.gtt` to start a game.");
  if (!current.revealed && current.expiresAt <= Date.now())
    return reply(message, "Time is up. Use `.gtt` to start a game.");
  if (continuing) {
    return args.length === 1
      ? advanceTheoryRound(rounds, current, message, reply, true)
      : reply(message, "Use `.gc` to continue.");
  }

  if (current.revealed)
    return reply(message, "Already revealed. Use `.gc` to try the next position.");
  const { position } = positionAtPly(current.game, current.ply);
  const guess = parseTheoryGuess(position, args);
  if (!guess) return reply(message, theoryGuessUsage);
  const { san, estimate } = guess;
  const [extended, { evaluations, link, played }] = await Promise.all([
    theoryRankingsForGuesses(current, position, [san]),
    theoryAnswer(current, position, san),
  ]);
  const rating = theoryMoveRating(current.moves, san, extended, { estimate, turn: position.turn });
  const result = [`**${san}** · ${rating} (${current.source})`, evaluations, played, link]
    .filter(Boolean)
    .join("\n\n");
  const sent = await reply(message, result);
  const revealed = { ...current, revealed: true, event: message.id };
  rounds.save(channel, revealed);
  const followUp = message.channel?.send
    ? (_message, content, files, components, embeds) =>
        message.channel.send({
          content,
          files,
          components,
          embeds,
          allowedMentions: { parse: [] },
          nonce: `tn${message.id}`,
          enforceNonce: true,
        })
    : reply;
  await advanceTheoryRound(rounds, revealed, message, followUp, false);
  return sent;
}

async function advanceTheoryRound(rounds, current, message, reply, announceEnd) {
  const channel = message.channelId;
  const { game, ply, hostId } = current;
  const candidates = nextSameSideCandidates(game, ply);
  const next = await chooseQuizPosition(candidates, { ranked: true });
  if (!next) {
    rounds.save(channel, { ...current, stopped: true, event: message.id });
    if (announceEnd || candidates.length) {
      const reason = candidates.length
        ? "The next position doesn’t qualify"
        : "No more turns for this side";
      return reply(
        message,
        `${reason} · [View original](${archiveGameUrl(game)}) · \`.gtt\` for a new game`,
      );
    }
    return;
  }
  const sent = await showTheoryPosition(message, next, reply);
  rounds.save(channel, {
    ...next,
    ...theoryHistory(next, current),
    kind: "gtt",
    hostId,
    expiresAt: Date.now() + soloDuration,
    event: message.id,
  });
  return sent;
}
