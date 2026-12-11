import sharp from "sharp";

import { baccaratTotal, blackjackTotal, describeCard } from "./casino-rules.js";

const cardWidth = 72;
const cardHeight = 100;
const font = "DejaVu Sans, Arial, sans-serif";

function label(value, x, y, size, fill = "#edf5ed", weight = 600, align = "start") {
  return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${align}">${value}</text>`;
}

function cardFace(card, x, y, scale) {
  if (card === null) {
    return `<g transform="translate(${x} ${y}) scale(${scale})">
      <rect width="${cardWidth}" height="${cardHeight}" rx="9" fill="#193e49" stroke="#7aa69c"/>
      <rect x="5" y="5" width="62" height="90" rx="5" fill="url(#back)" stroke="#51796f"/>
      <path d="M36 31 52 50 36 69 20 50Z" fill="#254b56" stroke="#9ab3a5"/>
      <circle cx="36" cy="50" r="5" fill="none" stroke="#d9c18a"/>
    </g>`;
  }

  const face = describeCard(card);
  const rank = face.slice(0, -1);
  const suit = face.slice(-1);
  const ink = suit === "♥" || suit === "♦" ? "#962f44" : "#202c37";
  const corner = label(rank, 9, 22, 17, ink, 800) + label(suit, 9, 38, 14, ink, 700);
  return `<g transform="translate(${x} ${y}) scale(${scale})">
    <rect y="3" width="${cardWidth}" height="${cardHeight}" rx="9" fill="#090f14" opacity=".35"/>
    <rect width="${cardWidth}" height="${cardHeight}" rx="9" fill="#f8f0df" stroke="#cdbb93"/>
    ${label(suit, 36, 65, 39, ink, 700, "middle")}
    ${corner}<g transform="rotate(180 36 50)">${corner}</g>
  </g>`;
}

function cardsRow(cards, x, y, width, centered = false, scale = 1) {
  const cardSpan = cardWidth * scale;
  const gap =
    cards.length > 1 ? Math.min(cardSpan + 10, (width - cardSpan) / (cards.length - 1)) : 0;
  const used = cardSpan + gap * (cards.length - 1);
  const left = x + (centered ? (width - used) / 2 : 0);
  return cards.map((card, index) => cardFace(card, left + gap * index, y, scale)).join("");
}

export function tableHandTotal(kind, cards) {
  const visible = cards.filter((card) => card !== null);
  const score = kind === "blackjack" ? blackjackTotal(visible) : baccaratTotal(visible);
  return { score, showing: visible.length < cards.length };
}

function tablePng(height, artwork) {
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="660" height="${height}" font-family="${font}">
    <defs>
      <linearGradient id="felt" x2="1" y2="1"><stop stop-color="#173d39"/><stop offset="1" stop-color="#152732"/></linearGradient>
      <pattern id="back" x="0" y="0" width="9" height="9" patternUnits="userSpaceOnUse">
        <path d="M-2 2 2 -2m-2 9 9-9M7 11l4-4" fill="none" stroke="#84a69c" stroke-opacity=".5"/>
      </pattern>
    </defs>
    <rect width="660" height="${height}" rx="22" fill="url(#felt)"/>
    <rect x="8" y="8" width="644" height="${height - 16}" rx="15" fill="none" stroke="#c9ab70" stroke-opacity=".42"/>
    ${artwork}
  </svg>`),
  )
    .png()
    .toBuffer();
}

const blackjackOutcomes = {
  "You win": "Win",
  "Dealer wins": "Dealer wins",
  Push: "Push",
  Bust: "Bust",
  Blackjack: "Blackjack",
  "Dealer blackjack": "Dealer blackjack",
};
const formatStake = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function blackjackScore(name, cards, center, y, active = false) {
  const { score } = tableHandTotal("blackjack", cards);
  const textWidth = name.length * 11;
  const badgeWidth = 36;
  const x = center - (textWidth + badgeWidth + 10) / 2;
  const badgeX = x + textWidth + 10;
  const accent = active ? "#edd08d" : "#8da597";
  return (
    label(name, x, y, 20) +
    `<rect x="${badgeX}" y="${y - 21}" width="${badgeWidth}" height="28" rx="7"
      fill="#16362f" stroke="${accent}" stroke-opacity=".75"/>` +
    label(
      cards.some((card) => card !== null) ? score : "—",
      badgeX + badgeWidth / 2,
      y,
      19,
      score > 21 ? "#f2a092" : "#f7dfaa",
      800,
      "middle",
    )
  );
}

function blackjackStatus(outcome, change, x, y) {
  const text = blackjackOutcomes[outcome];
  if (!text) return "";
  const fill = change > 0 ? "#d0eecf" : change < 0 ? "#f0baad" : "#f0d995";
  return label(text, x, y, 16, fill, 700, "middle");
}

export function renderBlackjack(result) {
  const split = Boolean(result.splitHands);
  const active = result.splitHands?.findIndex((hand) => !hand.done);
  const player = split
    ? result.splitHands
        .map((hand, index) => {
          const center = index === 0 ? 188 : 472;
          return (
            blackjackScore(`Hand ${index + 1}`, hand.cards, center, 267, active === index) +
            cardsRow(hand.cards, center - 100, 281, 200, true, 1.09) +
            blackjackStatus(hand.outcome, hand.payout - hand.stake, center, 413)
          );
        })
        .join("")
    : blackjackScore(result.playerLabel ?? "Your hand", result.player, 330, 267, !result.outcome) +
      cardsRow(result.player, 120, 280, 420, true, 1.16) +
      blackjackStatus(result.outcome, result.change, 535, 267);

  const stake = result.stake === undefined ? "" : formatStake.format(result.stake);
  const chipWidth = Math.max(112, 68 + stake.length * 13);
  return tablePng(
    424,
    `
    <path d="M27 114V40q0-16 16-16h574q16 0 16 16v74c0 173-77 286-303 286S27 287 27 114Z"
      fill="#1c453d" stroke="#c2a677" stroke-width="2"/>
    <path d="M38 114V41q0-7 7-7h570q7 0 7 7v73c0 159-74 276-292 276S38 273 38 114Z"
      fill="none" stroke="#a0bc96" stroke-opacity=".24"/>
    <path d="M64 173q266 69 532 0M105 188q225 59 450 0"
      fill="none" stroke="#b6c2a3" stroke-opacity=".20" stroke-width="2"/>
    ${blackjackScore("Dealer", result.dealer, 330, 55)}
    ${cardsRow(result.dealer, 120, 68, 420, true, 1.03)}
    ${
      stake
        ? `<rect x="${330 - chipWidth / 2}" y="202" width="${chipWidth}" height="39" rx="19"
      fill="#122e2c" stroke="#d6b979" stroke-opacity=".68"/>
      ${label(`Bet  ${stake}`, 330, 228, 17, "#f4e2b8", 700, "middle")}`
        : ""
    }
    ${split ? '<path d="M330 265v110" stroke="#c0cda1" stroke-opacity=".35"/>' : ""}
    ${player}`,
  );
}

export function renderBlackjackDealer(cards) {
  return tablePng(
    210,
    blackjackScore("Dealer", cards, 330, 49) + cardsRow(cards, 70, 65, 520, true, 1.12),
  );
}

function baccaratHand(name, cards, x, isWinner) {
  const { score } = tableHandTotal("baccarat", cards);
  const accent = isWinner ? "#f0cf87" : "#89ada3";
  return `<rect x="${x}" y="20" width="303" height="193" rx="13" fill="${isWinner ? "#26463b" : "#1b333b"}" stroke="${accent}" stroke-opacity="${isWinner ? ".95" : ".55"}"/>
    ${label(name, x + 20, 64, 24)}
    <rect x="${x + 235}" y="34" width="49" height="43" rx="9" fill="#142831" stroke="${accent}" stroke-opacity=".65"/>
    ${label(score, x + 259.5, 64, 28, isWinner ? "#f5dfab" : "#eef4ec", 800, "middle")}
    ${cardsRow(cards, x + 17, 94, 269, true)}`;
}

export function renderBaccarat(result) {
  return tablePng(
    234,
    baccaratHand("Player", result.player, 20, result.outcome === "player") +
      baccaratHand("Banker", result.dealer, 337, result.outcome === "banker"),
  );
}

export function renderHoldemTable({ board, pot, stage, results = [] }) {
  const boardArtwork = Array.from({ length: 5 }, (_, index) => {
    const x = 116 + index * 88;
    return board[index] === undefined
      ? `<rect x="${x}" y="64" width="76" height="105" rx="9" fill="#153934"
        stroke="#a3bdac" stroke-opacity=".55" stroke-dasharray="4 4"/>`
      : cardFace(board[index], x, 64, 1.05);
  }).join("");
  const resultArtwork = results
    .map(({ cards, combo, outcome, net, folded }, index) => {
      const x = 24 + (index % 2) * 312;
      const y = 216 + Math.floor(index / 2) * 111;
      const accent = outcome === "Won" ? "#d4eac6" : outcome === "Lost" ? "#f1bcb2" : "#e7ce96";
      return `
      <rect x="${x}" y="${y}" width="300" height="101" rx="13" fill="#19333a"
        stroke="${accent}" stroke-opacity=".54"/>
      ${cardsRow(cards, x + 13, y + 15, 116, true, 0.71)}
      ${label(`Seat ${index + 1}${folded ? " · Folded" : ""}`, x + 141, y + 30, 16)}
      ${label(combo ?? "No five-card hand", x + 141, y + 53, 15, "#c5d8d1")}
      ${label(`${outcome} · ${net}`, x + 141, y + 78, 17, accent, 800)}`;
    })
    .join("");

  return tablePng(
    results.length ? 221 + Math.ceil(results.length / 2) * 111 : 210,
    `
    <rect x="24" y="23" width="612" height="176" rx="36" fill="#1b443b" stroke="#a88f60"/>
    ${label(stage, 45, 49, 19)}
    ${label(`Pot ${formatStake.format(pot)}`, 615, 49, 19, "#f4dda6", 800, "end")}
    ${boardArtwork}
    ${label("Flop", 242, 189, 14, "#bed6c8", 600, "middle")}
    ${label("Turn", 418, 189, 14, "#bed6c8", 600, "middle")}
    ${label("River", 506, 189, 14, "#bed6c8", 600, "middle")}
    ${resultArtwork}
  `,
  );
}
