import { legacyMatchPuzzleSetSources } from "../../../shared/domain/puzzles/legacyMatchPuzzleSets";
import {
  formatPuzzleSetDate,
  formatPuzzleSetPlayers,
  puzzleSetMetadataFromRow,
  puzzleSetRelationsFromRow,
} from "../../../shared/domain/puzzles/puzzleSetMetadata";
import type { Puzzle } from "./puzzleLibrary";

const UNKNOWN_PUZZLE_EVENT_LABEL = "Unknown event";

export type PuzzleEventGroup = {
  setId: number;
  event: string;
  eventName: string;
  eventDate: string;
  players: string[];
  sourceId: string;
  eventKey: string;
  puzzles: Puzzle[];
  authors: string[];
};

export const normalizePuzzleEventName = (value: unknown): string => {
  if (typeof value !== "string") return UNKNOWN_PUZZLE_EVENT_LABEL;

  const trimmed = value.trim();
  return trimmed || UNKNOWN_PUZZLE_EVENT_LABEL;
};

export const isAwcPuzzleEvent = (value: unknown): boolean => {
  const normalized = normalizePuzzleEventName(value).toLocaleLowerCase();
  return normalized === "awc" || normalized.startsWith("awc ") || normalized.includes("atomic wc");
};

export const getPuzzleEventKey = (value: string): string => {
  const normalized = String(value ?? "").trim();
  return /^\d+$/.test(normalized) ? normalized : "";
};

export const getPuzzleSetDisplayName = (puzzle: Puzzle, setId?: number): string => {
  const metadata = puzzleSetMetadataFromRow(puzzle, setId);
  const name = normalizePuzzleEventName(metadata.eventName);
  if (name === UNKNOWN_PUZZLE_EVENT_LABEL) return name;
  const date = isAwcPuzzleEvent(name) ? "" : formatPuzzleSetDate(metadata.eventDate);
  return [name, date, formatPuzzleSetPlayers(metadata.players)].filter(Boolean).join(" · ");
};

export const isEndgamePuzzleEvent = (value: unknown): boolean =>
  normalizePuzzleEventName(value).toLocaleLowerCase().includes("endgame");

const membershipPosition = (puzzle: Puzzle, setId: string): number =>
  puzzle.puzzle_set_memberships?.find((membership) => String(membership.puzzle_set_id) === setId)
    ?.position ?? Number.MAX_SAFE_INTEGER;

const sortSetPuzzles = (left: Puzzle, right: Puzzle, setId: string) =>
  Number(String(right.opening_intro_set_id) === setId) -
    Number(String(left.opening_intro_set_id) === setId) ||
  membershipPosition(left, setId) - membershipPosition(right, setId) ||
  left.puzzleId - right.puzzleId;

export const getOrderedPuzzleIndexesForEvent = (
  puzzles: Puzzle[] = [],
  eventNameOrKey: string,
): number[] => {
  if (!eventNameOrKey) return [];

  let decodedSetId = eventNameOrKey;
  try {
    decodedSetId = decodeURIComponent(eventNameOrKey);
  } catch {
    // Keep the original value when it is not URI encoded.
  }
  const requestedSetId = getPuzzleEventKey(decodedSetId);
  if (!requestedSetId) return [];

  return puzzles
    .map((puzzle, index) => ({ puzzle, index }))
    .filter(({ puzzle }) =>
      puzzle.opening_intro_set_id
        ? String(puzzle.opening_intro_set_id) === requestedSetId
        : puzzleSetRelationsFromRow(puzzle).some(
            (puzzleSet) => String(puzzleSet["id"] ?? "") === requestedSetId,
          ),
    )
    .sort(({ puzzle: left }, { puzzle: right }) => sortSetPuzzles(left, right, requestedSetId))
    .map(({ index }) => index);
};

const sortGroups = (left: PuzzleEventGroup, right: PuzzleEventGroup): number => {
  if (left.eventName === UNKNOWN_PUZZLE_EVENT_LABEL) return 1;
  if (right.eventName === UNKNOWN_PUZZLE_EVENT_LABEL) return -1;

  const leftIsAwc = isAwcPuzzleEvent(left.eventName);
  const rightIsAwc = isAwcPuzzleEvent(right.eventName);
  if (leftIsAwc !== rightIsAwc) return leftIsAwc ? -1 : 1;

  const byName = left.eventName.localeCompare(right.eventName, undefined, {
    numeric: true,
    sensitivity: "base",
  });
  if (byName !== 0) return byName;
  return right.eventDate.localeCompare(left.eventDate);
};

type PuzzleGroupBuilder = Omit<PuzzleEventGroup, "authors"> & { authors: Set<string> };

const knownPuzzleSetPlayerOrders: Readonly<Record<number, string[]>> = {
  39: ["seaside_tiramisu", "rafaelsouzasouza"],
};

export const getPuzzleSetSourceId = (puzzle: Puzzle, requestedSetId?: number): string => {
  const relations = puzzleSetRelationsFromRow(puzzle);
  const relation =
    relations.find((candidate) => Number(candidate["id"]) === requestedSetId) ?? relations[0];
  const storedSourceId = String(relation?.source_id ?? "").trim();
  if (storedSourceId) return storedSourceId;

  const setId = Number.parseInt(
    String(requestedSetId ?? relation?.id ?? puzzle.puzzle_set_id ?? ""),
    10,
  );
  return legacyMatchPuzzleSetSources[setId] ?? "";
};

export const groupPuzzlesByEvent = (puzzles: Puzzle[] = []): PuzzleEventGroup[] => {
  const groups = new Map<string, PuzzleGroupBuilder>();

  puzzles.forEach((puzzle) => {
    puzzleSetRelationsFromRow(puzzle).forEach((relation) => {
      const setId = Number.parseInt(String(relation["id"] ?? ""), 10);
      if (!Number.isSafeInteger(setId) || setId <= 0) return;
      if (puzzle.opening_intro_set_id && puzzle.opening_intro_set_id !== setId) return;

      const metadata = puzzleSetMetadataFromRow(puzzle, setId);
      const eventName = normalizePuzzleEventName(metadata.eventName);
      if (eventName === UNKNOWN_PUZZLE_EVENT_LABEL) return;

      const eventKey = String(setId);
      const author = String(puzzle.author ?? "").trim() || "Unknown";
      const existingGroup = groups.get(eventKey);

      if (existingGroup) {
        existingGroup.puzzles.push(puzzle);
        existingGroup.authors.add(author);
        return;
      }

      groups.set(eventKey, {
        setId,
        event: getPuzzleSetDisplayName(puzzle, setId),
        eventName,
        eventDate: metadata.eventDate,
        players: knownPuzzleSetPlayerOrders[setId] ?? metadata.players,
        sourceId: getPuzzleSetSourceId(puzzle, setId),
        eventKey,
        puzzles: [puzzle],
        authors: new Set([author]),
      });
    });
  });

  return [...groups.values()]
    .map((group): PuzzleEventGroup => ({
      ...group,
      puzzles: [...group.puzzles].sort((left, right) =>
        sortSetPuzzles(left, right, group.eventKey),
      ),
      authors: [...group.authors].sort((left, right) =>
        left.localeCompare(right, undefined, { sensitivity: "base" }),
      ),
    }))
    .sort(sortGroups);
};

export { UNKNOWN_PUZZLE_EVENT_LABEL };
