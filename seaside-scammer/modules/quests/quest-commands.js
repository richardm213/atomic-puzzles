import { coinEmoji } from "../../coin-emoji.js";
import { questApi } from "../economy/discord-coin-sync.js";
import { loadQuestAccounts, loadQuestGames, questGameId, questGameProblem } from "./lichess-quests.js";
import { replyWithPages } from "../../paged-reply.js";
import { canEmbedResult } from "../../command-utils.js";

const openClaims = new Set();
const gameCount = (quest) => quest.kind === "rapid" ? 2 : 1;
const claimUsage = (quest) =>
  `.claim ${quest.id} ${gameCount(quest) === 2 ? "<game-1-id> <game-2-id>" : "<game-id>"}`;
const countText = (count) => `${count} claim${count === 1 ? "" : "s"} left`;
const availability = ({ remaining, limit }) =>
  remaining ? `${remaining} of ${limit} spots left` : "Fully claimed";

function deadline({ expiresAt }) {
  const time = Math.floor(Date.parse(expiresAt) / 1000);
  return Number.isFinite(time) ? `<t:${time}:f> (<t:${time}:R>)` : "";
}

function showQuests(message, reply, quests) {
  const heading = "## Global quests";
  const instructions = "Submit rated Lichess game IDs or links from your linked account or one of its archived Lichess aliases. Games must start after the quest opens.";
  const useEmbed = canEmbedResult(message.channel);
  const pageSize = 3;
  const pageCount = Math.ceil(quests.length / pageSize);
  return replyWithPages(message, reply, {
    initialPage: 1,
    pageCount,
    render(page) {
      const cards = quests.slice((page - 1) * pageSize, page * pageSize);
      const header = [heading, instructions, pageCount > 1 ? `-# Page ${page} of ${pageCount}` : ""]
        .filter(Boolean).join("\n");
      if (!useEmbed) {
        const sections = cards.map((quest) => [
          `### ${quest.title}`,
          quest.description,
          `**${quest.reward} coins** · ${availability(quest)}`,
          quest.expiresAt ? `Ends ${deadline(quest)}` : "",
          quest.remaining ? `\`${claimUsage(quest)}\`` : "",
        ].filter(Boolean).join("\n"));
        return { content: [header, ...sections].join("\n\n") };
      }
      return {
        content: header,
        embeds: cards.map((quest) => ({
          title: quest.title,
          description: quest.description,
          color: 0x35858b,
          fields: [
            { name: "Reward", value: `${coinEmoji()} **${quest.reward} coins**`, inline: true },
            { name: "Claims", value: availability(quest), inline: true },
            ...(quest.expiresAt ? [{ name: "Ends", value: deadline(quest) }] : []),
            ...(quest.remaining ? [{ name: "Claim", value: `\`\`\`\n${claimUsage(quest)}\n\`\`\`` }] : []),
          ],
        })),
      };
    },
  });
}

export async function handleQuests(message, command, args, links, reply) {
  if (command === "quests" && args[0]?.toLowerCase() === "claim") {
    return handleQuests(message, "claim", args.slice(1), links, reply);
  }
  if (command === "quests" && !args.length) {
    const quests = await questApi.list();
    if (!quests.length) return reply(message, "There are no open global quests.");
    return showQuests(message, reply, quests);
  }
  if (command !== "claim" || args.length < 2 || args.length > 3) {
    return reply(message, "Use `.quests` to see the quests and their claim commands.");
  }
  const [rawQuest, ...games] = args;
  const gameIds = games.map(questGameId);
  if (!gameIds.every(Boolean) || new Set(gameIds).size !== gameIds.length) {
    return reply(message, "Submit a different Lichess game link or 8-character game ID for each game.");
  }
  const discordId = message.author.id;
  const username = links.get(discordId);
  if (!username) return reply(message, "Link your Atomic Puzzles account to claim a quest.");
  if (openClaims.has(discordId)) return reply(message, "I’m already checking your quest submission.");

  openClaims.add(discordId);
  try {
    const quests = await questApi.list();
    const quest = quests.find(({ id }) => id === rawQuest.toLowerCase());
    if (!quest) return reply(message, "That quest isn’t open. Use `.quests` for current quests.");
    if (!quest.remaining) return reply(message, "All claims for that quest have been taken.");
    if (gameCount(quest) !== gameIds.length) return reply(message, `Use \`${claimUsage(quest)}\`.`);

    const [accounts, records] = await Promise.all([loadQuestAccounts(username), loadQuestGames(gameIds)]);
    for (const id of gameIds) {
      const game = records.get(id);
      const problem = game
        ? await questGameProblem(quest, game, username, { accounts })
        : "Lichess couldn’t find this game.";
      if (problem) return reply(message, `\`${id}\` · ${problem}`);
    }
    const result = await questApi.claim(quest.id, discordId, username, gameIds);
    if (result.status === "claimed") {
      return reply(message,
        `**${quest.title}** completed. You received ${coinEmoji()} **${result.awarded}** · ${countText(result.remaining)}.`,
      );
    }
    if (result.status === "already_claimed") return reply(message, "You already claimed this quest.");
    if (result.status === "unlinked") return reply(message, "Your account link couldn’t be verified.");
    if (result.status === "full") return reply(message, "All claims for that quest have been taken.");
    if (result.status === "closed") return reply(message, "That quest has closed.");
    throw new Error("Invalid quest claim response.");
  } catch (error) {
    console.error("Global quest check failed:", error.message);
    return reply(message, "I couldn’t verify your quest right now. Try again in a minute.");
  } finally {
    openClaims.delete(discordId);
  }
}
