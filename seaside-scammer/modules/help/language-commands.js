import { ChannelType, escapeMarkdown } from "discord.js";

import { canEmbedResult, noMentions, reply } from "../../command-utils.js";
import { replyWithPages } from "../../paged-reply.js";

const dictionaryUrl = "https://api.urbandictionary.com/v0/define";
const translationUrl = "https://api.mymemory.translated.net/get";
const maxTranslationBytes = 500;
const labels = new Intl.DisplayNames(["en"], { type: "language" });
const count = new Intl.NumberFormat("en-US");

function shorten(text, length) {
  if (text.length <= length) return text;
  return (
    text
      .slice(0, length - 1)
      .replace(/[\uD800-\uDBFF]$/, "")
      .trimEnd() + "…"
  );
}

function definitionText(text, length) {
  const cleaned = text
    .replace(/\r\n?/g, "\n")
    .replace(/\[([^\[\]\n]+)\]/g, "$1")
    .replace(/[ \t]+(?=\n)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return shorten(escapeMarkdown(cleaned), length);
}

function entryLink(permalink) {
  if (typeof permalink !== "string") return;
  const url = URL.parse(permalink);
  if (
    url &&
    ["http:", "https:"].includes(url.protocol) &&
    /(?:^|\.)(?:urbandictionary\.com|urbanup\.com)$/.test(url.hostname) &&
    !url.username &&
    !url.password &&
    url.href.length <= 512
  ) {
    url.protocol = "https:";
    return url.href;
  }
}

async function fetchJson(endpoint, params) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(7_000) });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

function dictionaryPage(entry, term, page, total, useEmbed) {
  const word = definitionText(
    typeof entry.word === "string" && entry.word.trim() ? entry.word : term,
    useEmbed ? 256 : 180,
  );
  const definition = definitionText(entry.definition, useEmbed ? 3700 : 900);
  const example =
    typeof entry.example === "string" ? definitionText(entry.example, useEmbed ? 1020 : 280) : "";
  const url = entryLink(entry.permalink);
  const votes = [
    Number.isSafeInteger(entry.thumbs_up) &&
      entry.thumbs_up > 0 &&
      `↑ ${count.format(entry.thumbs_up)}`,
    Number.isSafeInteger(entry.thumbs_down) &&
      entry.thumbs_down > 0 &&
      `↓ ${count.format(entry.thumbs_down)}`,
  ].filter(Boolean);
  const footer = ["Urban Dictionary", `${page}/${total}`, ...votes].join(" · ");
  if (!useEmbed) {
    return {
      content: [
        url ? `[**${word}**](<${url}>)` : `**${word}**`,
        definition,
        example &&
          `**Example**\n${shorten(
            example
              .split("\n")
              .map((line) => `> ${line}`)
              .join("\n"),
            285,
          )}`,
        `-# ${footer}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      allowedMentions: noMentions,
    };
  }

  return {
    embeds: [
      {
        title: word,
        ...(url ? { url } : {}),
        description: definition,
        ...(example ? { fields: [{ name: "Example", value: `>>> ${example}` }] } : {}),
        color: 0x458897,
        footer: { text: footer },
      },
    ],
  };
}

async function urbanDictionary(message, args) {
  const term = args.join(" ").trim();
  if (!term) return reply(message, "Use `.ud <term>`.");
  let entries;
  try {
    const { list } = await fetchJson(dictionaryUrl, { term });
    if (!Array.isArray(list)) throw new Error("Unexpected Urban Dictionary response");
    entries = list.filter(
      (entry) => typeof entry?.definition === "string" && entry.definition.trim(),
    );
  } catch {
    return reply(message, "Urban Dictionary is unavailable. Try again shortly.");
  }
  if (!entries.length) return reply(message, "Urban Dictionary has no results for that term.");
  const useEmbed = message.channel?.type === ChannelType.DM || canEmbedResult(message.channel);
  return replyWithPages(message, reply, {
    initialPage: 1,
    pageCount: entries.length,
    render: (page) => dictionaryPage(entries[page - 1], term, page, entries.length, useEmbed),
  });
}

function languageCode(value) {
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(value ?? "")) return;
  try {
    return Intl.getCanonicalLocales(value)[0];
  } catch {
    return;
  }
}

async function translate(message, [from, to, ...words]) {
  const source = languageCode(from);
  const target = languageCode(to);
  const input = words.join(" ").trim();
  if (!source || !target || !input) {
    return reply(
      message,
      "Use `.trans <from> <to> <text>`, for example `.trans en es Where is the station?`.",
    );
  }
  if (Buffer.byteLength(input, "utf8") > maxTranslationBytes) {
    return reply(message, "Translations are limited to 500 bytes. Try a shorter passage.");
  }

  let output = input;
  if (source !== target) {
    try {
      const result = await fetchJson(translationUrl, { q: input, langpair: `${source}|${target}` });
      if (Number(result.responseStatus) === 429 || result.quotaFinished === true) {
        return reply(message, "The translation service has reached its quota. Try again later.");
      }
      if (Number(result.responseStatus) !== 200 || !result.responseData?.translatedText?.trim()) {
        return reply(
          message,
          "That translation didn’t come through. Check the language codes and try again.",
        );
      }
      output = result.responseData.translatedText;
    } catch {
      return reply(message, "Translation is unavailable. Try again shortly.");
    }
  }

  return reply(
    message,
    `**${labels.of(source)} → ${labels.of(target)}**\n${shorten(escapeMarkdown(output), 1850)}`,
  );
}

export function handleLanguageCommand(message, command, args) {
  return command === "ud" ? urbanDictionary(message, args) : translate(message, args);
}
