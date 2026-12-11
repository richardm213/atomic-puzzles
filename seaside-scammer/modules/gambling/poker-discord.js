import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";

import { describeCard } from "./casino-rules.js";
import { parseCoinAmount } from "../../command-utils.js";
import { addCoins } from "../../coin-limits.js";
import { coinEmoji } from "../../coin-emoji.js";
import {
  holdemHandName,
  holdemMoves,
  holdemPresetWager,
  holdemRaiseRange,
  holdemSeatLimit,
  holdemStreet,
  holdemWagerLabels,
} from "./holdem.js";
import { renderHoldemTable } from "./table-art.js";

const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const cards = (hand) => hand.map((card) => `\`${describeCard(card)}\``).join("  ");
const mention = (id) => `<@${id}>`;
const rules = [
  "`.p <ante> [bet cap]` opens a table for 2–6 players.",
  "`.pd @member <ante> [bet cap]` deals as soon as the invited player joins.",
  "Use `.pd again` to invite your last duel opponent in this channel with the same stakes.",
  "Join with `.join`. The host can use `.start` once two players are seated.",
  "Use **My cards** to see your cards privately at the table.",
  "On your turn, use the table controls or type `.poker bet <total>` or `.poker raise <total>`.",
  "After the hand ends, the results show every player’s cards, including folded hands.",
  "Wager buttons show the total for this betting round. A short call goes all-in and can win only the matched portion of the pot.",
  "Use `.poker solo <stake>` for solo five-card draw or `.betstats me poker` for your poker stats.",
].join("\n");

function button(table, action, label, style = ButtonStyle.Secondary, amount) {
  const suffix = amount === undefined ? "" : `:${amount}`;
  return new ButtonBuilder()
    .setCustomId(`holdem:${table.id}:${table.revision}:${action}${suffix}`)
    .setLabel(label)
    .setStyle(style);
}

export async function holdemPayload(table, useEmbed, balance) {
  const { state } = table;
  const settled = state.stage === "settled";
  const title = settled ? "Texas Hold’em results" : "Texas Hold’em";
  const board = state.board ?? [];
  const pot = state.seats.reduce((sum, seat) => addCoins(sum, seat.stake), 0);
  let artwork;
  const rulesLine = `${coinEmoji()} ${coins.format(state.ante)} ante · ${coins.format(state.betLimit)} cap`;
  const deadline = `<t:${Math.ceil(table.next_at / 1000)}:R>`;
  let lines;
  const buttons = [];
  const wagers = [];
  if (state.stage === "lobby") {
    lines = [
      state.opponent
        ? `Heads-up · ${mention(state.opponent)} has the second seat`
        : `Open table · ${state.seats.length}/${holdemSeatLimit} seats`,
      rulesLine,
      `**Seated** ${state.seats.map(({ user }) => mention(user)).join(" · ")}`,
      `Joining closes ${deadline} · \`.join\``,
    ];
    buttons.push(
      button(table, "join", state.opponent ? "Accept duel" : "Join table", ButtonStyle.Primary),
    );
    if (!state.opponent) {
      buttons.push(button(table, "start", "Deal hand").setDisabled(state.seats.length < 2));
    }
  } else if (state.stage === "cancelled") {
    lines = [
      state.adminRefunded
        ? "Hand cancelled. All wagers refunded."
        : state.stopped
          ? "The host closed the lobby. Antes refunded."
          : "The table needed two players. Antes refunded.",
    ];
  } else if (settled) {
    const stage =
      state.seats.filter(({ folded }) => !folded).length > 1 ? "Showdown" : "Won by folds";
    const results = state.seats.map((seat) => {
      const change = seat.change ?? addCoins(seat.payout, -seat.stake);
      return {
        cards: seat.cards,
        combo: seat.handName ?? holdemHandName(seat.cards, board),
        folded: seat.folded,
        outcome: change > 0 ? "Won" : change < 0 ? "Lost" : "Even",
        net: `${change > 0 ? "+" : ""}${coins.format(change)}`,
      };
    });
    artwork = { board, pot, stage, results };
    lines = [
      `**${stage}** · ${coinEmoji()} ${coins.format(pot)} pot`,
      ...(board.length ? [`**Board** · ${cards(board)}`] : []),
      "",
      ...results.map((result, index) => {
        const seat = state.seats[index];
        const detail = result.combo ?? "No five-card hand";
        const refund = seat.refund ? ` · ${coins.format(seat.refund)} returned` : "";
        return `**Seat ${index + 1}** · ${mention(seat.user)}${result.folded ? " · Folded" : ""}\n${cards(result.cards)} · ${detail} · **${result.outcome}** ${coinEmoji()} ${result.net}${refund}`;
      }),
    ];
  } else {
    const dealing = state.stage === "runout";
    const stage = dealing ? "All-in" : holdemStreet(state);
    artwork = { board, pot, stage };
    lines = [
      `**${stage}** · ${coinEmoji()} **${coins.format(pot)}** in the pot`,
      ...(board.length ? [`**Board** ${cards(board)}`] : []),
      state.seats
        .map(
          (seat) =>
            `${mention(seat.user)}${seat.folded ? " (folded)" : seat.allIn ? " (all-in)" : ""}`,
        )
        .join(" · "),
    ];
    buttons.push(button(table, "hand", "My cards"));
    if (dealing) {
      lines.push(board.length === 5 ? "Showdown" : "Dealing community cards…");
    } else {
      const turn = state.seats[state.turn];
      const owed = state.high - turn.streetStake;
      const action = state.high ? "raise" : "bet";
      lines.push(
        "",
        `**${mention(turn.user)} to play** ${deadline} · ${owed ? `Call ${coins.format(owed)}` : "Check available"}`,
      );
      buttons.push(
        button(table, owed ? "call" : "check", owed ? "Call" : "Check", ButtonStyle.Primary),
      );
      const spendable = balance(turn.user);
      for (const [preset, label] of Object.entries(holdemWagerLabels)) {
        const wager = holdemPresetWager(state, preset, spendable);
        wagers.push(
          button(
            table,
            preset,
            wager ? `${label} · ${coins.format(wager.amount)}` : label,
            ButtonStyle.Secondary,
            wager?.amount,
          ).setDisabled(!wager),
        );
      }
      wagers.push(
        button(table, action, action === "bet" ? "Bet…" : "Raise…").setDisabled(
          (holdemRaiseRange(state)?.min ?? Infinity) > turn.streetStake + spendable,
        ),
      );
      buttons.push(button(table, "fold", "Fold", ButtonStyle.Danger));
    }
    if (state.lastMove) {
      const { user, action: move, payment, amount } = state.lastMove;
      const value =
        move === "raise"
          ? ` to ${coins.format(amount)}`
          : payment
            ? ` ${coins.format(payment)}`
            : "";
      lines.push(`-# Last move · ${mention(user)} · ${move}${value}`);
    }
  }

  const components = [buttons, wagers]
    .filter((row) => row.length)
    .map((row) => new ActionRowBuilder().addComponents(row));
  const description = lines.join("\n");
  const files = [];
  const filename = "holdem-table.png";
  if (artwork) {
    try {
      files.push(
        new AttachmentBuilder(await renderHoldemTable(artwork), {
          name: filename,
          description: `${artwork.stage} · Pot ${coins.format(pot)}${board.length ? ` · Board ${board.map(describeCard).join(" ")}` : " · No community cards dealt"}`,
        }),
      );
    } catch (error) {
      console.error("Could not render Hold’em table:", error.message);
    }
  }
  return useEmbed
    ? {
        embeds: [
          {
            title,
            description,
            color: 0x466657,
            ...(files.length ? { image: { url: `attachment://${filename}` } } : {}),
          },
        ],
        files,
        components,
      }
    : { content: `## ${title}\n${description}`, files, components };
}

function privateHand(table, user) {
  const seat = table?.state.seats.find((candidate) => candidate.user === user);
  return seat?.cards ? `**Your Hold’em cards** ${cards(seat.cards)}` : null;
}

export async function pokerCommand(games, message, [action, ...args], onChange, reply, useEmbed) {
  const { channelId, author, id } = message;
  const user = author.id;
  let result;
  if (action === "rules" && !args.length) return reply(message, rules);
  if (!action || (action === "status" && !args.length)) {
    const table = games.groups.current(channelId, "poker");
    if (!table) return reply(message, rules);
    const { content, embeds, files, components } = await holdemPayload(
      table,
      useEmbed,
      games.balance,
    );
    return reply(message, content, files, components, embeds);
  }
  if ((action === "table" || action === "duel") && args.length <= (action === "duel" ? 3 : 2)) {
    const duel = action === "duel";
    const repeat = duel && args[0] === "again";
    if (repeat && args.length !== 1) return reply(message, "Use `.pd again`.");
    const previous = repeat ? games.groups.lastPokerDuel(channelId, user) : undefined;
    if (repeat && !previous) {
      return reply(message, "You haven’t finished a poker duel in this channel yet.");
    }
    const [ante, cap] = duel ? args.slice(1) : args;
    const options = previous ?? {
      ante: parseCoinAmount(ante),
      betLimit: cap === undefined ? undefined : parseCoinAmount(cap),
      opponent: duel ? /^<@!?(\d{17,20})>$/.exec(args[0] ?? "")?.[1] : undefined,
    };
    if (duel) {
      const { opponent } = options;
      if (!opponent || opponent === user)
        return reply(message, "Mention another server member to invite.");
      const member =
        message.mentions.members?.get(opponent) ??
        (await message.guild.members.fetch(opponent).catch(() => null));
      if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
    }
    result = await games.groups.openPoker(id, channelId, user, options);
  } else if (
    holdemMoves.has(action) &&
    args.length === (["bet", "raise"].includes(action) ? 1 : 0)
  ) {
    result = await games.groups.actPoker(id, channelId, user, action, parseCoinAmount(args[0]));
  } else if (action === "hand" && !args.length) {
    return reply(message, "Use **My cards** on the table to see your cards privately.");
  } else {
    return reply(message, rules);
  }
  if (result.error) return reply(message, result.error);
  onChange?.();
}

export async function pokerInteraction(games, interaction, onChange) {
  if ((!interaction.isButton() && !interaction.isModalSubmit()) || !interaction.inGuild()) return;
  const match = /^holdem:(\d{17,20}):(\d+):(hand|join|start|check|call|bet|raise|fold|halfpot|pot|allin)(?::(\d+(?:\.\d{1,2})?))?$/.exec(
    interaction.customId,
  );
  if (!match) return;
  const [, id, version, action, presetAmount] = match;
  const revision = Number(version);
  const { channelId, user } = interaction;
  const wager = action === "bet" || action === "raise";
  const opensModal = wager && interaction.isButton();
  if (!opensModal) await interaction.deferUpdate();

  const table = games.groups.current(channelId, "poker");
  const privateReply = (content) => {
    const payload = { content, flags: MessageFlags.Ephemeral };
    return opensModal ? interaction.reply(payload) : interaction.followUp(payload);
  };
  if (!table || table.id !== id) return privateReply("This poker hand has ended.");
  if (action === "hand") {
    return privateReply(privateHand(table, user.id) ?? "You don’t have cards at this table.");
  }
  if (opensModal) {
    const { state } = table;
    const range = state.stage === "betting" && holdemRaiseRange(state);
    if (!range || table.revision !== revision || state.seats[state.turn]?.user !== user.id)
      return privateReply("Use the latest controls when it’s your turn.");
    const input = new TextInputBuilder()
      .setCustomId("amount")
      .setLabel(action === "bet" ? "Total bet this round" : "Raise to this total")
      .setPlaceholder(`${coins.format(range.min)} to ${coins.format(range.max)} coins`)
      .setRequired(true)
      .setMaxLength(16)
      .setStyle(TextInputStyle.Short);
    return interaction.showModal(
      new ModalBuilder()
        .setCustomId(interaction.customId)
        .setTitle(action === "bet" ? "Place your bet" : "Raise the bet")
        .addComponents(new ActionRowBuilder().addComponents(input)),
    );
  }
  const eventId = interaction.id;
  let result;
  if (action === "join") result = await games.groups.joinPoker(eventId, channelId, user.id, id);
  else if (action === "start") {
    result = await games.groups.start(eventId, channelId, user.id, "poker", Date.now(), id);
  } else {
    const amount = wager
      ? parseCoinAmount(interaction.fields.getTextInputValue("amount").trim())
      : parseCoinAmount(presetAmount);
    result = await games.groups.actPoker(eventId, channelId, user.id, action, amount, {
      id,
      revision,
    });
  }
  if (result.error) return privateReply(result.error);
  onChange?.();
  if (result.started) {
    const dealt = games.groups.current(channelId, "poker");
    const hand = dealt?.id === id && privateHand(dealt, user.id);
    if (hand) return privateReply(hand);
    return;
  }
  if (result.joined) return privateReply("You’re seated.");
}

export function holdemReceiptText(result) {
  const net = `${result.change > 0 ? "+" : ""}${coins.format(result.change)}`;
  return `**Texas Hold’em** · ${result.outcome} · ${coinEmoji()} ${net} net`;
}
