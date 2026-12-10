const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const discordCoinSyncConfigured = () => Boolean(process.env.DISCORD_COIN_SYNC_TOKEN?.trim());

async function coinRequest(body, showConflict = false) {
  const token = process.env.DISCORD_COIN_SYNC_TOKEN?.trim();
  const url = process.env.DISCORD_COIN_SYNC_URL ?? "https://atomicpuzzles.org/api/discord-coins";
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8_000),
    redirect: "error",
    body: JSON.stringify(body),
  });
  if (showConflict && response.status === 409) return response.json();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export const giftSiteCoins = (gift) => coinRequest({ action: "gift", ...gift }, true);

export async function deliverCoinReturn(returns, receipt) {
  if (receipt.status !== "pending") return receipt;
  const { id, username, discordId, amount, operatorId } = receipt;
  const { status } = await coinRequest({
    action: "return",
    id,
    username,
    discordId,
    amount,
    ...(operatorId ? { operatorId } : {}),
  });
  return returns.finish(id, status);
}

export const sharedWalletApi = {
  async balances() {
    const { balances } = await coinRequest({ action: "balances" });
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
        links: links.map((link) => ({ ...link, balance: games.totalCoins(link.discordId) })),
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
    for (
      let pending = games.coinReturns.pending();
      pending.length;
      pending = games.coinReturns.pending()
    ) {
      for (const receipt of pending) await deliverCoinReturn(games.coinReturns, receipt);
    }
  },
};
