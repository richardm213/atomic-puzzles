import { discordMemberNames, linkedGuildMember } from "./accounts.js";
import { archiveQuery } from "../../atomic-puzzles.js";
import { archiveNicknames, nicknameAccount } from "../chess/elo-archive.js";
import { replyWithPages } from "../../paged-reply.js";

const code = (text) => `\`${text.replaceAll("\`", "'").replace(/\s+/g, " ")}\``;
const usage = "Use `.alias <name or @member>`.";
const loadAliases = (username) => archiveQuery({ resource: "aliases", username });

function distinctAlts(rows, canonical) {
  const seen = new Set([canonical]);
  const names = [];
  for (const { alias } of rows) {
    if (!alias || seen.has(alias.toLowerCase())) continue;
    seen.add(alias.toLowerCase());
    names.push(alias);
  }
  return names;
}

function aliasPages(header, alts) {
  if (!alts.length) return [`${header}\n**Alts** · None in the archive`];
  const pages = [];
  let page = header + "\n**Alts** · ";
  for (const alias of alts) {
    const label = code(alias);
    if (page.length + label.length + 2 > 1850) {
      pages.push(page);
      page = "**Alts continued** · ";
    }
    if (!page.endsWith(" · ")) page += ", ";
    page += label;
  }
  pages.push(page);
  return pages;
}

export async function findAliasOwner(links, message, query, load = loadAliases) {
  const mention = /^<@!?(\d{17,20})>$/.exec(query)?.[1];
  if (mention) {
    const member =
      message.mentions?.members?.get(mention) ??
      (await message.guild?.members.fetch(mention).catch(() => null));
    const canonical = member && links?.get(mention);
    return canonical ? { canonical, member } : {};
  }

  const nickname = query.toLowerCase();
  const registered = nicknameAccount(nickname);
  const [archive, search] = await Promise.all([
    load(registered ?? query),
    message.guild?.members.search({ query, limit: 25 }).catch(() => null),
  ]);
  const owners = new Map();
  const archiveName = archive[0]?.username?.toLowerCase() ?? registered;
  if (archiveName) owners.set(archiveName, undefined);
  for (const candidate of search?.values() ?? []) {
    if (!discordMemberNames(candidate).some((name) => name.toLowerCase() === nickname)) continue;
    const name = links?.get(candidate.id);
    if (name) owners.set(name, candidate);
  }

  if (owners.size !== 1) return { alternatives: [...owners.keys()] };
  const [[canonical, member]] = owners;
  return { canonical, member, rows: archiveName === canonical ? archive : undefined };
}

export async function showAliases(links, message, args, reply, load = loadAliases) {
  const query = args.join(" ").trim();
  if (!query || query.length > 100) return reply(message, usage);
  let {
    canonical,
    member,
    rows,
    alternatives = [],
  } = await findAliasOwner(links, message, query, load);
  if (alternatives.length > 1) {
    return reply(
      message,
      `${code(query)} matches ${alternatives.map(code).join(", ")}. Try a main account or @member.`,
    );
  }
  if (!canonical) {
    return reply(message, `No linked player or archived alias found for ${code(query)}.`);
  }

  rows ??= await load(canonical);
  canonical = rows[0]?.username?.toLowerCase() ?? canonical;
  member ??= await linkedGuildMember(message.guild, links, canonical);
  const nicknames = new Set(
    [discordMemberNames(member)[0], ...archiveNicknames(canonical)].filter(Boolean),
  );
  const header = `**${canonical.replaceAll("_", "\\_")}**\n**Nickname** · ${nicknames.size ? [...nicknames].map(code).join(", ") : "None linked here"}`;
  const pages = aliasPages(header, distinctAlts(rows, canonical));
  if (pages.length === 1) return reply(message, pages[0]);
  return replyWithPages(message, reply, {
    initialPage: 1,
    pageCount: pages.length,
    render: (page) => pages[page - 1],
  });
}
