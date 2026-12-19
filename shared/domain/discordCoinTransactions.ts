type DiscordCoinTransaction = {
  reason: string;
  amount: number;
  metadata: Record<string, unknown> | null;
};

export const DISCORD_SHOP_TRANSFER_ITEM = "discord_coins";

export const isDiscordShopTransfer = ({
  reason,
  metadata,
}: Pick<DiscordCoinTransaction, "reason" | "metadata">) =>
  reason === "shop_redemption" && metadata?.itemKey === DISCORD_SHOP_TRANSFER_ITEM;

const gameNames: Record<string, string> = {
  betflip: "Coin flip",
  betdraw: "Card draw",
  slots: "Slots",
  roulette: "Roulette",
  baccarat: "Baccarat",
  blackjack: "Blackjack",
  poker: "Poker",
};

export function describeDiscordCoinTransaction({
  reason,
  amount,
  metadata,
}: DiscordCoinTransaction): string | undefined {
  if (reason === "discord_wallet_merge") return "Merged Discord wallet and bank";
  if (reason === "discord_coin_return") return "Returned coins from Discord";
  if (isDiscordShopTransfer({ reason, metadata })) {
    return "Sent coins to Discord";
  }
  if (reason !== "discord_activity") return undefined;

  const operation = metadata?.operation;
  switch (operation) {
    case "claimTimely":
      return "Discord coin claim";
    case "fish":
      return "Discord fishing reward";
    case "award":
      return "Discord Guess the Elo reward";
    case "awardCoins":
      return "Discord moderator award";
    case "give":
      return amount > 0 ? "Received a Discord coin gift" : "Sent a Discord coin gift";
    case "seizeCoins":
      return "Discord coin adjustment";
  }
  if (typeof operation === "string") {
    const [kind = "", action] = operation.split(".");
    if (kind === "raffle") {
      if (action === "create") return "Funded a Discord raffle";
      if (action === "wager") return "Discord raffle entry";
      return "Discord raffle payout or refund";
    }
    if (Object.hasOwn(gameNames, kind)) {
      return `Discord ${gameNames[kind]} · ${amount > 0 ? "Payout" : "Wager"}`;
    }
  }
  return amount > 0 ? "Discord game payout or refund" : "Discord game wager";
}
