import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } from "discord.js";

export async function replyWithPages(message, reply, { initialPage, pageCount, render, linkButton }) {
  let page = initialPage;
  const controls = (canPage) => {
    const row = new ActionRowBuilder();
    if (canPage) {
      row.addComponents(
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
    }
    if (linkButton) row.addComponents(linkButton);
    return row.components.length ? [row] : [];
  };
  const current = async () => {
    const rendered = await render(page);
    const payload =
      typeof rendered === "string"
        ? { content: `${rendered}\n-# Page ${page} of ${pageCount}` }
        : rendered;
    return { ...payload, components: controls(pageCount > 1) };
  };

  const { content, components, embeds, files = [] } = await current();
  const sent = await reply(message, content, files, components, embeds);
  if (pageCount === 1) return sent;

  const collector = sent.createMessageComponentCollector({
    componentType: ComponentType.Button,
    filter: (interaction) => interaction.user.id === message.author.id,
    time: 60_000,
  });
  let pending = Promise.resolve();
  collector.on("collect", (interaction) => {
    const acknowledged = interaction.deferUpdate().catch(() => false);
    pending = pending.then(async () => {
      if ((await acknowledged) === false) return;
      const shift = interaction.customId === "page-next" ? 1 : -1;
      page = Math.max(1, Math.min(pageCount, page + shift));
      const payload = await current();
      if (payload.files) payload.attachments = [];
      await interaction.editReply(payload);
    }).catch(() => {});
  });
  collector.on("end", () => {
    void pending.then(() => sent.edit({ components: controls(false) })).catch(() => {});
  });
  return sent;
}
