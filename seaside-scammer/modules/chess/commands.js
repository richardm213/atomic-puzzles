import { reply } from "../../command-utils.js";
import { handleQuizCommand } from "./quiz-commands.js";

export function handleChess(context, message, command, args) {
  return handleQuizCommand(context, message, command, args, reply);
}
