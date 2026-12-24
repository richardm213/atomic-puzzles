const APPROVED_PUZZLE_CREATORS = new Set([
  "seaside_tiramisu",
  "wolfram_ep",
  "randoomplayer",
  "maracker",
]);

export const isApprovedPuzzleCreator = (username: string): boolean =>
  APPROVED_PUZZLE_CREATORS.has(username.trim().toLowerCase());
