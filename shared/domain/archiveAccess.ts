// Individual matches are linked from public tournament brackets and game pages.
export const isMatchListRequest = (params: URLSearchParams): boolean =>
  params.get("resource")?.trim() === "matches" && !params.get("matchId")?.trim();
