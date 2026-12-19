import { ChannelType } from "discord.js";

import { allowsDmCommand, commands, resolveCommand } from "./command-registry.js";
import { reply } from "./command-utils.js";
import { handleChess } from "./modules/chess/commands.js";
import { handleEconomy } from "./modules/economy/commands.js";
import { handleFishing } from "./modules/fishing/commands.js";
import { handleGambling, isImmediateGroupCommand } from "./modules/gambling/commands.js";
import { handleUtility } from "./modules/help/commands.js";
import { handleQuestCommands } from "./modules/quests/commands.js";
import { handleRaffles } from "./modules/raffles/commands.js";

export { aliases, knownCommands, preservesCase } from "./command-registry.js";

export function isImmediateGameCommand(games, message, command, args) {
  if (command === "join" || command === "start") {
    const channel = message.channelId;
    return games.groups.canStart(channel, message.author.id) ||
      (command === "join" && Boolean(games.groups.current(channel) || games.raffles.current(channel))) ||
      Boolean(games.eloRounds.current(channel)?.wager?.phase === "lobby");
  }
  return isImmediateGroupCommand(games, message, command, args);
}

const handlers = {
  chess: handleChess,
  economy: handleEconomy,
  fishing: handleFishing,
  gambling: handleGambling,
  help: handleUtility,
  quests: handleQuestCommands,
  raffles: handleRaffles,
};

export async function handleCommand(context, message, requested, args) {
  const command = resolveCommand(requested);
  const spec = commands.get(command);
  if (!spec) return;
  if (message.channel?.type === ChannelType.DM && !allowsDmCommand(command, args)) {
    if (command === "buy") return reply(message, "Use `.buy` in a server channel.");
    if (command === "award") return reply(message, "Use `.award` in a server channel.");
    return reply(message, "Use a server channel for betting and other coin wagers.");
  }
  return handlers[spec.module](context, message, command, args);
}
