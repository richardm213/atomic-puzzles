import { blackjackSeat, groupPayload, roulettePayoutMessage } from "./group-display.js";
import { canEmbedResult } from "./result-image.js";

const noMentions = { parse: [], repliedUser: false };

export async function publishGroupTable(channel, table, { balance, groups }) {
  const useEmbed = canEmbedResult(channel);
  const render = (seat) => groupPayload(table, balance, useEmbed, seat);
  const send = (payload, nonce) =>
    channel.send({ ...payload, allowedMentions: noMentions, nonce, enforceNonce: true });
  const edit = (id, payload) =>
    channel.messages.edit(id, {
      ...payload,
      content: payload.content ?? null,
      embeds: payload.embeds ?? [],
      attachments: [],
      allowedMentions: noMentions,
    });

  const { stage } = table.state;
  const hasBlackjackHand = table.kind === "blackjack" && !["lobby", "cancelled"].includes(stage);
  const seat = hasBlackjackHand ? blackjackSeat(table.state) : null;
  const post = (payload, index) =>
    send(
      table.state.solo
        ? { ...payload, reply: { messageReference: table.id, failIfNotExists: false } }
        : payload,
      index === null ? `group${table.id}` : `bj${index}${table.id}`,
    );

  let shown;
  if (hasBlackjackHand && table.message_seat !== seat) {
    const finishPrevious =
      table.message_id &&
      (async () => {
        const payload =
          table.message_seat === null
            ? { content: "## Group Blackjack\nJoining closed." }
            : await render(table.message_seat);
        await edit(table.message_id, payload);
      })().catch((error) => {
        if (error.code !== 10008)
          console.error("Could not close the previous blackjack prompt:", error.message);
      });

    try {
      for (let index = (table.message_seat ?? -1) + 1; index <= seat; index++) {
        shown = await post(await render(index), index);
        await groups.markPublished(table.id, shown.id, 0, index);
      }
    } finally {
      await finishPrevious;
    }
  } else {
    const payload = await render(seat);
    shown = table.message_id
      ? await edit(table.message_id, payload).catch((error) => {
          if (error.code === 10008) return post(payload, seat);
          throw error;
        })
      : await post(payload, seat);
  }

  const payouts = roulettePayoutMessage(table);
  if (payouts) {
    if (shown.id !== table.message_id) await groups.markPublished(table.id, shown.id, 0);
    await send({ content: payouts, reply: { messageReference: shown.id } }, `pay${table.id}`);
  }
  await groups.markPublished(table.id, shown.id, table.revision, seat);
}
