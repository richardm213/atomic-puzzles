import {
  isTournamentByeMatch,
  isTournamentDoubleByeMatch,
  type TournamentBracketStage,
  type TournamentMatch,
} from "../../lib/matches/tournaments";
import { getBrowserStorageJson, removeBrowserStorageItem } from "../../utils/browserStorage";

export type LoserSource = {
  label: string;
  loserName: string;
};

export const buildLoserSourcesByMatchId = (
  matches: readonly TournamentMatch[],
): Map<string, LoserSource[]> => {
  const losersMatchIds = new Set(
    matches.filter((match) => match.bracket === "losers").map((match) => match.id),
  );
  const sources = new Map<string, LoserSource[]>();

  matches
    .filter((match) => match.bracket === "main" && losersMatchIds.has(match.loser_to))
    .sort((left, right) => left.order - right.order)
    .forEach((match) => {
      const existing = sources.get(match.loser_to) ?? [];
      const hasNamedMatchup =
        Boolean(match.p1.trim() && match.p2.trim()) && !isTournamentByeMatch(match);
      existing.push({
        label: hasNamedMatchup
          ? `${match.p1} / ${match.p2}`
          : `Loser of ${getRoundShortLabel(match.round)} #${match.order}`,
        loserName: match.s1 > match.s2 ? match.p2 : match.s2 > match.s1 ? match.p1 : "",
      });
      sources.set(match.loser_to, existing);
    });

  return sources;
};

export type StageLayout = {
  rounds: TournamentBracketStage["rounds"];
  width: number;
  height: number;
  positionedMatches: PositionedMatch[];
  connectors: ConnectorSegment[];
} | null;

export type PositionedMatch = TournamentMatch & {
  x: number;
  y: number;
};

type MatchPosition = { x: number; y: number };
type SourcePosition = { id: string; rightX: number; centerY: number };

export type ConnectorSegment = {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

const hiddenStartRoundsByStage: Record<string, Set<string>> = {
  main: new Set(["Grand Final", "Grand Final Reset"]),
};

export const getStartRoundOptions = (
  stage: TournamentBracketStage,
  ...visibleRoundNames: (string | undefined)[]
): TournamentBracketStage["rounds"] =>
  stage.rounds.filter(
    (round) =>
      visibleRoundNames.includes(round.roundName) ||
      !hiddenStartRoundsByStage[stage.key]?.has(round.roundName),
  );

export const getRoundSlug = (roundName: string): string =>
  roundName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const isDecidedMatch = (match: TournamentMatch): boolean =>
  isTournamentByeMatch(match) ||
  Boolean(match.p1 && match.p2 && (match.s1 > match.s2 || match.s2 > match.s1));

export const getAwcDisplayStage = (stage: TournamentBracketStage): TournamentBracketStage => {
  if (stage.key !== "main") return stage;
  const grandFinal = stage.rounds.find((round) => round.roundName === "Grand Final")?.matches[0];
  // The first Grand Final only forces a reset if the losers-bracket finalist (p2) wins.
  if (grandFinal && grandFinal.s2 > grandFinal.s1) return stage;
  return {
    ...stage,
    rounds: stage.rounds.filter((round) => round.roundName !== "Grand Final Reset"),
  };
};

export const getAwcRoundView = ({ rounds }: TournamentBracketStage) => {
  const unfinishedIndex = rounds.findIndex((round) =>
    round.matches.some((match) => !isDecidedMatch(match)),
  );
  const currentIndex = unfinishedIndex >= 0 ? unfinishedIndex : rounds.length - 1;
  return {
    currentRound: rounds[currentIndex]?.roundName ?? "",
    startRound: rounds[Math.max(0, currentIndex - 1)]?.roundName ?? "",
  };
};

const roundShortLabels: Record<string, string> = {
  "First Round": "Q1",
  "Second Round": "Q2",
  "Qualifying Round": "Q2",
  "Round of 128": "R128",
  "Round of 64": "R64",
  "Round of 32": "R32",
  "Round of 16": "R16",
  Quarterfinals: "QF",
  Semifinals: "SF",
  Finals: "F",
  "Grand Final": "GF",
  "Grand Final Reset": "Reset",
  "Round 1": "R1",
  "Round 2": "R2",
  "Round 3": "R3",
  "Round 4": "R4",
  "Round 5": "R5",
  Semifinal: "SF",
  Final: "F",
  "Set 1": "Set 1",
  Reset: "Reset",
};

export const getRoundShortLabel = (roundName: string): string =>
  roundShortLabels[roundName] ?? roundName.replace(/^Round\s+/i, "R");

export const getStageRoundShortLabel = (
  stage: TournamentBracketStage,
  roundName: string,
): string => {
  if (stage.key !== "qualifying") return getRoundShortLabel(roundName);
  const roundIndex = stage.rounds.findIndex((round) => round.roundName === roundName);
  return roundIndex >= 0 ? `Q${roundIndex + 1}` : getRoundShortLabel(roundName);
};

export const CARD_WIDTH = 260;
const CARD_HEIGHT = 102;
export const COLUMN_GAP = 78;
const LEAF_GAP = 26;
export const BOARD_PADDING = 18;
const BOARD_BOTTOM_PADDING = 4;
export const HEADER_SPACE = 64;
const CARD_CENTER_ANCHOR_OFFSET = CARD_HEIGHT / 2;
export const DEFAULT_STAGE_ZOOM = 0.85;
export const MIN_STAGE_ZOOM = DEFAULT_STAGE_ZOOM * 0.2;
export const MAX_STAGE_ZOOM = 1.35;
const stageZoomPercents = [20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 75, 85, 100, 115, 130, 145, 159];
const TOURNAMENT_VIEW_STORAGE_KEY = "tournament-view:v4:";
export const SEEDS_STAGE_KEY = "seeds";

export type SavedTournamentView = {
  startRounds?: Record<string, string>;
  zoomLevels?: Record<string, number>;
  activeStageKey?: string;
  scrollPositions?: Record<string, { left?: number; top?: number }>;
  pageScrollY?: number;
};

export const buildStartRoundState = (
  stages: TournamentBracketStage[] = [],
  defaultMainBracketStartRound = "",
): Record<string, string> =>
  Object.fromEntries(
    stages.map((stage) => {
      const configuredRound =
        stage.key === "main" &&
        stage.rounds.some((round) => round.roundName === defaultMainBracketStartRound)
          ? defaultMainBracketStartRound
          : "";
      return [stage.key, configuredRound || stage.rounds[0]?.roundName || ""];
    }),
  );

export const buildZoomState = (
  stages: TournamentBracketStage[],
  savedZoomLevels: Record<string, number> = {},
): Record<string, number> =>
  Object.fromEntries(
    stages.map((stage) => [stage.key, savedZoomLevels[stage.key] ?? DEFAULT_STAGE_ZOOM]),
  );

export const getStageStartRound = (
  stage: TournamentBracketStage,
  startRounds: Record<string, string>,
): string => startRounds[stage.key] || stage.rounds[0]?.roundName || "";

export const clampZoom = (zoomLevel: unknown): number =>
  Math.min(MAX_STAGE_ZOOM, Math.max(MIN_STAGE_ZOOM, Number(zoomLevel) || DEFAULT_STAGE_ZOOM));

export const zoomDisplayPercent = (zoomLevel: number): number =>
  Math.round((zoomLevel / DEFAULT_STAGE_ZOOM) * 100);

export const stepStageZoom = (zoomLevel: number, direction: -1 | 1): number => {
  const percent = zoomDisplayPercent(clampZoom(zoomLevel));
  const next =
    direction === 1
      ? stageZoomPercents.find((step) => step > percent)
      : stageZoomPercents.filter((step) => step < percent).at(-1);
  if (next === undefined) return direction === 1 ? MAX_STAGE_ZOOM : MIN_STAGE_ZOOM;
  return clampZoom((next / 100) * DEFAULT_STAGE_ZOOM);
};

export const getTournamentViewStorageKey = (tournamentId: string): string =>
  `${TOURNAMENT_VIEW_STORAGE_KEY}${tournamentId}`;

export const readSavedTournamentView = (tournamentId: string): SavedTournamentView | null => {
  const storageKey = getTournamentViewStorageKey(tournamentId);
  const parsedValue = getBrowserStorageJson<unknown>("session", storageKey, null);
  if (!parsedValue || typeof parsedValue !== "object" || Array.isArray(parsedValue)) {
    removeBrowserStorageItem("session", storageKey);
    return null;
  }

  return parsedValue;
};

export const getVisibleRounds = (
  stage: TournamentBracketStage,
  startRoundName: string,
): TournamentBracketStage["rounds"] => {
  const startIndex = stage.rounds.findIndex((round) => round.roundName === startRoundName);
  if (isRoundRobinQualifyingStage(stage)) {
    return [stage.rounds[Math.max(0, startIndex)]!];
  }
  return stage.rounds.slice(Math.max(0, startIndex));
};

export const isRoundRobinQualifyingStage = (stage: TournamentBracketStage): boolean =>
  stage.key === "qualifying" &&
  stage.rounds.length > 1 &&
  !stage.rounds.some((round) => round.matches.some((match) => Boolean(match.winner_to)));

const orderRoundsByAdvancement = (
  rounds: TournamentBracketStage["rounds"],
): TournamentBracketStage["rounds"] => {
  const orderedRounds = rounds.map((round) => ({ ...round, matches: [...round.matches] }));
  let downstreamOrder = new Map<string, number>();

  for (let roundIndex = orderedRounds.length - 1; roundIndex >= 0; roundIndex -= 1) {
    const round = orderedRounds[roundIndex]!;

    if (downstreamOrder.size) {
      const sourceOrder = new Map(round.matches.map((match, index) => [match.id, index]));
      round.matches.sort((left, right) => {
        const leftTargetOrder = downstreamOrder.get(left.winner_to);
        const rightTargetOrder = downstreamOrder.get(right.winner_to);
        const leftHasTarget = leftTargetOrder !== undefined;
        const rightHasTarget = rightTargetOrder !== undefined;

        if (leftHasTarget && rightHasTarget && leftTargetOrder !== rightTargetOrder) {
          return leftTargetOrder - rightTargetOrder;
        }
        if (leftHasTarget !== rightHasTarget) return leftHasTarget ? -1 : 1;
        return sourceOrder.get(left.id)! - sourceOrder.get(right.id)!;
      });
    }

    downstreamOrder = new Map(round.matches.map((match, index) => [match.id, index]));
  }

  return orderedRounds;
};

const trophyRoundNames = new Set([
  "Final",
  "Finals",
  "Grand Final",
  "Grand Final Reset",
  "Set 1",
  "Reset",
]);

export const getStageTrophyMatchId = (
  stage: TournamentBracketStage,
  decisiveMatchId: string,
): string => {
  const decisiveMatch = stage.rounds
    .flatMap((round) => round.matches)
    .find((match) => match.id === decisiveMatchId);
  if (decisiveMatch) return decisiveMatch.id;
  if (stage.key !== "main") return "";

  const finalRound =
    [...stage.rounds].reverse().find((round) => trophyRoundNames.has(round.roundName)) ??
    stage.rounds.at(-1);

  return finalRound?.matches.at(-1)?.id ?? "";
};

const createConnector = (
  key: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): ConnectorSegment => ({ key, x1, y1, x2, y2 });

export const buildStageTreeLayout = (
  stage: TournamentBracketStage,
  startRoundName: string,
): StageLayout => {
  // Keep every feeder group together even when historical row orders describe the
  // match chronology rather than the visual draw. This is especially important for
  // older double-elimination losers brackets, where crossed source orders can make
  // later cards overlap instead of forming a balanced tree.
  const rounds = orderRoundsByAdvancement(getVisibleRounds(stage, startRoundName));
  if (!rounds.length) return null;

  const incoming = new Map<string, string[]>();
  const matchesByKey = new Map<string, TournamentMatch>();

  rounds.forEach((round) => {
    round.matches.forEach((match) => matchesByKey.set(match.id, match));
  });

  rounds.forEach((round) => {
    round.matches.forEach((match) => {
      if (!match.winner_to || !matchesByKey.has(match.winner_to)) return;
      const existing = incoming.get(match.winner_to) || [];
      existing.push(match.id);
      incoming.set(match.winner_to, existing);
    });
  });

  const positionedMatches: PositionedMatch[] = [];
  const positions = new Map<string, MatchPosition>();
  const connectors: ConnectorSegment[] = [];
  let maxY = 0;

  rounds.forEach((round, roundIndex) => {
    const x = BOARD_PADDING + roundIndex * (CARD_WIDTH + COLUMN_GAP);
    round.matches.forEach((match, matchIndex) => {
      const feederCenters = (incoming.get(match.id) || [])
        .map((key) => positions.get(key))
        .filter((position): position is MatchPosition => Boolean(position))
        .map((position) => position.y + CARD_CENTER_ANCHOR_OFFSET);
      const slotIndex =
        stage.key === "qualifying" && Number.isFinite(match.order)
          ? Math.max(0, match.order - 1)
          : matchIndex;
      const fallbackY = HEADER_SPACE + BOARD_PADDING + slotIndex * (CARD_HEIGHT + LEAF_GAP);
      const y = feederCenters.length
        ? feederCenters.reduce((sum, value) => sum + value, 0) / feederCenters.length -
          CARD_CENTER_ANCHOR_OFFSET
        : fallbackY;

      positions.set(match.id, { x, y });
      positionedMatches.push({ ...match, x, y });
      maxY = Math.max(maxY, y + CARD_HEIGHT);
    });
  });

  incoming.forEach((sourceMatchIds, targetMatchId) => {
    const targetPosition = positions.get(targetMatchId);
    if (!targetPosition || isTournamentDoubleByeMatch(matchesByKey.get(targetMatchId))) return;

    const sourcePositions = sourceMatchIds
      .map((sourceMatchId) => {
        if (isTournamentDoubleByeMatch(matchesByKey.get(sourceMatchId))) return null;
        const position = positions.get(sourceMatchId);
        return position
          ? {
              id: sourceMatchId,
              rightX: position.x + CARD_WIDTH,
              centerY: position.y + CARD_CENTER_ANCHOR_OFFSET,
            }
          : null;
      })
      .filter((source): source is SourcePosition => source !== null);
    if (!sourcePositions.length) return;

    const targetLeftX = targetPosition.x;
    const targetCenterY = targetPosition.y + CARD_CENTER_ANCHOR_OFFSET;
    if (sourcePositions.length === 1) {
      const source = sourcePositions[0]!;
      const elbowX = source.rightX + (targetLeftX - source.rightX) / 2;
      if (Math.abs(source.centerY - targetCenterY) < 0.5) {
        connectors.push(
          createConnector(
            `${source.id}-${targetMatchId}-straight`,
            source.rightX,
            source.centerY,
            targetLeftX,
            targetCenterY,
          ),
        );
        return;
      }
      connectors.push(
        createConnector(
          `${source.id}-${targetMatchId}-source-arm`,
          source.rightX,
          source.centerY,
          elbowX,
          source.centerY,
        ),
        createConnector(
          `${source.id}-${targetMatchId}-elbow`,
          elbowX,
          source.centerY,
          elbowX,
          targetCenterY,
        ),
        createConnector(
          `${source.id}-${targetMatchId}-target-arm`,
          elbowX,
          targetCenterY,
          targetLeftX,
          targetCenterY,
        ),
      );
      return;
    }

    const junctionX = sourcePositions[0]!.rightX + (targetLeftX - sourcePositions[0]!.rightX) / 2;
    const sourceYValues = [...sourcePositions.map((source) => source.centerY), targetCenterY];
    sourcePositions.forEach((source) => {
      connectors.push(
        createConnector(
          `${source.id}-${targetMatchId}-source-arm`,
          source.rightX,
          source.centerY,
          junctionX,
          source.centerY,
        ),
      );
    });
    connectors.push(
      createConnector(
        `${targetMatchId}-merge-spine`,
        junctionX,
        Math.min(...sourceYValues),
        junctionX,
        Math.max(...sourceYValues),
      ),
      createConnector(
        `${targetMatchId}-target-arm`,
        junctionX,
        targetCenterY,
        targetLeftX,
        targetCenterY,
      ),
    );
  });

  return {
    rounds,
    width:
      BOARD_PADDING * 2 + rounds.length * CARD_WIDTH + Math.max(0, rounds.length - 1) * COLUMN_GAP,
    height: maxY + BOARD_BOTTOM_PADDING,
    positionedMatches,
    connectors,
  };
};
