import { readFile } from "node:fs/promises";
import { ChannelType, PermissionFlagsBits } from "discord.js";

import { coinEmoji } from "../../coin-emoji.js";
import { commandAdvice } from "../help/command-advice.js";
import {
  catchConditions,
  fishingArtFile,
  fishingPearls,
  fishingSalvage,
  fishingSpots,
} from "./fishing-catalog.js";
import { fishingOdds, fishingRarities } from "./fishing.js";
import { requestFishingCaptcha } from "./fishing-captcha.js";
import { renderFishingLog } from "./fishing-log-art.js";
import { fishingConditions, fishingForecast } from "./fishing-world.js";
import { replyWithPages } from "../../paged-reply.js";
import { canEmbedResult } from "../../command-utils.js";

const coastalBlue = 0x35858b;
const catchColors = {
  Common: coastalBlue,
  Uncommon: 0x438bbc,
  Rare: 0x8664be,
  Exceptional: 0xc99440,
  Special: 0x49b8b7,
  Treasure: 0xd6a947,
};
const outcomeColors = { salvage: 0x637d83, coin: 0xc99440, empty: 0x657289 };
const weatherIcons = {
  Clear: "☀️",
  Rain: "🌧️",
  Storm: "⛈️",
  Snow: "❄️",
  Fog: "🌫️",
  Windy: "💨",
  Heatwave: "🌡️",
};
const spotIcons = { Ocean: "🌊", Lake: "🏞️", River: "🛶", Swamp: "🐊", Reef: "🪸" };
const applicationSpotIcons = new Map(
  (process.env.DISCORD_FISHING_SPOT_EMOJIS ?? "").split(",").flatMap((entry) => {
    const match = /^([a-z]+):(\d{17,20})$/.exec(entry.trim());
    return match ? [[match[1], `<:fishspot_${match[1]}:${match[2]}>`]] : [];
  }),
);
const weatherLabel = (weather) => [weatherIcons[weather], weather].filter(Boolean).join(" ");
const spotLabel = (spot) =>
  [applicationSpotIcons.get(spot?.toLowerCase()) ?? spotIcons[spot], spot]
    .filter(Boolean)
    .join(" ");
const percent = (value) => value > 0 && value < 0.0001 ? "<0.01%" : `${(100 * value).toFixed(2)}%`;
const countFormat = new Intl.NumberFormat("en-US");
const formatCount = (count) => countFormat.format(count);
const progressLabel = ({ level, xp, nextLevelXp, totalXp }) =>
  nextLevelXp === null
    ? `Level ${level} (max) · ${formatCount(totalXp)} total XP`
    : `Level ${level} · ${formatCount(xp)}/${formatCount(nextLevelXp)} XP`;
const xpBar = ({ xp, nextLevelXp }) => {
  const width = 10;
  const filled = nextLevelXp === null ? width : Math.floor((xp / nextLevelXp) * width);
  return `\`${"█".repeat(filled)}${"░".repeat(width - filled)}\``;
};
const castProgressLabel = ({ xpEarned, progress }) =>
  `+${formatCount(xpEarned)} XP · ${progressLabel(progress)}`;
const coinReward = (coins) => `${coinEmoji()} **+${formatCount(coins)} coin${coins === 1 ? "" : "s"}**`;
const castRewards = ({ coins, levelUpCoins }) => [
  coins ? coinReward(coins) : "",
  levelUpCoins ? `${coinReward(levelUpCoins)} for leveling up` : "",
].filter(Boolean).join("\n");
function catchTitle({ kind, name, icon }) {
  if (kind === "treasure") return `${icon} Treasure found! ${name}`;
  if (name) return name;
  return kind === "coin" ? "Coin found" : "Nothing on the line";
}
const fishingChannel = (channel) => (channel?.isThread?.() ? channel.parent : channel);
const catchCatalog = new Map([
  ...Object.values(fishingSpots).flatMap(({ name: spot, fish, special, treasures }) => [
    ...fish.flatMap((names, index) =>
      names.map((name) => [name, { spot, rarity: fishingRarities[index] }]),
    ),
    ...(special ? [[special, { spot, rarity: "Special" }]] : []),
    ...treasures.map(({ name, coins }) => [name, { spot, rarity: "Treasure", coins }]),
  ]),
  ...fishingSalvage.map(({ name, spot, coins }) => [
    name, { salvage: true, spot: fishingSpots[spot]?.name, coins },
  ]),
]);
const catchNameKey = (name) => name.trim().toLowerCase().replace(/\s+/g, " ").replaceAll("’", "'");

async function fishingAttachment(catchItem, description) {
  const name = fishingArtFile(catchItem);
  try {
    const attachment = await readFile(new URL(`../../assets/fishing/${name}`, import.meta.url));
    return { attachment, name, description };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

export async function showFishingPreview(message, args, reply) {
  const query = catchNameKey(args.join(" "));
  if (!query) return reply(message, commandAdvice("fipreview"));
  const found = [...catchCatalog].find(([name]) => catchNameKey(name) === query);
  if (!found) return reply(message, "No catch has that exact name.");

  const [name, { spot, rarity, salvage, coins }] = found;
  const channel = message.channel;
  const botMember = channel?.guild?.members.me;
  const canAttach = channel?.type === ChannelType.DM ||
    (botMember && channel.permissionsFor(botMember)?.has(PermissionFlagsBits.AttachFiles));
  const file = canAttach
    ? await fishingAttachment({ name, kind: rarity === "Treasure" ? "treasure" : undefined }, name)
    : null;
  const details = [spot ? spotLabel(spot) : undefined, rarity ?? (salvage ? "Salvage" : undefined)]
    .filter(Boolean).join(" · ");
  const reward = coins ? `Reward · ${coinEmoji()} **${formatCount(coins)} coins**` : "";
  const description = [details, reward].filter(Boolean).join("\n");
  if (!canEmbedResult(channel)) {
    return reply(message, [`**${name}**`, description].filter(Boolean).join("\n"), file ? [file] : []);
  }
  return reply(message, undefined, file ? [file] : [], [], [{
    title: name,
    description,
    color: catchColors[rarity] ?? outcomeColors.salvage,
    ...(file ? { image: { url: `attachment://${file.name}` } } : {}),
  }]);
}

function angler(message) {
  const name = message.member?.displayName ?? message.author.globalName ?? message.author.username;
  const icon_url = message.member?.displayAvatarURL?.() ?? message.author.displayAvatarURL?.();
  return name ? { name, icon_url } : undefined;
}

function conditionsFields({ spot, weather, time }) {
  return [
    { name: "Spot", value: spotLabel(spot), inline: true },
    ...(weather ? [{ name: "Weather", value: weatherLabel(weather), inline: true }] : []),
    ...(time ? [{ name: "Time of day", value: time, inline: true }] : []),
  ];
}

function catalogName(name) {
  const conditions = catchConditions.get(name);
  if (!conditions) return name;
  const labels = [conditions.time?.join(" or "), conditions.weather?.join(" or ")];
  return `${name} (${labels.filter(Boolean).join(" · ")})`;
}

function showCatalog(message, reply, author, useEmbed) {
  const pages = Object.entries(fishingSpots).map(([spot, { name, fish, special, treasures }]) => ({
    title: `${spotLabel(name)} catches`,
    fields: [
      ...fish.map((names, index) => ({
        name: fishingRarities[index],
        value: names.map(catalogName).join(", "),
      })),
      ...(special ? [{ name: "Special", value: catalogName(special) }] : []),
      {
        name: "Treasure",
        value: treasures.map(({ icon, name, coins, unlockLevel, oneIn }) =>
          `${icon} ${name} · ${formatCount(coins)} coins · Level ${unlockLevel} · 1 in ${formatCount(oneIn)}`,
        ).join("\n"),
      },
      ...fishingPearls.filter((pearl) => pearl.spot === spot).map(({ name, coins }) => ({
        name: "Pearl",
        value: `${name} · ${formatCount(coins)} coins`,
      })),
    ],
  }));
  pages.push({
    title: "Salvage",
    description: fishingSalvage.filter(({ spot }) => !spot).map(({ name }) => name).join(", "),
  });
  return replyWithPages(message, reply, {
    initialPage: 1,
    pageCount: pages.length,
    render(page) {
      const { title, fields = [], description } = pages[page - 1];
      if (!useEmbed) {
        return [
          `## ${title}`,
          ...fields.map(({ name, value }) => `**${name}** · ${value}`),
          description,
        ]
          .filter(Boolean)
          .join("\n");
      }
      return {
        embeds: [
          {
            author,
            title,
            fields,
            description,
            color: coastalBlue,
            footer: { text: `Fishing catalog · ${page}/${pages.length}` },
          },
        ],
      };
    },
  });
}

function showSpot(games, message, reply, author, useEmbed, args) {
  const channel = fishingChannel(message.channel);
  const id = channel?.id ?? message.channelId;
  const selection = args[1];
  if (selection) {
    if (
      !id ||
      !message.member ||
      !channel?.permissionsFor(message.member)?.has(PermissionFlagsBits.ManageChannels)
    ) {
      return reply(message, "You need Manage Channels to change this fishing spot.");
    }
    if (selection !== "auto" && !Object.hasOwn(fishingSpots, selection)) {
      return reply(message, "Use `.fi spot ocean|lake|river|swamp|reef|auto`.");
    }
    games.setFishingSpot(id, selection);
  }
  const spot = fishingSpots[games.fishingSpot(id, channel?.name)].name;
  const now = Date.now();
  const fields = conditionsFields({ spot, ...fishingConditions(now) });
  const forecast = fishingForecast(now)
    .map(({ weather, startsAt }) => `<t:${startsAt / 1000}:t> · ${weatherLabel(weather)}`)
    .join("\n");
  fields.push({ name: "Forecast", value: forecast });
  if (!useEmbed)
    return reply(message, fields.map(({ name, value }) => `**${name}** · ${value}`).join("\n"));
  return reply(
    message,
    undefined,
    [],
    [],
    [
      {
        author,
        title: "Fishing conditions",
        fields,
        color: coastalBlue,
      },
    ],
  );
}

function showFishingLog(games, message, reply, initialPage) {
  const user = message.author.id;
  const catches = new Map(
    games.fishingCollection(user).map(({ name, catches }) => [name, catches]),
  );
  const entries = new Map(catchCatalog);
  for (const name of catches.keys()) {
    if (!entries.has(name)) entries.set(name, {});
  }
  const log = [...entries];
  const pageSize = 9;
  const pageCount = Math.max(1, Math.ceil(log.length / pageSize));
  if (initialPage > pageCount) return reply(message, `Choose a page from 1 to ${pageCount}.`);
  const author = angler(message);
  const useEmbed = canEmbedResult(message.channel);
  const channel = message.channel;
  const useArt = useEmbed &&
    channel.permissionsFor(channel.guild.members.me)?.has(PermissionFlagsBits.AttachFiles);
  const description = `**${progressLabel(games.fishingProgress(user))}** · **${catches.size}/${log.length}** discovered`;

  return replyWithPages(message, reply, {
    initialPage,
    pageCount,
    async render(page) {
      const start = (page - 1) * pageSize;
      const entries = log.slice(start, start + pageSize).map(([name, { spot, salvage, rarity }]) => {
        const count = catches.get(name);
        if (!count) return { count: null };
        const conditions = catchConditions.get(name);
        return {
          name,
          spot,
          habitat: spot ?? (salvage ? "Salvage" : undefined),
          rarity,
          conditions: [conditions?.time?.join("/"), conditions?.weather?.join("/")]
            .filter(Boolean).join(" · "),
          count: `×${countFormat.format(count)}`,
        };
      });
      const field = ({ name, count, spot, habitat, rarity, conditions }) => ({
        name,
        value: [count, [spot ? spotLabel(spot) : habitat, rarity].filter(Boolean).join(" · "), conditions]
          .filter(Boolean).join("\n"),
        inline: true,
      });
      const fields = entries.map((entry) =>
        entry.count ? field(entry) : { name: "?", value: "\u200b", inline: true },
      );
      if (!useEmbed) {
        const rows = fields.map(({ name, value }) =>
          name === "?" ? "?" : `**${name}** · ${value.replaceAll("\n", " · ")}`,
        );
        return ["**Fishing log**", description, ...rows].join("\n");
      }
      const embed = {
        author,
        title: "Fishing log",
        description,
        color: coastalBlue,
        footer: { text: `Page ${page} of ${pageCount}` },
      };
      if (useArt && entries.length) {
        try {
          const attachment = await renderFishingLog(entries);
          const name = "fishing-log.png";
          const discovered = entries.filter(({ count }) => count);
          const alt = discovered.map((entry) =>
            [entry.name, entry.count, entry.habitat, entry.rarity, entry.conditions].filter(Boolean).join(" · "),
          );
          const unknown = entries.length - discovered.length;
          if (unknown) alt.push(`${unknown} undiscovered slots shown as question marks`);
          embed.image = { url: `attachment://${name}` };
          return { embeds: [embed], files: [{ attachment, name, description: alt.join("\n").slice(0, 1024) }] };
        } catch (error) {
          console.error("Could not render the fishing log:", error.message);
        }
      }
      return { embeds: [{ ...embed, fields }], files: [] };
    },
  });
}

export function showFishingRecords(games, message, args, reply, command) {
  const [pageArg = "1"] = args;
  if (args.length > 1 || !/^[1-9]\d*$/.test(pageArg)) {
    return reply(message, commandAdvice(command));
  }

  const initialPage = Number(pageArg);
  if (command === "fishlist") return showFishingLog(games, message, reply, initialPage);

  const entries = games.fishingLeaderboard();
  if (!entries.length) return reply(message, "No catches on the leaderboard yet.");

  const pageSize = 10;
  const pageCount = Math.ceil(entries.length / pageSize);
  if (initialPage > pageCount) return reply(message, `Choose a page from 1 to ${pageCount}.`);
  const useEmbed = canEmbedResult(message.channel);
  const title = "Fishing leaderboard";
  const summary = "Ranked by unique catches, then total catches.";

  return replyWithPages(message, reply, {
    initialPage,
    pageCount,
    render(page) {
      const start = (page - 1) * pageSize;
      const rows = entries
        .slice(start, start + pageSize)
        .map(
          (entry, index) =>
            `**${start + index + 1}.** <@${entry.userId}> · **${countFormat.format(entry.uniqueCatches)}** unique · ${countFormat.format(entry.totalCatches)} total`,
        )
        .join("\n");
      const footer = `Page ${page} of ${pageCount}`;
      const allowedMentions = { parse: [] };
      return useEmbed
        ? {
            allowedMentions,
            embeds: [
              {
                author: angler(message),
                title,
                color: coastalBlue,
                description: `${summary}\n\n${rows}`,
                footer: { text: footer },
              },
            ],
          }
        : {
            allowedMentions,
            content: `**${title}**\n${summary}\n\n${rows}\n-# ${footer}`,
          };
    },
  });
}

function showOdds(message, reply, author, useEmbed, level, spot) {
  const conditions = fishingConditions();
  const { outcomes, rarities, special, treasures, pearls } = fishingOdds(spot, level, conditions);
  const context = `${fishingSpots[spot].name} · ${conditions.time} · ${conditions.weather} · Level ${level}`;
  const outcomeLines = outcomes.map(({ name, chance }) => `${name} · **${percent(chance)}**`);
  const rarityLines = rarities.map(
    ({ name, unlockLevel, chance, castChance }) =>
      unlockLevel && level < unlockLevel
        ? `${name} · Unlocks at level ${unlockLevel}`
        : `${name} · ${percent(chance)} of fish catches · **${percent(castChance)}** per cast`,
  );
  if (special) {
    outcomeLines.push(`Special fish · **${percent(special.castChance)}**`);
    const detail = special.castChance
      ? `${percent(special.castChance)} per cast`
      : "Unavailable in current conditions";
    rarityLines.push(`Special · ${catalogName(special.name)} · **${detail}**`);
  }
  const treasureLines = treasures.map(({ name, icon, coins, unlockLevel, castChance }) => {
    const detail = castChance
      ? `**1 in ${formatCount(Math.round(1 / castChance))}** per cast`
      : `Unlocks at level ${unlockLevel}`;
    return `${icon} ${name} · ${formatCount(coins)} coins · ${detail}`;
  });
  const pearlLines = pearls.map(({ name, coins, castChance }) =>
    `${name} · ${formatCount(coins)} coins · **about 1 in ${formatCount(Math.round(1 / castChance))}** per cast`,
  );
  if (!useEmbed) {
    return reply(
      message,
      [
        `**Fishing odds**\n${context}`,
        ...outcomeLines,
        "",
        "**Fish rarity**",
        ...rarityLines,
        "",
        "**Treasure**",
        ...treasureLines,
        ...(pearlLines.length ? ["", "**Pearls**", ...pearlLines] : []),
      ].join("\n"),
    );
  }
  return reply(
    message,
    undefined,
    [],
    [],
    [
      {
        author,
        title: "Fishing odds",
        color: coastalBlue,
        fields: [
          { name: "Outcomes per cast", value: outcomeLines.join("\n") },
          { name: "Fish rarity", value: rarityLines.join("\n") },
          { name: "Treasure", value: treasureLines.join("\n") },
          ...(pearlLines.length ? [{ name: "Pearls", value: pearlLines.join("\n") }] : []),
        ],
        footer: { text: context },
      },
    ],
  );
}

async function catchCard(cast, message, author) {
  const title = catchTitle(cast);
  const fields = conditionsFields(cast);
  if (cast.rarity) fields.push({ name: "Rarity", value: cast.rarity, inline: true });
  if (cast.xpEarned) {
    fields.push({
      name: cast.levelUp ? "Level up!" : "Fishing progress",
      value: castProgressLabel(cast),
      inline: true,
    });
  }

  const files = [];
  const embed = {
    author,
    title,
    fields,
    color: catchColors[cast.rarity] ?? outcomeColors[cast.kind],
    description: castRewards(cast) || undefined,
  };
  const channel = message.channel;
  if (channel.permissionsFor(channel.guild.members.me)?.has(PermissionFlagsBits.AttachFiles)) {
    const file = await fishingAttachment(cast, title);
    if (file) {
      files.push(file);
      embed.thumbnail = { url: `attachment://${file.name}` };
    }
  }
  return { embeds: [embed], files };
}

export async function showFishing(games, message, args, reply) {
  const author = angler(message);
  const useEmbed = canEmbedResult(message.channel);
  const user = message.author.id;
  if (args[0] === "spot" && args.length <= 2) {
    return showSpot(games, message, reply, author, useEmbed, args);
  }
  if (args.length > 1) return reply(message, commandAdvice("fish"));
  if (args[0] === "catalog") return showCatalog(message, reply, author, useEmbed);
  if (args[0] === "odds") {
    const channel = fishingChannel(message.channel);
    const spot = games.fishingSpot(channel?.id ?? message.channelId, channel?.name);
    return showOdds(message, reply, author, useEmbed, games.fishingProgress(user).level, spot);
  }
  if (args[0] === "level" || args[0] === "skill") {
    const progress = games.fishingProgress(user);
    const description = `**${progressLabel(progress)}**\n${xpBar(progress)}`;
    if (!useEmbed) return reply(message, `🎣 Fishing · ${description}`);
    return reply(
      message,
      undefined,
      [],
      [],
      [
        {
          author,
          title: "Fishing level",
          description,
          color: coastalBlue,
        },
      ],
    );
  }
  if (args.length) return reply(message, commandAdvice("fish"));

  const channel = fishingChannel(message.channel);
  const spot = games.fishingSpot(channel?.id ?? message.channelId, channel?.name);
  let pending;
  const onCast = useEmbed
    ? (conditions) => {
        pending = Promise.resolve()
          .then(() =>
            message.reply({
              embeds: [
                {
                  author,
                  title: "Line in the water",
                  color: coastalBlue,
                  fields: conditionsFields(conditions),
                },
              ],
              allowedMentions: { parse: [], repliedUser: false },
              nonce: `f${message.id}`,
              enforceNonce: true,
            }),
          )
          .catch(() => null);
      }
    : undefined;

  try {
    const cast = await games.fish(message.id, user, spot, message.createdTimestamp, onCast, message.channelId);
    if (cast.verificationRequired) {
      return requestFishingCaptcha(games.fishingVerification, message, reply);
    }
    if (!useEmbed) {
      if (cast.error) return reply(message, cast.error);
      const detail = [spotLabel(cast.spot), weatherLabel(cast.weather), cast.time, cast.rarity]
        .filter(Boolean)
        .join(" · ");
      const result = catchTitle(cast);
      const progress = cast.xpEarned
        ? `\n${cast.levelUp ? "Level up! " : ""}**${castProgressLabel(cast)}**`
        : "";
      const title = cast.kind === "treasure"
        ? `**${result}** · ${detail}`
        : `🎣 **${detail}** · ${result}`;
      const headline = [title, castRewards(cast)].filter(Boolean).join(" · ");
      return reply(message, headline + progress);
    }

    const payload = cast.error
      ? { content: cast.error, embeds: [], files: [] }
      : await catchCard(cast, message, author);
    const waiting = await pending;
    if (waiting?.edit) {
      const edited = await waiting.edit(payload).catch(() => null);
      if (edited) return edited;
      await waiting.delete?.().catch(() => {});
    }
    return reply(message, payload.content, payload.files, [], payload.embeds);
  } catch (error) {
    const waiting = await pending;
    await waiting?.delete?.().catch(() => {});
    throw error;
  }
}
