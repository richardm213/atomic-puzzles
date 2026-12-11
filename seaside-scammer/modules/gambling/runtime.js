import { MessageFlags } from "discord.js";

import { createPollTask } from "../../poll-task.js";
import { publishGroupTable } from "./group-publish.js";
import { pokerInteraction } from "./poker-discord.js";

export function createGamblingRuntime(games, getChannel) {
  const retryAt = new Map();
  const tables = createPollTask(
    async (stopped) => {
      for (const table of games.groups.pending()) {
        if (stopped()) break;
        if ((retryAt.get(table.id) ?? 0) > Date.now()) continue;
        try {
          const channel = await getChannel(table.channel_id);
          if (!channel) throw new Error("Group game channel is unavailable.");
          await publishGroupTable(channel, table, games);
          retryAt.delete(table.id);
        } catch (error) {
          retryAt.set(table.id, Date.now() + 5_000);
          console.error("Could not update a group game:", error.message);
        }
      }
    },
    "Could not read group games:",
    750,
  );
  const requestUpdate = () => tables.poll(true);

  async function handleInteraction(interaction) {
    const coinDuel = interaction.isButton()
      ? /^coin-duel:(accept|decline):(\d{17,20})$/.exec(interaction.customId)
      : null;
    if (coinDuel) {
      const [, action, tableId] = coinDuel;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const result = await games.groups.answerCoinDuel(
          interaction.id, interaction.channelId, interaction.user.id, action === "accept", tableId,
        );
        if (!result.error) requestUpdate();
        await interaction.editReply(result.error ?? (result.settled ? "Duel accepted." : "Duel declined."));
      } catch (error) {
        console.error("Coin duel interaction failed:", error.message);
        await interaction.editReply("Could not confirm the duel. Check the table before retrying.").catch(() => {});
      }
      return;
    }
    if (
      !(interaction.isButton() || interaction.isModalSubmit()) ||
      !interaction.customId.startsWith("holdem:")
    )
      return;
    try {
      await pokerInteraction(games, interaction, requestUpdate);
    } catch (error) {
      console.error("Poker interaction failed:", error.cause?.message ?? error.message);
      const content =
        error instanceof RangeError
          ? error.message
          : "Could not update the poker table. Try again.";
      const payload = { content, flags: MessageFlags.Ephemeral };
      if (interaction.deferred) await interaction.followUp(payload).catch(() => {});
      else if (!interaction.replied) await interaction.reply(payload).catch(() => {});
    }
  }

  return { start: tables.start, stop: tables.stop, requestUpdate, handleInteraction };
}
