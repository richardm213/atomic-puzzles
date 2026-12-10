import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } from "discord.js";

export async function replyWithPages(message, reply, { initialPage, pageCount, render }) {
  let page = initialPage;
  const current = () => {
    const content = `${render(page)}\n-# Page ${page} of ${pageCount}`;
    if (pageCount === 1) return { content, components: [] };
    const buttons = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("page-prev")
        .setLabel("Previous")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === 1),
      new ButtonBuilder()
        .setCustomId("page-next")
        .setLabel("Next")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === pageCount),
    );
    return { content, components: [buttons] };
  };

  const { content, components } = current();
  const sent = await reply(message, content, [], components);
  if (!components.length) return sent;

  const collector = sent.createMessageComponentCollector({
    componentType: ComponentType.Button,
    filter: (interaction) => interaction.user.id === message.author.id,
    time: 60_000,
  });
  collector.on("collect", async (interaction) => {
    const shift = interaction.customId === "page-next" ? 1 : -1;
    page = Math.max(1, Math.min(pageCount, page + shift));
    await interaction.update(current()).catch(() => {});
  });
  collector.on("end", () => void sent.edit({ components: [] }).catch(() => {}));
  return sent;
}
