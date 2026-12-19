import { ChannelType, Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { commandAdvice, suggestCommand } from "./modules/help/command-advice.js";
import { openAccountLinks } from "./modules/economy/accounts.js";
import {
  aliases,
  handleCommand,
  isImmediateGameCommand,
  knownCommands,
  preservesCase,
} from "./commands.js";
import { reply } from "./command-utils.js";
import { sharedWalletApi } from "./modules/economy/discord-coin-sync.js";
import { openGames } from "./games.js";
import { createPollTask } from "./poll-task.js";
import { createChessRuntime } from "./modules/chess/runtime.js";
import { createGamblingRuntime } from "./modules/gambling/runtime.js";
import { createRaffleRuntime } from "./modules/raffles/runtime.js";
import { bareMoveGuess, isTheoryStart } from "./modules/chess/quiz-commands.js";
import { SharedWalletPendingError } from "./modules/economy/shared-wallet.js";
import { fishingCheckPrefix, handleFishingCaptcha } from "./modules/fishing/fishing-captcha.js";

const token = process.env.DISCORD_BOT_TOKEN?.trim();
const guildIds = new Set(
  (process.env.DISCORD_GUILD_IDS ?? process.env.DISCORD_GUILD_ID ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
);
if (!token || !guildIds.size || [...guildIds].some((id) => !/^\d{17,20}$/.test(id))) {
  console.error("Set DISCORD_BOT_TOKEN and DISCORD_GUILD_IDS before starting Seaside Scammer.");
  process.exit(1);
}

const accountGuildId =
  process.env.DISCORD_ACCOUNT_GUILD_ID?.trim() || guildIds.values().next().value;

const dataDir = new URL("./data/", import.meta.url);
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const links = openAccountLinks(fileURLToPath(new URL("accounts.sqlite", dataDir)));
const games = openGames(fileURLToPath(new URL("games.sqlite", dataDir)), {
  sharedWallet: { links, ...sharedWalletApi },
});
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
});
const lastCommand = new Map();
const cooldown = 600;
let readyForCommands = false;
let stopped = false;

async function getChannel(id, allowDm = false) {
  const channel = await client.channels.fetch(id);
  if (
    channel?.isSendable() &&
    (guildIds.has(channel.guildId) || (allowDm && channel.type === ChannelType.DM))
  ) {
    return channel;
  }
}
const chess = createChessRuntime(games, (id) => getChannel(id, true));
const gambling = createGamblingRuntime(games, getChannel);
const raffles = createRaffleRuntime(games.raffles, getChannel);
const expiry = createPollTask(
  async (isStopped) => {
    const now = Date.now();
    await games.recoverWallet();
    if (isStopped()) return;
    const settlements = await Promise.allSettled([games.expire(now), games.groups.advance(now)]);
    for (const settlement of settlements) {
      if (settlement.status === "rejected") {
        console.error("Could not settle an expired game:", settlement.reason.message);
      }
    }
    chess.poll();
    for (const [id, sentAt] of lastCommand) {
      if (now - sentAt > cooldown) lastCommand.delete(id);
    }
  },
  "Could not settle expired games:",
  1_000,
);

client.once(Events.ClientReady, async (readyClient) => {
  try {
    const installed = [...guildIds].filter((id) => readyClient.guilds.cache.has(id));
    if (!installed.length) throw new Error("The bot is not installed in any configured server.");
    await games.syncWalletLinks();
    await games.expire();
    if (stopped) return;
    raffles.start();
    gambling.start();
    chess.poll();
    expiry.start();
    readyForCommands = true;
    console.log(
      `Seaside Scammer is online. Dot commands enabled in ${installed.length} configured server(s).`,
    );
  } catch (error) {
    console.error("Could not initialize Discord commands:", error.message);
    await stop();
    process.exitCode = 1;
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  const fishingCheck = interaction.customId?.startsWith(fishingCheckPrefix);
  if (!readyForCommands ||
      !(guildIds.has(interaction.guildId) || (fishingCheck && !interaction.inGuild()))) return;
  try {
    if (fishingCheck) await handleFishingCaptcha(games.fishingVerification, interaction);
    else if (interaction.customId?.startsWith("elo-wager:")) await chess.handleInteraction(interaction);
    else await gambling.handleInteraction(interaction);
  } catch (error) {
    console.error("Game interaction failed:", error.message);
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (
    !readyForCommands ||
    !(message.channel.type === ChannelType.DM || guildIds.has(message.guildId)) ||
    message.author.bot ||
    message.webhookId
  )
    return;
  if (message.content.length > 200) return;
  const dotCommand = message.content.startsWith(".");
  const move = dotCommand ? null : bareMoveGuess(games, message);
  if (!dotCommand && !move) return;
  const [name, ...args] = move
    ? ["guess", ...move.split(/\s+/)]
    : message.content.slice(1).trimEnd().split(/\s+/);
  const raw = name.toLowerCase();
  const command = aliases.get(raw) ?? raw;
  const recognized = knownCommands.has(command);
  const suggestion = recognized ? null : suggestCommand(raw, knownCommands, aliases);
  if (!recognized && !suggestion) return;
  const now = Date.now();
  const commandArgs = preservesCase(command) ? args : args.map((value) => value.toLowerCase());
  if (
    now - (lastCommand.get(message.author.id) ?? 0) < cooldown &&
    !isTheoryStart(command, commandArgs) &&
    !isImmediateGameCommand(games, message, command, commandArgs)
  )
    return;
  lastCommand.set(message.author.id, now);
  try {
    if (suggestion) {
      await reply(message, suggestion);
      return;
    }
    await handleCommand(
      {
        games,
        links,
        accountGuildId,
        onGroupChange: gambling.requestUpdate,
        onEloStop: chess.onEloStop,
      },
      message,
      command,
      commandArgs,
    );
  } catch (error) {
    if (!(error instanceof RangeError)) {
      console.error("Discord command failed:", error.cause?.message ?? error.message);
    }
    try {
      await reply(
        message,
        error instanceof RangeError
          ? commandAdvice(command, error.message, commandArgs)
          : error instanceof SharedWalletPendingError
            ? "The site hasn't confirmed the coin change yet. Check `.$` before repeating that command."
            : "Seaside Scammer couldn't complete that request.",
      );
    } catch (replyError) {
      console.error("Could not send a Discord reply:", replyError.message);
    }
  }
});

async function stop() {
  if (stopped) return;
  stopped = true;
  readyForCommands = false;
  const pending = [expiry.stop(), raffles.stop(), gambling.stop(), chess.stop()];
  await client.destroy();
  await Promise.all(pending);
  await games.close();
  links.close();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, stop);

try {
  await client.login(token);
} catch (error) {
  console.error("Could not sign in to Discord:", error.message);
  await stop();
  process.exitCode = 1;
}
