import type { Mode } from "../../constants/matches";

export type ArchiveMode = Mode;

export type ArchiveMatchSource =
  "lobby" | "arena" | "friend" | "swiss" | "chesscom" | "pychess" | "unknown";

export type MatchRow = {
  match_id: string;
  mode: ArchiveMode;
  player_1: string;
  player_2: string;
  start_ts: number;
  time_control: string;
  source: ArchiveMatchSource;
  tournament_id: string | null;
  games: string[];
  p1_before_rating: number | null;
  p1_after_rating: number | null;
  p1_before_rd: number | null;
  p1_after_rd: number | null;
  p2_before_rating: number | null;
  p2_after_rating: number | null;
  p2_before_rd: number | null;
  p2_after_rd: number | null;
};

export type LeaderboardRow = {
  username: string;
  month: string;
  rank: number;
  rating: number | null;
  rd: number | null;
  games: number | null;
  tc: ArchiveMode;
};

export type PlayerOfDay = {
  username: string;
  banned: boolean;
  rating: { tc: ArchiveMode; value: number } | null;
  firstPlayedAt: number | null;
  games: number;
  aliases: string[];
};

export type LeaderboardPlayerCountRow = {
  month_value: string;
  mode: string;
  player_count: number;
};

export type YearlyLeaderboardRow = {
  username: string;
  year: number;
  rank: number;
  rating: number | null;
  games: number;
  tc: ArchiveMode;
};

export type PlayerRatingRow = {
  username: string;
  rating: number | null;
  peak: number | null;
  peak_date: string | null;
  rd: number | null;
  games: number | null;
  tc: ArchiveMode;
  rank: number | null;
  top20_wins: string | null;
};

export type AliasRow = {
  alias: string;
  username: string;
  banned: boolean;
  bot?: boolean | 0 | 1;
  account_status?: "open" | "dead" | "unknown" | null;
  chesscom_account_status?: AliasRow["account_status"];
  atomic960_games?: number | null;
  count_games: "y" | "n" | "c" | "o" | "p";
  openings: string;
};

export type WeeklyRatingRow = {
  username: string;
  week: string;
  rating: number | null;
  rd: number | null;
  games: number;
  tc: ArchiveMode;
};
