import { archiveGameUrl } from "./elo-archive.js";
import { positionAtPly } from "./elo-replay.js";
import { stopMoveQuiz } from "./guess-the-move.js";
import {
  parseTheoryGuess,
  showTheoryPosition,
  theoryAnswer,
  theoryHistory,
  theoryGuessUsage,
  theoryMoveRating,
  theoryRankingsForGuesses,
} from "./guess-the-theory.js";
import { chooseQuizPosition, nextSameSideCandidates } from "./move-quiz-positions.js";
import { moveRoundActive } from "./move-rounds.js";

const command = "gttg";
const title = "Guess the Theory group";

export async function handleTheoryGroup(rounds, message, args, reply, { links, guessOnly }) {
  const channel = message.channelId;
  const saved = rounds.current(channel);
  const round = saved?.kind === command ? saved : undefined;
  const active = moveRoundActive(round);
  const action = args[0]?.toLowerCase();
  if (!guessOnly && ["stop", "end"].includes(action)) {
    if (active && round.bestMoveFinder)
      return reply(message, "The top move was found. Results are on the way.");
    return stopMoveQuiz(rounds, round, message, args, reply, { links, command, title });
  }
  if (!guessOnly) {
    return reply(message, "The group advances automatically when the timer ends.");
  }

  if (!active || round.expiresAt <= Date.now()) return reply(message, "Guessing has closed.");
  const user = message.author.id;
  if (Object.hasOwn(round.guesses, user))
    return reply(message, "You already guessed for this position.");
  const { position } = positionAtPly(round.game, round.ply);
  const guess = parseTheoryGuess(position, args);
  if (!guess) return reply(message, theoryGuessUsage);
  round.guesses[user] = guess;
  if (guess.san === round.moves[0]?.san) {
    round.bestMoveFinder = user;
    round.expiresAt = Date.now();
  }
  rounds.save(channel, round);
  void message.react?.("👍").catch(() => {});
}

export async function publishTheoryGroup(rounds, channel, round) {
  const send = (suffix, content, files, embeds) =>
    channel.send({
      content,
      files,
      embeds,
      allowedMentions: { parse: [] },
      nonce: `tg${round.roundId}${suffix}`,
      enforceNonce: true,
    });
  const guesses = Object.entries(round.guesses).map(([user, guess]) => [
    user,
    typeof guess === "string" ? { san: guess } : guess,
  ]);
  if (!guesses.length) {
    await send("e", "No guesses this round. Guess the Theory group ended.");
    rounds.save(channel.id, { ...round, stopped: true });
    return;
  }

  if (!round.revealed) {
    const { position } = positionAtPly(round.game, round.ply);
    const [extended, { evaluations, link, played }] = await Promise.all([
      theoryRankingsForGuesses(
        round,
        position,
        guesses.map(([, { san }]) => san),
      ),
      theoryAnswer(round, position),
    ]);
    const ending = round.bestMoveFinder
      ? `<@${round.bestMoveFinder}> found the top move. The game ended.`
      : null;
    const pages = [
      [`**${title} results** · ${round.source}`, ending, evaluations, played, link]
        .filter(Boolean)
        .join("\n\n"),
    ];
    for (const [user, { san, estimate }] of guesses) {
      const line = `\n<@${user}> · **${san}** · ${theoryMoveRating(round.moves, san, extended, { estimate, turn: position.turn })}`;
      if (pages.at(-1).length + line.length > 1850) pages.push("**More guesses**");
      pages[pages.length - 1] += line;
    }
    for (const [index, page] of pages.entries()) await send(`r${index.toString(36)}`, page);
    round = { ...round, revealed: true, ...(round.bestMoveFinder ? { stopped: true } : {}) };
    rounds.save(channel.id, round);
    if (round.stopped) return;
  }

  const candidates = nextSameSideCandidates(round.game, round.ply);
  const next = await chooseQuizPosition(candidates, { ranked: true });
  if (!next) {
    const reason = candidates.length
      ? "The next position doesn’t qualify"
      : "No more turns for this side";
    await send("e", `${reason} · [View original](<${archiveGameUrl(round.game)}>)`);
    rounds.save(channel.id, { ...round, stopped: true });
    return;
  }
  const nextRound = {
    ...next,
    ...theoryHistory(next, round),
    kind: command,
    hostId: round.hostId,
    duration: round.duration,
    guesses: {},
  };
  const sent = await showTheoryPosition(
    { channel },
    nextRound,
    (_message, content, files, _components, embeds) => send("n", content, files, embeds),
  );
  rounds.save(channel.id, {
    ...nextRound,
    expiresAt: Date.now() + round.duration,
    roundId: sent.id,
  });
}
