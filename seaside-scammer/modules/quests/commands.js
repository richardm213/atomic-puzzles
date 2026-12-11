import { reply } from "../../command-utils.js";
import { handleQuests } from "./quest-commands.js";

export function handleQuestCommands({ links }, message, command, args) {
  return handleQuests(message, command, args, links, reply);
}
