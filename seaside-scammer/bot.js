import { Client, Events, GatewayIntentBits } from "discord.js";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { commandAdvice, suggestCommand } from "./command-advice.js";
import { openAccountLinks } from "./accounts.js";
import {
  aliases,
  handleCommand,
  isImmediateGroupCommand,
  knownCommands,
  raffleAnnouncement,
  reply,
} from "./commands.js";
import { sharedWalletApi } from "./discord-coin-sync.js";
import { publishGroupTable } from "./group-publish.js";
import { openGames } from "./games.js";
import { eloWarningDue, publishEloResults, publishEloWarning } from "./guess-the-elo.js";
import { bareMoveGuess, isTheoryStart, publishDueTheoryRound } from "./quiz-commands.js";
import { SharedWalletPendingError } from "./shared-wallet.js";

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
const legacyHistory = process.env.DISCORD_LEGACY_DEPOSIT_TIMES_FILE;
const games = openGames(fileURLToPath(new URL("games.sqlite", dataDir)), {
  legacyDepositTimes: legacyHistory ? JSON.parse(readFileSync(legacyHistory, "utf8")) : undefined,
  sharedWallet: { links, ...sharedWalletApi },
});
const configuredOperator = process.env.DISCORD_COIN_OPERATOR_ID?.trim();
const coinOperatorId = /^\d{17,20}$/.test(configuredOperator ?? "")
  ? configuredOperator
  : undefined;
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});
const lastCommand = new Map();
const cooldown = 600;
let readyForCommands = false;
let expiryTimer;
let expiryWork;
let raffleTimer;
let raffleWork;
const raffleRetryAt = new Map();

function pollRaffles() {
  if (raffleWork) return;
  raffleWork = (async () => {
    await games.raffles.settleDue();
    for (const raffle of games.raffles.unannounced()) {
      if (stopped) break;
      if ((raffleRetryAt.get(raffle.id) ?? 0) > Date.now()) continue;
      try {
        const channel = await client.channels.fetch(raffle.channel_id);
        if (!channel?.isSendable() || !guildIds.has(channel.guildId)) {
          throw new Error("Raffle channel is unavailable.");
        }
        await channel.send({
          content: raffleAnnouncement(raffle),
          allowedMentions: { parse: [], users: raffle.winner_id ? [raffle.winner_id] : [] },
          nonce: `r${raffle.id}`,
          enforceNonce: true,
        });
        await games.raffles.markAnnounced(raffle.id);
        raffleRetryAt.delete(raffle.id);
      } catch (error) {
        raffleRetryAt.set(raffle.id, Date.now() + 30_000);
        console.error("Could not announce a raffle:", error.message);
      }
    }
  })()
    .catch((error) => {
      console.error("Could not settle raffles:", error.message);
    })
    .finally(() => {
      raffleWork = undefined;
    });
}

let groupTimer;
let groupWork;
let groupUpdateQueued = false;

function requestGroupUpdate() {
  if (groupWork) groupUpdateQueued = true;
  else pollGroupTables();
}
const groupRetryAt = new Map();

function pollGroupTables() {
  if (groupWork) return;
  groupWork = (async () => {
    for (const table of games.groups.pending()) {
      if (stopped) break;
      if ((groupRetryAt.get(table.id) ?? 0) > Date.now()) continue;
      try {
        const channel = await client.channels.fetch(table.channel_id);
        if (!channel?.isSendable() || !guildIds.has(channel.guildId)) {
          throw new Error("Group game channel is unavailable.");
        }
        await publishGroupTable(channel, table, games);
        groupRetryAt.delete(table.id);
      } catch (error) {
        groupRetryAt.set(table.id, Date.now() + 5_000);
        console.error("Could not update a group game:", error.message);
      }
    }
  })()
    .catch((error) => console.error("Could not read group games:", error.message))
    .finally(() => {
      groupWork = undefined;
      if (!stopped && groupUpdateQueued) {
        groupUpdateQueued = false;
        pollGroupTables();
      }
    });
}

let eloWork;
const eloRetryAt = new Map();
let theoryWork;
const theoryRetryAt = new Map();

function pollTheoryRounds() {
  if (theoryWork) return;
  const now = Date.now();
  theoryWork = (async () => {
    for (const channelId of games.moveRounds.dueTheoryRounds(now)) {
      if (stopped) break;
      if ((theoryRetryAt.get(channelId) ?? 0) > now) continue;
      try {
        await publishDueTheoryRound(games.moveRounds, channelId, async (id) => {
          const channel = await client.channels.fetch(id);
          if (!channel?.isSendable() || !guildIds.has(channel.guildId)) {
            throw new Error("Guess the Theory group channel is unavailable.");
          }
          return channel;
        });
        theoryRetryAt.delete(channelId);
      } catch (error) {
        const failedAt = Date.now();
        const expiresAt = games.moveRounds.current(channelId)?.expiresAt;
        theoryRetryAt.set(
          channelId,
          expiresAt > failedAt ? Math.min(expiresAt, failedAt + 2_000) : failedAt + 30_000,
        );
        console.error("Could not update Guess the Theory:", error.message);
      }
    }
  })()
    .catch((error) => console.error("Could not read Guess the Theory rounds:", error.message))
    .finally(() => {
      theoryWork = undefined;
    });
}

function pollEloRounds() {
  if (eloWork) return;
  eloWork = (async () => {
    const now = Date.now();
    const announcements = [
      ...games.eloRounds.due(now).map((round) => [round, publishEloResults]),
      ...games.eloRounds
        .upcoming(now)
        .filter((round) => eloWarningDue(round, now))
        .map((round) => [round, publishEloWarning]),
    ];
    for (const [round, publish] of announcements) {
      if (stopped) break;
      if ((eloRetryAt.get(round.round_id) ?? 0) > Date.now()) continue;
      try {
        const channel = await client.channels.fetch(round.channel_id);
        if (!channel?.isSendable() || !guildIds.has(channel.guildId)) {
          throw new Error("Guess the Elo channel is unavailable.");
        }
        await publish(games.eloRounds, channel, round);
        eloRetryAt.delete(round.round_id);
      } catch (error) {
        if (publish === publishEloResults) eloRetryAt.set(round.round_id, Date.now() + 30_000);
        console.error("Could not update Guess the Elo:", error.message);
      }
    }
  })()
    .catch((error) => console.error("Could not read Guess the Elo rounds:", error.message))
    .finally(() => {
      eloWork = undefined;
    });
}

client.once(Events.ClientReady, async (readyClient) => {
  try {
    const installed = [...guildIds].filter((id) => readyClient.guilds.cache.has(id));
    if (!installed.length) throw new Error("The bot is not installed in any configured server.");
    await games.syncWalletLinks();
    await games.expire();
    pollRaffles();
    raffleTimer = setInterval(pollRaffles, 2_000);
    pollGroupTables();
    pollEloRounds();
    pollTheoryRounds();
    groupTimer = setInterval(pollGroupTables, 750);
    expiryTimer = setInterval(() => {
      if (expiryWork) return;
      const now = Date.now();
      expiryWork = (async () => {
        await games.expire(now);
        await games.groups.advance(now);
        pollEloRounds();
        pollTheoryRounds();
        for (const [id, sentAt] of lastCommand) if (now - sentAt > cooldown) lastCommand.delete(id);
      })()
        .catch((error) => console.error("Could not settle expired games:", error.message))
        .finally(() => {
          expiryWork = undefined;
        });
    }, 1_000);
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

client.on(Events.MessageCreate, async (message) => {
  if (
    !readyForCommands ||
    !guildIds.has(message.guildId) ||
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
  const commandArgs = ["give", "gift", "seize", "gtm", "gtt", "guess"].includes(command)
    ? args
    : args.map((value) => value.toLowerCase());
  if (
    now - (lastCommand.get(message.author.id) ?? 0) < cooldown &&
    !isTheoryStart(command, commandArgs) &&
    !isImmediateGroupCommand(games, message, command, commandArgs)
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
        coinOperatorId,
        onGroupChange: requestGroupUpdate,
        onEloStop: pollEloRounds,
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

let stopped = false;
async function stop() {
  if (stopped) return;
  stopped = true;
  readyForCommands = false;
  clearInterval(expiryTimer);
  clearInterval(raffleTimer);
  clearInterval(groupTimer);
  await client.destroy();
  await Promise.all([raffleWork, groupWork, eloWork, theoryWork, expiryWork]);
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
