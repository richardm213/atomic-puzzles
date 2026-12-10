import { randomInt } from "node:crypto";
import { makeSan } from "chessops/san";
import { AttachmentBuilder } from "discord.js";

import { modeLabels } from "../src/constants/matches.ts";
import {
  archiveGameUrl,
  archivePlayedAt,
  formatArchiveRating,
  archivePlayers,
  gameDateLabel,
  sampleEloGames,
} from "./elo-archive.js";
import { archivedMove, positionAtPly, renderMovePosition } from "./elo-replay.js";
import {
  candidatesFor,
  chooseQuizPosition,
  guessMove,
  nextSameSideCandidates,
} from "./move-quiz-positions.js";
import { moveRoundActive } from "./move-rounds.js";
import { parseEloRoundOptions, resolveQuizFilters } from "./quiz-options.js";
import { canEmbedResult } from "./result-image.js";

export const moveSyntax =
  /^(?:[a-h][1-8][a-h][1-8][nbrq]?|[nbrqk]?[a-h]?[1-8]?[-x]?[a-h][1-8](?:=?[nbrq])?[+#]?|[o0]-[o0](?:-[o0])?[+#]?)$/i;
const startUsage =
  "Use `.gtm [mode or clock] [player] [-y year] [-o opening] [-t tournament year]`.";
const guessUsage = "Guess with `Nf3` or `.gtm Nf3`.";

async function newRound(filters) {
  const candidates = (await sampleEloGames(filters)).slice(0, 5).flatMap((game) => {
    try {
      // Validate the full archived line before starting a round that can be continued.
      positionAtPly(game, game.moves.length);
      const last = game.moves.length - 1;
      const first = filters.opening?.moves.length ?? randomInt(8, Math.min(36, last) + 1);
      const plies = [first, first + 2, first + 4].filter((ply) => ply <= last);
      return candidatesFor(game, plies);
    } catch {
      // Try another archived game if a move cannot be replayed.
      return [];
    }
  });
  return chooseQuizPosition(candidates);
}

async function showPosition(message, round, reply, prefix) {
  const { game, ply } = round;
  const replay = positionAtPly(game, ply);
  const { position } = replay;
  const [white, black] = archivePlayers(game);
  const finished = ply === game.moves.length;
  const lines = [
    `${modeLabels[game.mode] ?? "Atomic"} · ${game.time_control}`,
    prefix,
    finished
      ? `End of game · [View original](${archiveGameUrl(game)})${gameDateLabel(archivePlayedAt(game))} · \`.gtm\` for a new game`
      : `**${position.turn === "white" ? "White" : "Black"} to move** · Move ${position.fullmoves}\n${guessUsage}`,
  ].filter(Boolean);
  return showQuizBoard(message, reply, {
    title: "Guess the Move",
    imageName: "guess-the-move.png",
    replay,
    lines,
    players: { white, black },
    description: `${finished ? "Final Atomic chess position" : `Atomic chess position, ${position.turn} to move`}. White is ${white.name} (${formatArchiveRating(white)}), Black is ${black.name} (${formatArchiveRating(black)}).`,
  });
}

export async function showQuizBoard(
  message,
  reply,
  {
    title,
    imageName,
    replay,
    lines,
    players,
    description = `Atomic chess position, ${replay.position.turn} to move.`,
  },
) {
  const attachment = new AttachmentBuilder(await renderMovePosition(replay, players), {
    name: imageName,
    description,
  });
  if (canEmbedResult(message.channel)) {
    return reply(
      message,
      undefined,
      [attachment],
      [],
      [
        {
          title,
          color: 0x466657,
          description: lines.join("\n"),
          image: { url: `attachment://${imageName}` },
        },
      ],
    );
  }
  return reply(message, [`**${title}**`, ...lines].join("\n"), [attachment]);
}

export function stopMoveQuiz(rounds, current, message, args, reply, { links, command, title }) {
  if (args.length !== 1) return reply(message, `Use \`.${command} stop\`.`);
  if (!moveRoundActive(current)) return reply(message, `There’s no ${title} game to stop.`);
  if (
    current.hostId &&
    message.author.id !== current.hostId &&
    links?.get(message.author.id) !== "seaside_tiramisu"
  ) {
    return reply(message, "Only the game starter or Seaside can stop this game.");
  }
  rounds.save(message.channelId, { ...current, stopped: true, event: message.id });
  return reply(message, `${title} ended.`);
}

export async function handleMoveCommand(
  rounds,
  message,
  args,
  reply,
  { links, guessOnly = false } = {},
) {
  const channel = message.channelId;
  const saved = rounds.current(channel);
  const current = saved?.kind === "gtt" ? undefined : saved;
  if (current?.event === message.id) return;
  const input = args[0] ?? "";
  const action = input.toLowerCase();
  const active = moveRoundActive(current);
  const continuing = !guessOnly && ["c", "continue"].includes(action);

  if (!guessOnly && ["stop", "end"].includes(action)) {
    return stopMoveQuiz(rounds, current, message, args, reply, {
      links,
      command: "gtm",
      title: "Guess the Move",
    });
  }

  if (!guessOnly && !continuing && !(args.length === 1 && moveSyntax.test(input))) {
    const filters = parseEloRoundOptions(
      (action === "new" ? args.slice(1) : args).map((word) => word.toLowerCase()),
      { timed: false },
    );
    if (!filters) return reply(message, startUsage);
    const resolved = await resolveQuizFilters(filters, message, links);
    if (resolved.error) return reply(message, resolved.error);
    const round = await newRound({ ...resolved, previousId: current?.game.game_id });
    if (!round)
      return reply(
        message,
        "No position with a verified evaluation above −6 matched those filters.",
      );
    const sent = await showPosition(message, round, reply);
    rounds.save(channel, { ...round, hostId: message.author.id, event: message.id });
    return sent;
  }

  if (!active) return reply(message, "Use \`.gtm\` to start a game.");
  if (args.length !== 1) return reply(message, guessUsage);
  const { game, ply, revealed } = current;
  const { position, moveTimes } = positionAtPly(game, ply);
  const actual = makeSan(position, archivedMove(position, game.moves[ply]));
  const duration = moveTimes[ply];
  const side = position.turn === "white" ? "White" : "Black";
  const played = `${side} played **${actual}**${duration === null ? "" : ` in ${(duration / 1_000).toFixed(1)}s`}.`;

  if (continuing) {
    const nextPosition = await chooseQuizPosition(nextSameSideCandidates(game, ply));
    if (!nextPosition && ply + 2 < game.moves.length) {
      rounds.save(channel, { ...current, stopped: true, event: message.id });
      const end = `The next position doesn’t qualify · [View original](${archiveGameUrl(game)})${gameDateLabel(archivePlayedAt(game))}`;
      return reply(message, revealed ? end : `${played}\n${end}`);
    }
    const next = {
      ...current,
      ply: nextPosition?.ply ?? game.moves.length,
      revealed: false,
      event: message.id,
    };
    const sent = await showPosition(message, next, reply, revealed ? undefined : played);
    rounds.save(channel, next);
    return sent;
  }

  if (revealed) return reply(message, "Use \`.gc\` for the next move in this game.");
  const guess = guessMove(position, input);
  if (!guess) return reply(message, `Enter a legal move. ${guessUsage}`);
  const sent = await reply(
    message,
    `${guess === actual ? "Correct." : `You guessed **${guess}**.`} ${played} Type \`.gc\` to continue.`,
  );
  rounds.save(channel, { ...current, revealed: true, event: message.id });
  return sent;
}
