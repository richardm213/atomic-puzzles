import { createHmac, randomBytes } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import sharp from "sharp";

import { fishingCodeAlphabet, fishingCodeLength } from "./fishing-verification.js";

export const fishingCheckPrefix = "fish-check:";
const decoyCount = 4;
const cellCount = fishingCodeLength + decoyCount;
const cellWidth = 57;
const horizontalPadding = 10;
const width = cellCount * cellWidth + 2 * horizontalPadding;
const height = 150;
const artworkKey = randomBytes(32);

function renderCaptcha({ id, code }) {
  // Reposting a challenge uses the same distortions, so its noise cannot be
  // removed by averaging multiple images of the same answer.
  let draw = 0;
  const randomInt = (min, max) => {
    const bytes = createHmac("sha256", artworkKey).update(`${id}:${draw++}`).digest();
    return min + (bytes.readUInt32BE(0) % (max - min));
  };
  const positions = Array.from({ length: cellCount }, (_, index) => index);
  for (let index = 0; index < decoyCount; index++) {
    const swap = randomInt(index, positions.length);
    [positions[index], positions[swap]] = [positions[swap], positions[index]];
  }
  const decoys = new Set(positions.slice(0, decoyCount));
  const colors = ["#1b3944", "#373551", "#24453e", "#502f44"];
  const fonts = ["sans-serif", "serif", "monospace"];
  const interference = Array.from({ length: 13 }, (_, index) => {
    const start = randomInt(16, height - 16);
    return `<path d="M-4 ${start} Q${randomInt(52, width - 52)} ${randomInt(-35, height + 35)} ${width + 4} ${randomInt(0, height)}" fill="none" stroke="${colors[index % colors.length]}" stroke-width="${index < 3 ? 2 : 1}" opacity="${index < 3 ? ".48" : ".22"}"/>`;
  });
  let answerIndex = 0;
  const glyphs = Array.from({ length: cellCount }, (_, index) => {
    const decoy = decoys.has(index);
    const letter = decoy
      ? fishingCodeAlphabet[randomInt(0, fishingCodeAlphabet.length)]
      : code[answerIndex++];
    const x = horizontalPadding + cellWidth * (index + 0.5) + randomInt(-3, 4);
    const y = randomInt(43, 108);
    const transform = `rotate(${randomInt(-24, 25)}) skewX(${randomInt(-12, 13)})`;
    return `<g transform="translate(${x} ${y})">
      <ellipse rx="${randomInt(22, 26)}" ry="${randomInt(27, 32)}" fill="none" stroke="#344858"
        stroke-width="2.5"${decoy ? ' stroke-dasharray="4 5"' : ""}/>
      <text y="1" transform="${transform}" text-anchor="middle" dominant-baseline="central"
        font-family="${fonts[randomInt(0, fonts.length)]}" font-size="${randomInt(35, 43)}"
        font-weight="bold" fill="${colors[randomInt(0, colors.length)]}">${letter}</text>
    </g>`;
  });
  const specks = Array.from(
    { length: 160 },
    () =>
      `<circle cx="${randomInt(0, width)}" cy="${randomInt(0, height)}" r="${randomInt(1, 3)}" fill="#4d6771" opacity=".19"/>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#e4edee"/>
    ${specks.join("")}${interference.slice(3).join("")}${glyphs.join("")}${interference.slice(0, 3).join("")}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function requestFishingCaptcha(verification, message, reply) {
  const channel = message.channel;
  const botMember = channel?.guild?.members.me;
  if (
    channel?.type !== ChannelType.DM &&
    (!botMember || !channel.permissionsFor(botMember)?.has(PermissionFlagsBits.AttachFiles))
  ) {
    return reply(
      message,
      "To verify and keep fishing, use .fish in DMs or a channel that allows attachments.",
    );
  }
  const challenge = verification.prompt(message.author.id);
  if (!challenge) return reply(message, "You’re already verified. Use .fish to cast.");
  if (challenge.retryAt) {
    return reply(
      message,
      `Use your current fishing check, or request another <t:${Math.ceil(challenge.retryAt / 1000)}:R>.`,
    );
  }
  const button = new ButtonBuilder()
    .setCustomId(fishingCheckPrefix + challenge.id)
    .setLabel("Enter code")
    .setStyle(ButtonStyle.Primary);
  const attachment = await renderCaptcha(challenge);
  return reply(
    message,
    `Fishing check. Read the seven characters inside solid rings from left to right. Ignore dashed rings. Expires <t:${Math.ceil(challenge.expiresAt / 1000)}:R>.`,
    [{ attachment, name: "fishing-check.png", description: "Fishing verification image" }],
    [new ActionRowBuilder().addComponents(button)],
  );
}

export async function handleFishingCaptcha(verification, interaction) {
  if (!interaction.isButton() && !interaction.isModalSubmit()) return;
  const id = interaction.customId.slice(fishingCheckPrefix.length);
  const user = interaction.user.id;
  const respond = (content) =>
    interaction.reply({
      content,
      ...(interaction.inGuild() ? { flags: MessageFlags.Ephemeral } : {}),
    });
  if (!verification.hasChallenge(user, id)) {
    return respond(
      "This fishing check is expired or belongs to someone else. Use .fish for your own check.",
    );
  }
  if (interaction.isButton()) {
    const code = new TextInputBuilder()
      .setCustomId("code")
      .setLabel("Seven characters in solid rings")
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMinLength(fishingCodeLength)
      .setMaxLength(fishingCodeLength);
    return interaction.showModal(
      new ModalBuilder()
        .setCustomId(interaction.customId)
        .setTitle("Fishing verification")
        .addComponents(new ActionRowBuilder().addComponents(code)),
    );
  }
  const result = verification.submit(user, id, interaction.fields.getTextInputValue("code"));
  if (result.status === "passed") return respond("Verified for 30 minutes. Use .fish to cast.");
  if (result.status === "incorrect") {
    return respond(`That code didn’t match. Attempts left: ${result.remaining}.`);
  }
  if (result.status === "retry") {
    return respond(
      `That code is locked. Use .fish for a new one <t:${Math.ceil(result.retryAt / 1000)}:R>.`,
    );
  }
  return respond("This fishing check has expired. Use .fish for a new one.");
}
