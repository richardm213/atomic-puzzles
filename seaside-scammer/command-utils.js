import { isPositiveCoinAmount } from "./coin-limits.js";
import { PermissionFlagsBits } from "discord.js";

export const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export const cappedInteger = (value) =>
  /^(?:0|[1-9]\d{0,2})$/.test(value ?? "") ? Number(value) : NaN;
export const parseCoinAmount = (value) =>
  /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(value ?? "") && isPositiveCoinAmount(Number(value))
    ? Number(value)
    : NaN;

export const noMentions = { parse: [], repliedUser: false };
export const reply = (message, content, files = [], components = [], embeds = []) =>
  message.reply({
    content,
    files,
    components,
    embeds,
    allowedMentions: noMentions,
    nonce: message.id,
    enforceNonce: true,
  });
export function canEmbedResult(channel) {
  const botMember = channel?.guild?.members.me;
  return Boolean(
    botMember && channel.permissionsFor(botMember)?.has(PermissionFlagsBits.EmbedLinks),
  );
}
