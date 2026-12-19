import { reply } from "../../command-utils.js";
import { commandAdvice } from "../help/command-advice.js";
import { showFishing, showFishingPreview, showFishingRecords } from "./fishing-command.js";

export function handleFishing({ games }, message, command, args) {
  if (command === "fish") return showFishing(games, message, args, reply);
  if (command === "fipreview") return showFishingPreview(message, args, reply);
  if (command === "fishspot") return showFishing(games, message, ["spot", ...args], reply);
  if (command === "fishlevel") {
    if (args.length) return reply(message, commandAdvice("fishlevel"));
    return showFishing(games, message, ["level"], reply);
  }
  return showFishingRecords(games, message, args, reply, command);
}
