const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function coinRpc(name, body, headers = {}) {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || Object.values(headers).some((value) => !value)) {
    throw new Error("The Discord coin claim endpoint is not configured.");
  }
  const url = new URL(`/rest/v1/rpc/${name}`, SUPABASE_URL);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
      ...headers,
    },
    signal: AbortSignal.timeout(8_000),
    redirect: "error",
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Discord coin RPC ${name} failed (HTTP ${response.status}).`);
  return response.json();
}

export async function claimDailyCoins(discordId, username) {
  const result = await coinRpc(
    "claim_discord_daily_coins",
    { p_discord_id: discordId, p_username: username },
    { "x-discord-daily-token": process.env.DISCORD_DAILY_CLAIM_TOKEN },
  );
  if (result?.status === "already_claimed" || result?.status === "unlinked") return result;
  if (result?.status === "claimed" && Number.isSafeInteger(result.awarded) && result.awarded > 0) {
    return result;
  }
  throw new Error("Invalid daily claim result.");
}

export const questApi = {
  async list() {
    const quests = await coinRpc("list_global_quests", {});
    if (!Array.isArray(quests)) throw new Error("Invalid global quest list.");
    return quests;
  },
  claim(questId, discordId, username, gameIds) {
    return coinRpc(
      "claim_global_quest",
      { p_quest_id: questId, p_discord_id: discordId, p_username: username, p_game_ids: gameIds },
      { "x-discord-quest-token": process.env.DISCORD_QUEST_CLAIM_TOKEN },
    );
  },
};

export function buyShopItem(requestId, discordId, username, item, price, version) {
  return coinRpc("buy_discord_shop_item", {
    p_request_id: requestId,
    p_discord_id: discordId,
    p_username: username,
    p_item: item,
    p_quoted_price: price,
    p_listing_version: version ?? null,
  }, { "x-discord-shop-token": process.env.DISCORD_SHOP_TOKEN });
}

async function coinRequest(body) {
  const token = process.env.DISCORD_COIN_SYNC_TOKEN?.trim();
  const url = process.env.DISCORD_COIN_SYNC_URL ?? "https://atomicpuzzles.org/api/discord-coins";
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8_000),
    redirect: "error",
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export const sharedWalletApi = {
  async balances() {
    const { balances, precision } = await coinRequest({ action: "balances", precision: 2 });
    if (precision !== 2) throw new Error("The Discord wallet endpoint needs the hundredths update.");
    if (!balances || typeof balances !== "object" || Array.isArray(balances)) {
      throw new Error("Invalid shared wallet balances.");
    }
    return balances;
  },
  async apply(request) {
    const { status } = await coinRequest({ action: "apply", ...request });
    return status;
  },
  async reconcile(links, games) {
    let delivered = [];
    for (;;) {
      const { transfers } = await coinRequest({
        action: "sync",
        // The legacy link snapshot is only for transfer reconciliation. Merge credits the exact balance.
        links: links.map((link) => ({ ...link, balance: Math.floor(games.totalCoins(link.discordId)) })),
        delivered,
      });
      if (!Array.isArray(transfers) || transfers.length > 50) {
        throw new Error("Invalid transfer batch.");
      }
      if (!transfers.length) break;
      delivered = [];
      for (const transfer of transfers) {
        if (
          !uuidPattern.test(transfer?.id) ||
          !/^\d{17,20}$/.test(transfer.discordId) ||
          !Number.isSafeInteger(transfer.amount) ||
          transfer.amount < 1
        ) {
          throw new Error("Invalid transfer in batch.");
        }
        games.creditDiscordCoins(transfer);
        delivered.push(transfer.id);
      }
    }
  },
};
