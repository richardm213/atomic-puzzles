import { commands, modules, resolveCommand } from "../../command-registry.js";
import { reply } from "../../command-utils.js";
import { replyWithPages } from "../../paged-reply.js";
import { handleGameControls } from "./game-controls.js";
import { handleLanguageCommand } from "./language-commands.js";

function showModules(message) {
  return reply(
    message,
    [
      "## Command modules",
      ...modules.map(
        ({ id, title, description }) => `**${title}** · \`.commands ${id}\`\n${description}`,
      ),
      "Use `.help <command>` for usage and examples.",
    ].join("\n\n"),
  );
}

function findModule(name) {
  const exact = modules.find(({ id, title }) => id === name || title.toLowerCase() === name);
  if (exact) return exact;
  const matches = modules.filter(({ id }) => id.startsWith(name));
  if (matches.length === 1) return matches[0];
}

function showModule(message, module) {
  const entries = Object.entries(module.commands);
  const pageSize = 10;
  return replyWithPages(message, reply, {
    initialPage: 1,
    pageCount: Math.ceil(entries.length / pageSize),
    render(page) {
      const start = (page - 1) * pageSize;
      return [
        `## ${module.title}`,
        ...entries
          .slice(start, start + pageSize)
          .map(([, { usage, summary }]) => `\`${usage[0]}\` · ${summary}`),
      ].join("\n");
    },
  });
}

function showCommand(message, name, spec) {
  const [usage, example] = spec.usage;
  const aliases = spec.aliases?.map((alias) => `\`.${alias}\``).join(", ");
  return reply(
    message,
    [
      `## .${name}`,
      spec.summary,
      `**Usage** · \`${usage}\``,
      example && `**Example** · \`${example}\``,
      aliases && `**Aliases** · ${aliases}`,
      ...(spec.details ?? []),
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

export function handleUtility(context, message, command, args) {
  if (command === "ud" || command === "trans") return handleLanguageCommand(message, command, args);
  if (!["help", "modules", "commands"].includes(command)) {
    return handleGameControls(context, message, command, args);
  }
  if (!args.length) return showModules(message);
  if (args.length !== 1 || command === "modules") {
    return reply(message, "Use `.modules`, `.commands <module>`, or `.help <command>`.");
  }
  const [topic] = args;
  const name = resolveCommand(topic.replace(/^\./, ""));
  const spec = commands.get(name);
  if (command === "help" && spec) return showCommand(message, name, spec);

  const numbered =
    command === "help" && /^\d+$/.test(topic) ? modules[Number(topic) - 1] : undefined;
  const module = numbered ?? findModule(topic);
  if (module) return showModule(message, module);
  return reply(message, "I couldn’t find that topic. Use `.modules` to see the available modules.");
}
