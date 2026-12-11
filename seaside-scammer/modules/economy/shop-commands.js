import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, escapeMarkdown } from "discord.js";

import {
  isShopTextureKey,
  SHOP_CATALOG,
  SHOP_ITEM_COSTS,
  SHOP_REOPENS_AT,
  SHOP_TEXTURES_FOR_SALE,
} from "../../../shared/domain/coins.ts";
import { site } from "../../atomic-puzzles.js";
import { coinEmoji } from "../../coin-emoji.js";
import { buyShopItem } from "./discord-coin-sync.js";
import { replyWithPages } from "../../paged-reply.js";
import { canEmbedResult } from "../../command-utils.js";

const items = SHOP_CATALOG
  .filter(({ key }) => SHOP_TEXTURES_FOR_SALE || !isShopTextureKey(key))
  .map((item, index) => ({ ...item, cost: SHOP_ITEM_COSTS[item.key], number: index + 1 }));
const categories = { themes: "Themes", discord: "Discord", lichess: "Lichess", openings: "Openings" };
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
const shopClosed = () => Date.now() < Date.parse(SHOP_REOPENS_AT);
const openingQuotes = new Map();
const openingQuoteDuration = 10 * 60_000;

async function openingItems() {
  const response = await fetch(`${site}/api/openings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "catalog" }),
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Opening catalog returned HTTP ${response.status}.`);
  const { result } = await response.json();
  if (!Array.isArray(result)) throw new Error("Invalid opening catalog.");
  return result.map(({ id, title, price, version }, index) => ({
    key: id, name: title, cost: price, version, category: "openings", number: items.length + index + 1,
  }));
}

async function showShop(message, args, reply) {
  const [category] = args;
  if (args.length > 1 || (category && !Object.hasOwn(categories, category))) {
    return reply(message, "Use `.shop` or `.shop themes|discord|lichess|openings`.");
  }
  const catalog = category ? items.filter((item) => item.category === category) : [...items];
  let openingsUnavailable = false;
  if (!category || category === "openings") {
    try {
      const openings = await openingItems();
      const now = Date.now();
      for (const [user, quote] of openingQuotes) {
        if (quote.expiresAt <= now) openingQuotes.delete(user);
      }
      openingQuotes.set(message.author.id, { items: openings, expiresAt: now + openingQuoteDuration });
      catalog.push(...openings);
    } catch (error) {
      openingsUnavailable = true;
      console.error("Discord opening catalog unavailable:", error.message);
    }
  }
  if (!catalog.length) {
    return reply(message, openingsUnavailable ? "Opening listings are unavailable right now." : "There are no openings for sale.");
  }
  const useEmbed = canEmbedResult(message.channel);
  const pageSize = 4;
  const pageCount = Math.ceil(catalog.length / pageSize);
  return replyWithPages(message, reply, {
    initialPage: 1,
    pageCount,
    render(page) {
      const groups = new Map();
      for (const item of catalog.slice((page - 1) * pageSize, page * pageSize)) {
        const name = categories[item.category];
        const section = groups.get(name) ?? [];
        const label = item.name.length > 72 ? `${item.name.slice(0, 71)}…` : item.name;
        section.push(`**#${item.number} · ${escapeMarkdown(label)}** · ${coinEmoji()} ${format.format(item.cost)}\n\`.buy ${item.number}\``);
        groups.set(name, section);
      }
      const title = "Atomic Puzzles shop";
      const notice = [
        shopClosed() ? "The shop is temporarily closed." : "",
        openingsUnavailable ? "Opening listings are unavailable right now." : "",
        catalog.some((item) => item.category === "openings") ? "Opening numbers use your latest catalog and expire after 10 minutes." : "",
      ].filter(Boolean).join("\n");
      const fields = [...groups].map(([name, lines]) => ({ name, value: lines.join("\n\n") }));
      if (!useEmbed) return [`## ${title}`, notice, ...fields.map(({ name, value }) =>
        `### ${name}\n${value}`,
      )].filter(Boolean).join("\n\n");
      return {
        embeds: [{
          title, url: `${site}/shop`, color: 0x35858b, fields,
          ...(notice ? { description: notice } : {}),
          ...(pageCount > 1 ? { footer: { text: `Page ${page} of ${pageCount}` } } : {}),
        }],
      };
    },
  });
}

function chooseItem(args, user) {
  if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0])) return;
  const number = Number(args[0]);
  if (number <= items.length) return items[number - 1];
  const quote = openingQuotes.get(user);
  if (quote?.expiresAt > Date.now()) return quote.items[number - items.length - 1];
}

function purchaseMessage(result, item) {
  const name = escapeMarkdown(item.name);
  const opening = result.openingId ? ` [Open in your library](${site}/openings?opening=${result.openingId}).` : "";
  switch (result.status) {
    case "fulfilled":
      return `Purchased **${name}**.${opening || " Your theme is available in the site’s Theme settings."}`;
    case "pending":
      return `Your purchase of **${name}** is awaiting fulfillment. [View it in the site shop](${site}/shop).`;
    case "owned":
      return `You already have **${name}**.${opening}`;
    case "insufficient":
      return `You need ${format.format(item.cost)} coins to buy this item.`;
    case "patron_monthly_limit":
      return "You already requested Lichess Patron this month.";
    case "quote_changed":
      return "The item or its price changed. Check `.shop` and try again.";
    case "unlinked":
      return "Your Atomic Puzzles account link couldn’t be verified.";
    case "site_account_required":
      return `[Sign in to Atomic Puzzles](${site}/shop) once to finish setting up your shop account.`;
    case "unavailable":
      return "This item is no longer available.";
    default:
      throw new Error("Invalid Discord shop purchase response.");
  }
}

export async function handleShop(message, command, args, links, reply) {
  if (command === "shop") return showShop(message, args, reply);
  const user = message.author.id;
  const username = links.get(user);
  if (!username) return reply(message, "Link your Atomic Puzzles account to buy shop items.");
  const item = chooseItem(args, user);
  if (!item) return reply(message, "Use `.shop` to see current item numbers, then try `.buy 3`.");
  if (item.category !== "openings" && shopClosed()) {
    return reply(message, "The shop is temporarily closed.");
  }

  const controls = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("shop-confirm").setLabel("Confirm purchase").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("shop-cancel").setLabel("Cancel").setStyle(ButtonStyle.Secondary),
  );
  const prompt = await reply(
    message,
    `Buy **${escapeMarkdown(item.name)}** for ${coinEmoji()} **${format.format(item.cost)} coins**?`,
    [],
    [controls],
  );
  const decision = await prompt.awaitMessageComponent({
    componentType: ComponentType.Button,
    filter: ({ user: buyer, customId }) =>
      buyer.id === user && ["shop-confirm", "shop-cancel"].includes(customId),
    time: 60_000,
  }).catch(() => null);
  if (!decision) {
    await prompt.edit({ content: "Purchase confirmation expired.", components: [] }).catch(() => {});
    return;
  }
  const confirmed = decision.customId === "shop-confirm";
  await decision.update({ content: confirmed ? "Checking purchase…" : "Purchase canceled.", components: [] });
  if (!confirmed) return;

  let content;
  try {
    const result = await buyShopItem(message.id, user, username, item.key, item.cost, item.version);
    content = purchaseMessage(result, item);
  } catch (error) {
    console.error("Discord shop purchase failed:", error.message);
    content = `I couldn’t confirm the purchase. [Check your purchase history](${site}/shop) before trying again.`;
  }
  return decision.editReply({ content, allowedMentions: { parse: [] } });
}
