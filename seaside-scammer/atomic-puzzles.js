export const site = "https://atomicpuzzles.org";

const coinEndpoint = () => new URL("/api/coins", process.env.DISCORD_COIN_SYNC_URL || site);

let leaderboardRequest;
let leaderboardExpiry = 0;
export function loadCoinLeaderboard() {
  if (!leaderboardRequest || Date.now() >= leaderboardExpiry) {
    leaderboardExpiry = Date.now() + 10_000;
    leaderboardRequest = fetch(coinEndpoint(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "leaderboard" }),
      signal: AbortSignal.timeout(8_000),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Coin lookup returned HTTP ${response.status}.`);
        const body = await response.json();
        if (!Array.isArray(body.result)) throw new Error("Invalid coin lookup response.");
        return body.result;
      })
      .catch((error) => {
        leaderboardExpiry = 0;
        throw error;
      });
  }
  return leaderboardRequest;
}

export async function loadCoinBalance(username) {
  const endpoint = coinEndpoint();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "balance", username }),
    signal: AbortSignal.timeout(1_500),
  });
  // Older website deployments still provide the public balance in their leaderboard.
  if (response.status === 400 && endpoint.origin === site) {
    const players = await loadCoinLeaderboard();
    return players.find((entry) => entry.username === username)?.balance ?? null;
  }
  if (!response.ok) throw new Error(`Coin lookup returned HTTP ${response.status}.`);
  const { balance } = await response.json();
  if (balance !== null && !Number.isFinite(balance)) throw new Error("Invalid balance response.");
  return balance;
}

export async function archiveResource(params, { timeout = 8_000 } = {}) {
  const response = await fetch(`${site}/api/archive-data?${new URLSearchParams(params)}`, {
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`Archive lookup returned HTTP ${response.status}.`);
  return response.json();
}

export async function archiveQuery(params) {
  const result = await archiveResource(params);
  if (!Array.isArray(result)) throw new Error("Invalid archive lookup response.");
  return result;
}
