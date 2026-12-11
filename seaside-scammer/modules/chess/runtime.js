import { createPollTask } from "../../poll-task.js";
import {
  eloWarningDue, handleEloWagerInteraction, publishEloResults, publishEloWarning, settleEloWager,
} from "./guess-the-elo.js";
import { publishDueTheoryRound } from "./quiz-commands.js";

export function createChessRuntime({ eloRounds, moveRounds }, getChannel) {
  const eloRetryAt = new Map();
  const theoryRetryAt = new Map();

  const theory = createPollTask(async (stopped) => {
    const now = Date.now();
    for (const channelId of moveRounds.dueTheoryRounds(now)) {
      if (stopped()) break;
      if ((theoryRetryAt.get(channelId) ?? 0) > now) continue;
      try {
        await publishDueTheoryRound(moveRounds, channelId, async (id) => {
          const channel = await getChannel(id);
          if (!channel) throw new Error("Guess the Theory group channel is unavailable.");
          return channel;
        });
        theoryRetryAt.delete(channelId);
      } catch (error) {
        const failedAt = Date.now();
        const expiresAt = moveRounds.current(channelId)?.expiresAt;
        theoryRetryAt.set(
          channelId,
          expiresAt > failedAt ? Math.min(expiresAt, failedAt + 2_000) : failedAt + 30_000,
        );
        console.error("Could not update Guess the Theory:", error.message);
      }
    }
  }, "Could not read Guess the Theory rounds:");

  const elo = createPollTask(async (stopped) => {
    const now = Date.now();
    const announcements = [
      ...eloRounds.due(now).map((round) => [round, publishEloResults]),
      ...eloRounds
        .upcoming(now)
        .filter((round) => eloWarningDue(round, now))
        .map((round) => [round, publishEloWarning]),
    ];
    for (const [round, publish] of announcements) {
      if (stopped()) break;
      if ((eloRetryAt.get(round.round_id) ?? 0) > Date.now()) continue;
      try {
        if (round.wager) await settleEloWager(eloRounds, round);
        const channel = await getChannel(round.channel_id);
        if (!channel) throw new Error("Guess the Elo channel is unavailable.");
        await publish(eloRounds, channel, round);
        eloRetryAt.delete(round.round_id);
      } catch (error) {
        if (publish === publishEloResults) eloRetryAt.set(round.round_id, Date.now() + 30_000);
        console.error("Could not update Guess the Elo:", error.message);
      }
    }
  }, "Could not read Guess the Elo rounds:");

  return {
    handleInteraction: (interaction) => handleEloWagerInteraction(eloRounds, interaction),
    poll() {
      elo.poll();
      theory.poll();
    },
    onEloStop: () => elo.poll(),
    stop: () => Promise.all([elo.stop(), theory.stop()]),
  };
}
