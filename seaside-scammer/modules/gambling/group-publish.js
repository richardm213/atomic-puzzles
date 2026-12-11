import { blackjackDealerTurn, blackjackSeat, groupPayload } from "./group-display.js";
import { canEmbedResult } from "../../command-utils.js";

const noMentions = { parse: [], repliedUser: false };
const dealerMessageSeat = -1;

export async function publishGroupTable(channel, table, { balance, groups, coinAppearance }) {
  const useEmbed = canEmbedResult(channel);
  const appearance = table.kind === "betflip" ? coinAppearance(table.state.host) : undefined;
  const render = (seatIndex) =>
    groupPayload(table, balance, useEmbed, { seatIndex, coinAppearance: appearance });
  const send = (payload, nonce) =>
    channel.send({ ...payload, allowedMentions: noMentions, nonce, enforceNonce: true });
  const edit = (id, payload) =>
    channel.messages.edit(id, {
      ...payload,
      content: payload.content ?? null,
      embeds: payload.embeds ?? [],
      components: payload.components ?? [],
      attachments: [],
      allowedMentions: noMentions,
    });

  const { stage } = table.state;
  if (stage === "settled" && ["poker", "roulette", "coin-duel"].includes(table.kind)) {
    const payload = await render();
    const promptId = table.message_id;
    if (promptId) {
      const closedPrompt =
        table.kind === "roulette"
          ? { content: "## Group Roulette\nBetting closed.", components: [] }
          : table.kind === "coin-duel"
            ? { content: "Duel accepted.", components: [] }
            : { components: [] };
      await channel.messages.edit(promptId, closedPrompt).catch((error) => {
        if (error.code !== 10008) throw error;
      });
    }
    const result = await send(
      {
        ...payload,
        reply: { messageReference: promptId ?? table.id, failIfNotExists: false },
      },
      `${table.kind === "poker" ? "poker" : table.kind === "roulette" ? "r" : "d"}${table.id}`,
    );
    await groups.markPublished(table.id, result.id, table.revision);
    return;
  }

  async function closeBlackjackPrompt() {
    if (!table.message_id) return;
    try {
      const payload =
        table.message_seat === null
          ? { content: "## Group Blackjack\nJoining closed." }
          : await render(table.message_seat);
      await edit(table.message_id, payload);
    } catch (error) {
      if (error.code !== 10008)
        console.error("Could not close the previous blackjack prompt:", error.message);
    }
  }

  if (table.kind === "blackjack" && blackjackDealerTurn(table.state)) {
    const payload = await render();
    const postDealer = () => send(payload, `bjd${table.id}`);
    const existing = table.message_seat === dealerMessageSeat && table.message_id;
    let shown;
    if (existing) {
      shown = await edit(existing, payload).catch((error) => {
        if (error.code === 10008) return postDealer();
        throw error;
      });
    } else {
      shown = await postDealer();
      await closeBlackjackPrompt();
    }
    await groups.markPublished(table.id, shown.id, table.revision, dealerMessageSeat);
    return;
  }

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
    const finishPrevious = closeBlackjackPrompt();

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

  await groups.markPublished(table.id, shown.id, table.revision, seat);
}
