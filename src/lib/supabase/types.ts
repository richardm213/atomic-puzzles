import type { PuzzleAttemptColor } from "../../../shared/domain/puzzles/puzzleGrading";
import type { PuzzleIssue } from "../../../shared/domain/puzzles/puzzleIssues";
import type { RawPuzzleRow } from "../../types/puzzles";

export type PuzzleProgressRow = {
  puzzle_id: string;
  first_attempt_at: string;
  first_attempt_duration_ms?: number | null;
  puzzle_correct: boolean;
  rated?: boolean;
  has_solved?: boolean;
  grading_available_at?: string | null;
  attempt_color?: PuzzleAttemptColor | null;
  incorrect_move: string | null;
  correct_move?: string | null;
};

export type PuzzleProgressWithUsernameRow = PuzzleProgressRow & {
  solved_move?: string | null;
  user_id?: number;
  username: string;
};

export type PuzzleProgressRpcRow = {
  puzzle_id?: string | number | null;
  first_attempt_at?: string | null;
  first_attempt_duration_ms?: number | null;
  puzzle_correct?: boolean | null;
  rated?: boolean | null;
  incorrect_move?: string | null;
  correct_move?: string | null;
  total_count?: number | null;
};

export type AttemptedPuzzleIdRow = {
  puzzle_id?: string | number | null;
};

export type SupabaseUser = {
  id: number;
  username: string;
  created_at: string;
};

export type PlayerSocialProfileRow = {
  username: string;
  flair: string | null;
  image_flair: string | null;
  country_code: string | null;
  archive_start_date: string | null;
  total_games: number;
  updated_at: string;
};

export type PuzzleUserRatingRow = {
  user_id: number;
  username: string;
  rating: number;
  rating_deviation: number;
  attempts: number;
  successes: number;
  timed_attempts: number;
  total_duration_ms: number;
  average_time_seconds: number | null;
  updated_at: string | null;
  last_attempt_at: string | null;
};

export type PuzzleRatingEventRow = {
  id: number;
  user_id: number;
  username: string;
  puzzle_id: number;
  attempted_at: string;
  puzzle_correct: boolean;
  user_rating_before: number;
  user_rating_after: number;
  user_rd_before: number;
  user_rd_after: number;
  puzzle_rating_before: number;
  puzzle_rating_after: number;
  puzzle_rd_before: number;
  puzzle_rd_after: number;
  calculation_kind: "historical_backfill" | "historical_user_backfill" | "live_glicko";
  created_at: string;
};

export type PuzzleQueueRow = {
  review_revision?: number;
  id: number;
  game_id?: string | null;
  match_id?: string | null;
  game_moves?: string[] | null;
  position_moves?: string[] | null;
  game_initial_fen?: string | null;
  fen: string;
  solution: string;
  event: string;
  event_name: string;
  event_date: string;
  players: string[];
  white_player: string;
  black_player: string;
  explanation: string;
  opa_style: boolean;
  author?: string;
  tags?: string[];
  submitted_by: string;
  created_at: string;
};

export type PuzzleReviewQueueRow = PuzzleQueueRow & {
  next_puzzle_id: number;
};

export type PuzzleVoteRow = {
  puzzle_id: number;
  username: string;
  vote: -1 | 1;
  created_at: string;
  updated_at: string;
};

export type CommunityCommentRow = {
  id: number;
  target_type: "puzzle" | "profile" | "match";
  target_id: string;
  target_context: string;
  username: string;
  parent_id: number | null;
  body: string;
  created_at: string;
};

export type CommunityCommentVoteRow = {
  comment_id: number;
  username: string;
  vote: -1 | 1;
  created_at: string;
  updated_at: string;
};

export type NotificationRow = {
  id: number;
  recipient_username: string;
  actor_username: string | null;
  notification_type:
    | "puzzle_comment"
    | "puzzle_attempt_comment"
    | "puzzle_author_comment"
    | "comment_reply"
    | "profile_comment"
    | "comment_mention"
    | "puzzle_approved"
    | "puzzle_rating_added"
    | "shop_redemption"
    | "coin_gift"
    | "coin_request"
    | "coin_policy_update"
    | "monthly_ranking"
    | "feature";
  puzzle_id: number | null;
  comment_id: number | null;
  rating: number | null;
  rating_deviation: number | null;
  shop_item_key: string | null;
  redemption_id: number | null;
  coin_amount: number | null;
  coin_message: string | null;
  coin_transfer_id: number | null;
  coin_request_id: number | null;
  ranking_period: string | null;
  ranking_mode: "blitz" | "bullet" | "hyperbullet" | "rapid" | "atomic960" | null;
  ranking_position: number | null;
  feature_key: string | null;
  feature_message: string | null;
  feature_path: string | null;
  created_at: string;
  read_at: string | null;
};

export type PuzzleIssueRow = Required<PuzzleIssue>;

type TableDef<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type AtomicArenaRow = {
  arena_id: string;
  name: string;
  frequency: "monthly" | "shield" | "yearly";
  category: string;
  starts_at: string;
  url: string;
  winner: string;
  second_place: string | null;
  third_place: string | null;
  score: number;
  winner_rating: number | null;
  winner_performance: number | null;
  time_control: string;
  minutes: number;
  players: number;
};

export type TournamentArchiveRow = {
  tournament_id: string;
  payload: unknown;
  updated_at: string;
};

export type PredictionMarketUpdateRow = {
  market_id: string;
  version: number;
  change_scope: "book" | "catalog";
  updated_at: string;
};

export type AtomicOpeningRow = {
  id: string;
  name: string;
  fen: string;
  moves: string[];
  san: string[];
  games: number;
};

export type Database = {
  public: {
    Tables: {
      atomic_opening_catalog: TableDef<AtomicOpeningRow, never, never>;
      lichess_atomic_arenas: TableDef<AtomicArenaRow, never, never>;
      tournament_archives: TableDef<TournamentArchiveRow, never, never>;
      prediction_market_updates: TableDef<PredictionMarketUpdateRow, never, never>;
      puzzle_progress: TableDef<
        PuzzleProgressWithUsernameRow,
        PuzzleProgressWithUsernameRow,
        Partial<PuzzleProgressWithUsernameRow>
      >;
      puzzle_user_ratings: TableDef<PuzzleUserRatingRow, never, never>;
      puzzle_rating_events: TableDef<PuzzleRatingEventRow, never, never>;
      puzzles: TableDef<RawPuzzleRow>;
      puzzles_queue: TableDef<
        PuzzleQueueRow,
        Pick<
          PuzzleQueueRow,
          | "fen"
          | "solution"
          | "event"
          | "event_name"
          | "event_date"
          | "players"
          | "white_player"
          | "black_player"
          | "explanation"
          | "opa_style"
          | "submitted_by"
        >,
        Partial<PuzzleQueueRow>
      >;
      puzzle_votes: TableDef<
        PuzzleVoteRow,
        Pick<PuzzleVoteRow, "puzzle_id" | "username" | "vote">,
        Pick<PuzzleVoteRow, "vote">
      >;
      community_comments: TableDef<
        CommunityCommentRow,
        Pick<
          CommunityCommentRow,
          "target_type" | "target_id" | "target_context" | "username" | "parent_id" | "body"
        >,
        never
      >;
      community_comment_votes: TableDef<
        CommunityCommentVoteRow,
        Pick<CommunityCommentVoteRow, "comment_id" | "username" | "vote">,
        Pick<CommunityCommentVoteRow, "vote">
      >;
      notifications: TableDef<NotificationRow, never, Pick<NotificationRow, "read_at">>;
      puzzle_issues: TableDef<
        PuzzleIssueRow,
        Pick<PuzzleIssueRow, "puzzle_id" | "reporter_username" | "category" | "details">,
        Pick<PuzzleIssueRow, "status" | "updated_at" | "resolved_at" | "resolved_by">
      >;
      users: TableDef<
        { id: number; username: string; created_at: string | null },
        { username: string }
      >;
      player_social_profiles: TableDef<
        PlayerSocialProfileRow,
        Pick<PlayerSocialProfileRow, "username"> & Partial<PlayerSocialProfileRow>,
        Partial<PlayerSocialProfileRow>
      >;
    };
    Views: Record<string, never>;
    Functions: {
      get_puzzle_rating_exclusions_v2: {
        Args: { p_username: string };
        Returns: { puzzle_id: string; expires_at: string; permanent: boolean }[];
      };
      get_puzzle_rating_exclusions: {
        Args: { p_username: string };
        Returns: { puzzle_id: string; expires_at: string }[];
      };
      get_attempted_puzzle_ids: {
        Args: { p_username: string };
        Returns: AttemptedPuzzleIdRow[];
      };
      get_rated_puzzle_ids: {
        Args: { p_username: string };
        Returns: AttemptedPuzzleIdRow[];
      };
      get_puzzle_progress_page: {
        Args: { p_username: string; p_page: number; p_page_size: number };
        Returns: PuzzleProgressRpcRow[];
      };
      get_puzzle_progress_page_v2: {
        Args: { p_username: string; p_page: number; p_page_size: number };
        Returns: PuzzleProgressRpcRow[];
      };
      get_puzzle_progress_page_v3: {
        Args: { p_username: string; p_page: number; p_page_size: number };
        Returns: PuzzleProgressRpcRow[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
