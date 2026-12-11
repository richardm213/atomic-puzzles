import { createPollTask } from "../../poll-task.js";
import { raffleAnnouncement } from "./commands.js";

export function createRaffleRuntime(raffles, getChannel) {
  const retryAt = new Map();
  return createPollTask(
    async (stopped) => {
      await raffles.settleDue();
      for (const raffle of raffles.unannounced()) {
        if (stopped()) break;
        if ((retryAt.get(raffle.id) ?? 0) > Date.now()) continue;
        try {
          const channel = await getChannel(raffle.channel_id);
          if (!channel) throw new Error("Raffle channel is unavailable.");
          await channel.send({
            content: raffleAnnouncement(raffle),
            allowedMentions: { parse: [], users: raffle.winner_id ? [raffle.winner_id] : [] },
            nonce: `r${raffle.id}`,
            enforceNonce: true,
          });
          await raffles.markAnnounced(raffle.id);
          retryAt.delete(raffle.id);
        } catch (error) {
          retryAt.set(raffle.id, Date.now() + 30_000);
          console.error("Could not announce a raffle:", error.message);
        }
      }
    },
    "Could not settle raffles:",
    2_000,
  );
}
