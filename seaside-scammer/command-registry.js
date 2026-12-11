import chess from "./modules/chess/manifest.js";
import economy from "./modules/economy/manifest.js";
import fishing from "./modules/fishing/manifest.js";
import gambling from "./modules/gambling/manifest.js";
import help from "./modules/help/manifest.js";
import quests from "./modules/quests/manifest.js";
import raffles from "./modules/raffles/manifest.js";

export const modules = [economy, gambling, chess, fishing, quests, raffles, help];
export const commands = new Map();
export const aliases = new Map();

for (const module of modules) {
  for (const [name, spec] of Object.entries(module.commands)) {
    if (commands.has(name) || aliases.has(name)) throw new Error(`Duplicate command: ${name}`);
    commands.set(name, { ...spec, module: module.id });
    for (const alias of spec.aliases ?? []) {
      if (commands.has(alias) || aliases.has(alias))
        throw new Error(`Duplicate command alias: ${alias}`);
      aliases.set(alias, name);
    }
  }
}

export const knownCommands = new Set(commands.keys());
export const resolveCommand = (name) => aliases.get(name) ?? name;
export const preservesCase = (command) => commands.get(command)?.preserveCase === true;

export function allowsDmCommand(command, args) {
  const permission = commands.get(command)?.dm;
  return typeof permission === "function" ? permission(args) : permission === true;
}
