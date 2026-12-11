import { AttachmentBuilder } from "discord.js";

import { reply } from "../../command-utils.js";
import { coinEmotes, coinStyles } from "./casino-rules.js";
import { renderCoinFlips } from "./coin-art.js";

const styleUsage = `.bf style <${coinStyles.join("|")}>`;
const faceUsage = `.flip set <heads|tails> <${coinEmotes.join("|")}|default>`;

export async function configureCoin(games, message, [action, ...args]) {
  const user = message.author.id;
  if (action === "set") {
    const [side, emote] = args;
    if (
      args.length !== 2 ||
      (side !== "heads" && side !== "tails") ||
      (emote !== "default" && !coinEmotes.includes(emote))
    ) {
      return reply(message, `Use \`${faceUsage}\`.`);
    }
    games.setCoinFace(user, side, emote);
  } else if (args.length) {
    if (args.length !== 1 || !coinStyles.includes(args[0])) {
      return reply(message, `Use \`${styleUsage}\`.`);
    }
    games.setCoinStyle(user, args[0]);
  }

  const appearance = games.coinAppearance(user);
  const { style, heads, tails } = appearance;
  const label = `**${style}** · Heads: ${heads ?? "default"} · Tails: ${tails ?? "default"}`;
  const preview = new AttachmentBuilder(await renderCoinFlips(["heads", "tails"], appearance), {
    name: "coin-style.png",
    description: "Heads on the left, tails on the right",
  });
  return reply(message, `${label}\n\`${styleUsage}\`\n\`${faceUsage}\``, [preview]);
}
