import { isPositiveCoinAmount } from "../../coin-limits.js";
import { commandAdvice } from "../help/command-advice.js";
import { canEmbedResult, format, parseCoinAmount, reply } from "../../command-utils.js";
import { coinEmoji } from "../../coin-emoji.js";
import { maxRaffleDuration } from "./raffles.js";

const raffleTimeUnits = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };
const coins = (amount) => `${coinEmoji()} **${format.format(amount)}**`;
const closes = (raffle) => `<t:${Math.floor(raffle.closes_at / 1000)}:R>`;

function showRaffle(message, raffle, entrant) {
  if (raffle.mode === "giveaway") {
    return reply(
      message,
      `**Coin Giveaway** · ${coins(raffle.prize)} · ${raffle.entries} entered · Ends ${closes(raffle)}\nUse \`.join\` to enter.`,
    );
  }

  const fixed = raffle.mode === "fixed";
  const title = fixed ? "Coin Raffle · Fixed" : "Coin Raffle · Mixed";
  const joinCommand = fixed ? ".join" : ".join <amount>";
  const list = raffle.roster.map(({ user_id, stake }) => `<@${user_id}> · ${coins(stake)}`);
  const hidden = raffle.entries - raffle.roster.length;
  if (hidden > 0) list.push(`+${format.format(hidden)} more`);

  if (canEmbedResult(message.channel)) {
    return reply(
      message,
      undefined,
      [],
      [],
      [
        {
          title,
          description: list.join("\n"),
          color: fixed ? 0x458897 : 0x9a77cb,
          fields: [
            { name: "Pot", value: coins(raffle.prize), inline: true },
            { name: "Draw", value: closes(raffle), inline: true },
          ],
          footer: { text: entrant ? `${entrant} joined` : `Join with ${joinCommand}` },
        },
      ],
    );
  }
  return reply(
    message,
    [
      `**${title}** · Pot ${coins(raffle.prize)} · Draw ${closes(raffle)}`,
      ...list,
      `Join with \`${joinCommand}\`.`,
    ].join("\n"),
  );
}

async function currencyEntry(raffles, message, stake, options) {
  const raffle = await raffles.wager(
    message.id,
    message.channelId,
    message.author.id,
    stake,
    options,
  );
  if (raffle.error) return reply(message, raffle.error);
  if (raffle.closed_at !== null) return reply(message, "That raffle has already ended.");
  return showRaffle(message, raffle, message.author.username);
}

export async function joinRaffle(raffles, message, args) {
  const raffle = raffles.current(message.channelId);
  if (!raffle) return reply(message, "There’s no open raffle in this channel.");
  if (raffle.mode === "giveaway") {
    if (args.length) return reply(message, "Use `.join` to enter the giveaway for free.");
    const entry = await raffles.join(message.channelId, message.author.id, Date.now(), raffle.id);
    return reply(message, entry.error ?? "You’re entered.");
  }
  if (args.length > 1 || (!args.length && raffle.mode === "mixed")) {
    return reply(message, "Use `.join <amount>` to enter this raffle.");
  }
  const stake = args.length ? parseCoinAmount(args[0]) : raffle.fixedStake;
  return currencyEntry(raffles, message, stake, { joinOnly: true, raffleId: raffle.id });
}

async function manageRaffle(raffles, message, command, args) {
  const channel = message.channelId;
  const user = message.author.id;
  if (command === "rafflecur") {
    if (!args.length) {
      const raffle = raffles.current(channel);
      return raffle
        ? showRaffle(message, raffle)
        : reply(message, "There’s no open raffle in this channel.");
    }
    const mixed = args[0] === "mixed";
    if (args.length !== (mixed ? 2 : 1)) return reply(message, commandAdvice("rafflecur"));
    return currencyEntry(raffles, message, parseCoinAmount(args[mixed ? 1 : 0]), { mixed });
  }

  const prize = parseCoinAmount(args[0]);
  const time = /^([1-9]\d*)([smhd]?)$/.exec(args[1] ?? "");
  const duration = time ? Number(time[1]) * raffleTimeUnits[time[2] || "s"] : NaN;
  if (
    args.length !== 2 ||
    !isPositiveCoinAmount(prize) ||
    !Number.isSafeInteger(duration) ||
    duration > maxRaffleDuration
  ) {
    return reply(
      message,
      commandAdvice("raffle", "Enter an amount and a duration of up to 7 days."),
    );
  }
  const raffle = await raffles.create(message.id, channel, user, prize, duration);
  if (raffle.error) return reply(message, raffle.error);
  return reply(
    message,
    `**Coin Giveaway** · ${coins(raffle.prize)}\nEnds ${closes(raffle)}. Use \`.join\` to enter.`,
  );
}

export function raffleAnnouncement(raffle) {
  const prize = coins(raffle.prize);
  if (raffle.winner_id) {
    const label = raffle.mode === "giveaway" ? "raffle" : "currency raffle";
    return `🎉 <@${raffle.winner_id}> won ${prize} in the ${label}!`;
  }
  const empty = raffle.mode === "giveaway" ? "Nobody entered." : "Nobody else entered.";
  return `${empty} ${prize} was returned to <@${raffle.creator_id}>.`;
}

export function handleRaffles({ games }, message, command, args) {
  return manageRaffle(games.raffles, message, command, args);
}
