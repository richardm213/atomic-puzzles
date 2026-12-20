import "./Practice.css";

import {
  faBookOpen,
  faRobot,
  faRotateLeft,
  faTriangleExclamation,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useNavigate, useParams } from "@tanstack/react-router";
import { INITIAL_FEN as STARTING_FEN } from "chessops/fen";
import type { CSSProperties, MouseEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { AnalysisContinuationChoices } from "../../components/AnalysisMoveTree/AnalysisMoveTree";
import { AtomicDbEvalBar } from "../../components/AtomicDbEngine/AtomicDbEngine";
import { BoardWorkspace } from "../../components/BoardWorkspace/BoardWorkspace";
import { buildPgnHistory } from "../../components/Chessboard/pgnHistory";
import { MoveNotation } from "../../components/MoveNotation/MoveNotation";
import { PracticeMoveButtons } from "../../components/PracticeMoveButtons/PracticeMoveButtons";
import { Seo } from "../../components/Seo/Seo";
import { ShareExportPanel } from "../../components/ShareExportPanel/ShareExportPanel";
import { UsernamePickerModal } from "../../components/UsernamePickerModal/UsernamePickerModal";
import { useKeyboardShortcutSettings } from "../../context/AppSettings";
import { useAuth } from "../../context/AuthContext";
import { AnalysisEngineExplorerPanels } from "../../features/analysisWorkspace/AnalysisEngineExplorerPanels";
import { AnalysisToolbar } from "../../features/analysisWorkspace/AnalysisToolbar";
import {
  AnalysisWorkspaceLayout,
  AnalysisWorkspacePanel,
} from "../../features/analysisWorkspace/AnalysisWorkspaceLayout";
import { AtomicDbAnalysisBlock } from "../../features/analysisWorkspace/AtomicDbAnalysisBlock";
import {
  OpeningExplorerCompactHeader,
  OpeningExplorerPanel,
  OpeningExplorerResizeHandle,
} from "../../features/analysisWorkspace/OpeningExplorerPanel";
import { OpeningSearch } from "../../features/analysisWorkspace/OpeningSearch";
import {
  PuzzleComposer,
  PuzzleComposerButton,
  PuzzleCreationConfirmation,
} from "../../features/analysisWorkspace/PuzzleComposer";
import {
  useBoardAlignedPanelHeight,
  useDraftLauncherFocus,
  useOpeningExplorerSplit,
  useWorkspaceViewport,
} from "../../features/analysisWorkspace/useAnalysisWorkspaceLayout";
import { analysisBoardStyle } from "../../features/analysisWorkspace/workspaceSizing";
import { useAtomicDbAnalysis } from "../../hooks/useAtomicDbAnalysis";
import { useAtomicDbBoardAnalysis } from "../../hooks/useAtomicDbBoardAnalysis";
import { useAtomicDbEngineSettings } from "../../hooks/useAtomicDbEngineSettings";
import { useBoardDocument } from "../../hooks/useBoardDocument";
import { useBoardMoveEditing } from "../../hooks/useBoardMoveEditing";
import { useBoardWheelNavigation } from "../../hooks/useBoardWheelNavigation";
import { useMoveNotationLayout } from "../../hooks/useMoveNotationLayout";
import { useOpeningExplorer } from "../../hooks/useOpeningExplorer";
import { readPersistedState, usePersistedState } from "../../hooks/usePersistedState";
import { usePracticeReplica } from "../../hooks/usePracticeReplica";
import { useUsernamePicker } from "../../hooks/useUsernamePicker";
import { useWorkspaceShortcuts } from "../../hooks/useWorkspaceShortcuts";
import { buildBoardLoadNavigation, loadPuzzleDraftPgn } from "../../lib/analysis/boardLoading";
import { boardVariationNavigation, getBoardMoveState } from "../../lib/analysis/boardState";
import { readAnalysisHandoff } from "../../lib/analysis/handoff";
import { openingBoardDocument, openOpeningInNewTab } from "../../lib/analysis/openingBoard";
import { keyboardShortcutHint } from "../../lib/keyboardShortcuts";
import { excludePracticeMoves, practiceUnplayedMoves } from "../../lib/practice/continuations";
import { choosePracticeEngineMove } from "../../lib/practice/engineSelection";
import {
  handoffApplies,
  type PracticeHandoff,
  shouldUsePracticeEngine,
} from "../../lib/practice/engineSettings";
import {
  fetchPracticeExplorerResponse,
  fetchRandomPracticePlayer,
  PRACTICE_AUTOMOVE_MIN_THINK_MS,
  practiceEngineSearchOptions,
} from "../../lib/practice/moveSource";
import type { BoardPuzzleDraft, PuzzleCreationResult } from "../../lib/puzzles/puzzleSubmission";
import { serializeSanLinesToPgn, startingPlyFromFen } from "../../lib/puzzles/solutionPgn";
import type { AtomicOpeningRow } from "../../lib/supabase/types";
import {
  boardPly,
  type ChessboardState,
  type PlaybackCommand,
  type SolutionNavigation,
} from "../../types/chessboard";
import { ATOMIC_DB_HOME_URL, atomicDbPositionUrl } from "../../utils/atomicDb";
import { chooseDatabaseMove } from "../../utils/boardMoveSelection";
import { getBrowserStorageJson, setBrowserStorageJson } from "../../utils/browserStorage";
import { getErrorMessage } from "../../utils/errors";
import { formatGameCount } from "../../utils/formatters";
import { lichessAtomicAnalysisUrl } from "../../utils/lichess";
import {
  listContainsPlayer,
  type PracticeOpponentList,
  randomListPlayer,
  randomPracticeSide,
} from "./opponentLists";
import { PracticeOpponentListEditor, PracticeOpponentLists } from "./PracticeOpponentLists";
import {
  practicePath,
  practiceRouteParam,
  practiceUsernamesFromRoute,
  samePracticeUsernames,
} from "./practiceRoutes";
import { usePracticeClocks } from "./usePracticeClocks";
import {
  MAX_PRACTICE_PLAYERS,
  normalizeClockValue,
  normalizePracticeUsernames,
  type PracticeSide,
  usePracticeSettings,
} from "./usePracticeSettings";

const MOVES_OPEN_STORAGE_KEY = "atomic-puzzles.practice.moves-open";
const PRACTICE_BOARD_STORAGE_KEY = "atomic-puzzles.practice.board";
const practiceBoardSchema = z.object({
  fen: z.string().min(1),
  pgn: z.string(),
  line: z.number().int().nonnegative(),
  ply: z.number().int().nonnegative(),
  engineHandoff: z
    .object({ prefix: z.array(z.string()) })
    .nullable()
    .optional(),
});
const buildPracticePgn = (rootFen: string, moveText = ""): string =>
  [
    '[Variant "Atomic"]',
    '[SetUp "1"]',
    `[FEN "${rootFen}"]`,
    ...(moveText ? ["", moveText] : []),
  ].join("\n");

type PendingAutoMove = {
  fen: string;
  uci: string;
};

const formatClockTime = (milliseconds: number): string => {
  const safeMilliseconds = Math.max(0, milliseconds);
  const totalSeconds = Math.ceil(safeMilliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

const oppositeSide = (side: PracticeSide): PracticeSide => (side === "white" ? "black" : "white");

export const PracticePage = () => {
  const auth = useAuth();
  const keyboardShortcuts = useKeyboardShortcutSettings();
  const pauseShortcutHint = keyboardShortcutHint(keyboardShortcuts, "pausePractice");
  const explorerShortcutHint = keyboardShortcutHint(keyboardShortcuts, "toggleExplorer");
  const navigate = useNavigate();
  const routeParams = useParams({ strict: false });
  const routeOpponents =
    typeof routeParams.opponents === "string" ? routeParams.opponents : undefined;
  const routeOpponentUsernames = useMemo(
    () => practiceUsernamesFromRoute(routeOpponents),
    [routeOpponents],
  );
  const [atomicDbEngineSettings, setAtomicDbEngineSettings] = useAtomicDbEngineSettings({
    storageKey: "atomic-puzzles.practice.atomicdb-engine",
    defaultEnabled: false,
  });
  const { settings, setSettings, updateSettings } = usePracticeSettings();
  const {
    engine: practiceEngine,
    side,
    opponentMode,
    opponentSource,
    opponentUsernames,
    allowMultiplePlayers,
    opponentLists,
    activeOpponentListId,
    playerContinuation,
    showPerformance,
    clockMinutes,
    clockIncrementSeconds,
    clockEnabled,
  } = settings;
  const activeOpponentList = opponentLists.find((list) => list.id === activeOpponentListId);
  const [listEditor, setListEditor] = useState<PracticeOpponentList | null | undefined>();
  const closeListEditor = useCallback(() => setListEditor(undefined), []);
  const routeInitializedRef = useRef(false);
  const previousRouteOpponentsRef = useRef(routeOpponents);
  const navigateToPracticeOpponents = useCallback(
    (usernames: string[], replace = false): void => {
      void navigate({
        to: "/practice/{-$opponents}",
        params: { opponents: practiceRouteParam(usernames) },
        replace,
      });
    },
    [navigate],
  );
  const boardPanelRef = useRef<HTMLDivElement | null>(null);
  const lowerClockRef = useRef<HTMLDivElement | null>(null);
  const practicePanelRef = useRef<HTMLElement | null>(null);
  const movePanelRef = useRef<HTMLDivElement | null>(null);
  const lastAutoFenRef = useRef("");
  const [alternateMoveRequested, setAlternateMoveRequested] = useState(false);
  const [alternateMoveError, setAlternateMoveError] = useState("");
  const [{ restoredBoard, boardStorage }] = useState(() => {
    const search = typeof window === "undefined" ? "" : window.location.search;
    const boardStorage = new URLSearchParams(search).has("handoff") ? "session" : "local";
    if (boardStorage === "local") {
      return {
        boardStorage,
        restoredBoard: readPersistedState(PRACTICE_BOARD_STORAGE_KEY, practiceBoardSchema),
      } as const;
    }
    const saved = practiceBoardSchema.safeParse(
      getBrowserStorageJson("session", PRACTICE_BOARD_STORAGE_KEY, null),
    );
    const opening = readAnalysisHandoff(search);
    return {
      boardStorage,
      restoredBoard: saved.success ? saved.data : opening && { ...opening, engineHandoff: null },
    } as const;
  });
  const [boardState, setBoardState] = useState<ChessboardState | null>(null);
  const [practiceRootFen, setPracticeRootFen] = useState(restoredBoard?.fen ?? STARTING_FEN);
  const [navigation, setNavigation] = useState<SolutionNavigation | null>(() =>
    restoredBoard ? buildBoardLoadNavigation(restoredBoard) : null,
  );
  const navigationRef = useRef(navigation);
  const [puzzleDraft, setPuzzleDraft] = useState<BoardPuzzleDraft | null>(null);
  const [draftBoardState, setDraftBoardState] = useState<ChessboardState | null>(null);
  const [puzzleSaving, setPuzzleSaving] = useState(false);
  const [draftNavigation, setDraftNavigation] = useState<SolutionNavigation | null>(null);
  const [createdPuzzle, setCreatedPuzzle] = useState<PuzzleCreationResult | null>(null);
  const draftLauncherFocus = useDraftLauncherFocus();
  const [pendingAutoMove, setPendingAutoMove] = useState<PendingAutoMove | null>(null);
  const {
    isOpen: usernamePickerOpen,
    recentUsernames,
    open: openPicker,
    close: closeUsernamePicker,
    remember: rememberUsername,
    removeRecent: removeRecentUsername,
  } = useUsernamePicker("player");
  const [engineHandoff, setEngineHandoff] = useState<PracticeHandoff | null>(
    restoredBoard?.engineHandoff ?? null,
  );
  const [exhaustedFen, setExhaustedFen] = useState<string | null>(null);
  const [movesOpen, setMovesOpen] = usePersistedState(MOVES_OPEN_STORAGE_KEY, z.boolean(), false);
  const [draftExplorerOpen, setDraftExplorerOpen] = useState(false);
  const explorerOpen = puzzleDraft ? draftExplorerOpen : !movesOpen;
  const toggleExplorer = () => {
    if (puzzleDraft) setDraftExplorerOpen((open) => !open);
    else setMovesOpen((open) => !open);
    setSettingsOpen(false);
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notationLayout, setNotationLayout] = useMoveNotationLayout();
  const alignedPanelHeight = useBoardAlignedPanelHeight(
    practicePanelRef,
    boardPanelRef,
    lowerClockRef,
  );
  const {
    movePanelHeight,
    resizing: explorerResizing,
    separatorProps,
  } = useOpeningExplorerSplit({
    scope: "practice",
    enabled: explorerOpen,
    panelRef: practicePanelRef,
    movePanelRef,
    defaultPercent: 60,
  });
  const [hoveredMoveUci, setHoveredMoveUci] = useState<string | null>(null);
  const [randomPlayerLoading, setRandomPlayerLoading] = useState(false);
  const randomPlayerRequest = useRef<AbortController | null>(null);
  // A response from the archive must not overwrite a newer opponent selection.
  useEffect(
    () => () => randomPlayerRequest.current?.abort(),
    [opponentSource, opponentUsernames, allowMultiplePlayers, activeOpponentListId],
  );
  const [randomPlayerError, setRandomPlayerError] = useState("");
  const [dismissedError, setDismissedError] = useState("");
  const [gamePaused, setGamePaused] = useState(true);
  const [sessionStarted, setSessionStarted] = useState(false);

  const {
    canStepBack,
    canStepForward,
    currentFen,
    currentPly,
    currentMoves,
    activeLineIndex,
    lineTargets,
    lines: analysisLines,
    moveList,
    terminalOutcome,
  } = useMemo(() => getBoardMoveState(boardState, practiceRootFen), [boardState, practiceRootFen]);
  const randomSelectionPosition = useRef({ fen: currentFen, side });
  useEffect(() => {
    randomSelectionPosition.current = { fen: currentFen, side };
  }, [currentFen, side]);
  const handoffActive = handoffApplies(engineHandoff, currentMoves);
  const currentMoveKey = currentMoves.join(" ");
  useEffect(() => {
    if (
      !navigation &&
      engineHandoff &&
      !handoffApplies(engineHandoff, currentMoveKey ? currentMoveKey.split(" ") : [])
    )
      setEngineHandoff(null);
  }, [currentMoveKey, engineHandoff, navigation]);
  const draftBoard = getBoardMoveState(draftBoardState, puzzleDraft?.fen ?? currentFen);
  const analysisFen = puzzleDraft ? draftBoard.currentFen : currentFen;
  const {
    analysis: atomicDbAnalysis,
    displayedAnalysis,
    displayedFen,
    panelProps: analysisPanelProps,
    threatMode,
    threatMove,
    engineMoves,
    beginVariationPlayback,
    finishVariationPlayback,
    variationPlaying: atomicDbLinePlaying,
  } = useAtomicDbBoardAnalysis({
    currentFen: analysisFen,
    enabled: atomicDbEngineSettings.enabled,
    atomicDbEnabled: atomicDbEngineSettings.atomicDbEnabled !== false,
    navigation: puzzleDraft ? draftNavigation : navigation,
    lineCount: atomicDbEngineSettings.lineCount,
    atomicDbFollowUps: atomicDbEngineSettings.atomicDbFollowUps,
    terminalOutcome: puzzleDraft ? draftBoard.terminalOutcome : terminalOutcome,
  });
  const currentLichessAnalysisUrl = lichessAtomicAnalysisUrl(analysisFen);
  const currentTurn = boardState?.turn || "white";
  const gameFinished = terminalOutcome !== null;
  const opponentSide = oppositeSide(side);
  const alternateChoices = useMemo(
    () =>
      alternateMoveRequested && currentTurn === opponentSide && boardState
        ? practiceUnplayedMoves(practiceRootFen, analysisLines, currentFen)
        : undefined,
    [
      alternateMoveRequested,
      currentTurn,
      opponentSide,
      boardState,
      practiceRootFen,
      analysisLines,
      currentFen,
    ],
  );
  const hasAlternate = alternateChoices?.remaining.length !== 0;
  const isReplica = import.meta.env.DEV && settings.opponentModel !== "database";
  const replicaName = settings.opponentModel === "human" ? "Human model" : "Rechesster";
  const [replicaRetry, setReplicaRetry] = useState(0);
  const canUsePlayerSource =
    isReplica || opponentSource === "general" || opponentUsernames.length > 0;
  const practiceExplorerCacheKey = useMemo(
    () =>
      JSON.stringify({
        fen: analysisFen,
        opponentSource,
        opponentUsernames,
        opponentSide,
        playerContinuation,
        minGames: practiceEngine.minGames,
      }),
    [
      analysisFen,
      opponentSide,
      opponentSource,
      opponentUsernames,
      playerContinuation,
      practiceEngine.minGames,
    ],
  );
  const requestExplorer = useCallback(
    (signal: AbortSignal) => {
      if (!canUsePlayerSource) {
        setExhaustedFen(null);
        return null;
      }

      setExhaustedFen(null);
      return fetchPracticeExplorerResponse({
        fen: analysisFen,
        opponentSource,
        opponentUsernames,
        opponentSide,
        playerContinuation,
        minGames: practiceEngine.minGames,
        signal,
      });
    },
    [
      canUsePlayerSource,
      analysisFen,
      opponentSide,
      opponentSource,
      opponentUsernames,
      playerContinuation,
      practiceEngine.minGames,
    ],
  );
  const {
    moves: practiceMoves,
    recentGames,
    response: explorerResponse,
    status,
    error,
  } = useOpeningExplorer({
    enabled: explorerOpen || (!puzzleDraft && !handoffActive),
    fen: analysisFen,
    playerColor: opponentSide,
    showPerformance: opponentSource === "player" && showPerformance,
    request: requestExplorer,
    cacheKey: practiceExplorerCacheKey,
  });
  const databaseExhausted = handoffActive || exhaustedFen === currentFen;
  const engineFallbackReady =
    !isReplica && databaseExhausted && (handoffActive || status === "ready");
  const engineMoveAnalysis = useAtomicDbAnalysis(
    currentFen,
    practiceEngineSearchOptions(
      currentFen,
      practiceEngine,
      engineFallbackReady &&
        currentTurn === opponentSide &&
        !gamePaused &&
        hasAlternate &&
        navigation === null &&
        lastAutoFenRef.current !== currentFen,
      alternateChoices?.remaining,
    ),
  );
  const runningSide =
    clockEnabled &&
    !gamePaused &&
    !gameFinished &&
    !puzzleDraft &&
    currentPly === moveList.length &&
    !navigation &&
    (currentTurn === opponentSide ||
      ((isReplica || handoffActive || status === "ready") && !pendingAutoMove))
      ? currentTurn
      : null;
  const {
    remaining: remainingClockMs,
    expired: expiredSide,
    reset: resetClocks,
    addIncrement: addPracticeIncrement,
  } = usePracticeClocks(clockMinutes, clockIncrementSeconds, runningSide);
  const clockExpired = expiredSide !== null;
  const replicaError = usePracticeReplica({
    model: settings.opponentModel === "human" ? "human" : "rechesster",
    rating: settings.humanRating,
    opponentRating: settings.humanOpponentRating,
    enabled:
      isReplica &&
      !gamePaused &&
      !gameFinished &&
      !puzzleDraft &&
      !expiredSide &&
      !navigation &&
      !pendingAutoMove &&
      hasAlternate &&
      currentTurn === opponentSide &&
      lastAutoFenRef.current !== currentFen,
    fen: currentFen,
    rootFen: practiceRootFen,
    moves: currentMoves,
    clockMs: clockEnabled ? remainingClockMs[opponentSide] : null,
    timeControl: [clockMinutes * 60, clockIncrementSeconds],
    exclude: [...(alternateChoices?.played ?? [])],
    retry: replicaRetry,
    onMove: (uci) => {
      lastAutoFenRef.current = currentFen;
      setPendingAutoMove({ fen: currentFen, uci });
    },
  });
  useEffect(() => {
    if (expiredSide) setGamePaused(true);
  }, [expiredSide]);
  const popupError =
    replicaError ||
    alternateMoveError ||
    (status === "error" ? "Could not load database moves. Try again." : "") ||
    (engineMoveAnalysis.status === "error" ? engineMoveAnalysis.error : "") ||
    randomPlayerError;
  const visiblePopupError = popupError && popupError !== dismissedError ? popupError : "";

  useEffect(() => {
    if (!popupError) setDismissedError("");
  }, [popupError]);

  const selectedPlayerSummary =
    opponentUsernames.length === 0
      ? "Player"
      : opponentUsernames.length === 1
        ? opponentUsernames[0]
        : opponentUsernames.join(", ");
  const selectedPlayerTabLabel =
    opponentUsernames.length === 0
      ? "Player"
      : opponentUsernames.length === 1
        ? opponentUsernames[0]
        : `${opponentUsernames[0]} +${opponentUsernames.length - 1}`;
  const selectedPlayerTabDetail = activeOpponentList
    ? `${activeOpponentList.name} · as ${opponentSide}`
    : opponentUsernames.length > 1
      ? `${opponentUsernames.length} players · as ${opponentSide}`
      : `as ${opponentSide}`;
  const practiceMoveText = serializeSanLinesToPgn(practiceRootFen, analysisLines);
  const currentPracticePgn = buildPracticePgn(practiceRootFen, practiceMoveText);
  const draftMoveText = puzzleDraft
    ? serializeSanLinesToPgn(puzzleDraft.fen, draftBoard.lines)
    : "";

  useEffect(() => {
    if (!boardState || navigation || boardState.status === "Invalid PGN") return;
    setBrowserStorageJson(boardStorage, PRACTICE_BOARD_STORAGE_KEY, {
      fen: practiceRootFen,
      pgn: practiceMoveText,
      line: activeLineIndex,
      ply: currentPly,
      engineHandoff: handoffActive ? engineHandoff : null,
    });
  }, [
    activeLineIndex,
    boardState,
    boardStorage,
    currentPly,
    navigation,
    practiceMoveText,
    practiceRootFen,
    engineHandoff,
    handoffActive,
  ]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (puzzleDraft) {
      url.searchParams.set("puzzle", String(puzzleDraft.sourcePly));
      url.hash = `ply-${draftBoard.currentPly}`;
    } else if (url.searchParams.has("puzzle")) {
      url.searchParams.delete("puzzle");
      url.hash = "";
    }
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, "", url);
    }
  }, [draftBoard.currentPly, puzzleDraft]);
  const totalGames = practiceMoves.reduce((total, move) => total + move.games, 0);
  const canRunPractice =
    !puzzleDraft && canUsePlayerSource && !gameFinished && !(clockEnabled && clockExpired);
  const maxPracticePlayers = allowMultiplePlayers ? MAX_PRACTICE_PLAYERS : 1;
  const canAddPracticePlayer = opponentUsernames.length < maxPracticePlayers;
  const canChoosePracticePlayer = allowMultiplePlayers ? canAddPracticePlayer : true;

  const queueNavigation = useCallback((nextNavigation: SolutionNavigation): void => {
    navigationRef.current = nextNavigation;
    setNavigation(nextNavigation);
  }, []);

  const clearHandledNavigation = useCallback(
    (handledNavigation: SolutionNavigation | null): void => {
      if (navigationRef.current !== handledNavigation) return;

      navigationRef.current = null;
      setNavigation(null);
    },
    [],
  );

  const clearAutoMoveState = useCallback((): void => {
    lastAutoFenRef.current = "";
    setPendingAutoMove(null);
    setExhaustedFen(null);
    setAlternateMoveRequested(false);
    setAlternateMoveError("");
  }, []);

  const resetOpponentMoveChoices = useCallback((): void => {
    clearAutoMoveState();
    setEngineHandoff(null);
  }, [clearAutoMoveState]);

  const previousOpponent = useRef({ engine: practiceEngine, model: settings.opponentModel });
  useEffect(() => {
    if (!hasAlternate && !navigation) {
      setAlternateMoveError("All legal opponent moves are already in the PGN.");
      setAlternateMoveRequested(false);
      setGamePaused(true);
    }
  }, [hasAlternate, navigation]);

  useEffect(() => {
    const { engine, model } = previousOpponent.current;
    if (engine === practiceEngine && model === settings.opponentModel) return;
    previousOpponent.current = { engine: practiceEngine, model: settings.opponentModel };
    resetOpponentMoveChoices();
    setGamePaused(true);
  }, [practiceEngine, settings.opponentModel, resetOpponentMoveChoices]);

  const resetPracticeClock = useCallback(
    (minutes = clockMinutes, pauseGame = true): void => {
      resetClocks(minutes);
      if (pauseGame) setGamePaused(true);
    },
    [clockMinutes, resetClocks],
  );

  useEffect(() => {
    if (
      isReplica ||
      !canUsePlayerSource ||
      status !== "ready" ||
      databaseExhausted ||
      gamePaused ||
      !hasAlternate ||
      currentTurn !== opponentSide ||
      navigation ||
      pendingAutoMove ||
      lastAutoFenRef.current === currentFen
    ) {
      return;
    }

    const games = practiceMoves.reduce((sum, move) => sum + Math.max(0, move.games), 0);
    const autoMove = shouldUsePracticeEngine(games, practiceEngine.minGames)
      ? null
      : chooseDatabaseMove(
          excludePracticeMoves(currentFen, practiceMoves, alternateChoices?.played),
          opponentMode,
        );
    if (!autoMove) {
      // The selected player -> optional general database chain is complete. The shared AtomicDB
      // analysis path takes over from here and falls back to Atomic-Stockfish when necessary.
      setExhaustedFen(currentFen);
      setEngineHandoff({ prefix: [...currentMoves] });
      return;
    }

    const timeout = window.setTimeout(() => {
      lastAutoFenRef.current = currentFen;
      setPendingAutoMove({ fen: currentFen, uci: autoMove.uci });
    }, PRACTICE_AUTOMOVE_MIN_THINK_MS);

    return () => window.clearTimeout(timeout);
  }, [
    isReplica,
    canUsePlayerSource,
    currentFen,
    currentTurn,
    databaseExhausted,
    gamePaused,
    alternateChoices,
    hasAlternate,
    navigation,
    opponentMode,
    opponentSide,
    opponentSource,
    pendingAutoMove,
    practiceMoves,
    practiceEngine.minGames,
    currentMoves,
    playerContinuation,
    status,
  ]);

  useEffect(() => {
    setHoveredMoveUci(null);
  }, [analysisFen]);

  useEffect(() => {
    if (
      !engineFallbackReady ||
      !hasAlternate ||
      currentTurn !== opponentSide ||
      gamePaused ||
      navigation ||
      lastAutoFenRef.current === currentFen
    ) {
      return;
    }
    if (engineMoveAnalysis.status !== "ready" || engineMoveAnalysis.result?.fen !== currentFen) {
      return;
    }

    const position = engineMoveAnalysis.result.position;
    const uci = position
      ? choosePracticeEngineMove(
          currentFen,
          position,
          engineMoveAnalysis.principalVariations,
          practiceEngine,
          alternateChoices?.played,
        )
      : null;
    if (!uci) return;

    lastAutoFenRef.current = currentFen;
    setPendingAutoMove({ fen: currentFen, uci });
  }, [
    currentFen,
    currentTurn,
    engineFallbackReady,
    hasAlternate,
    engineMoveAnalysis,
    alternateChoices,
    practiceEngine,
    gamePaused,
    navigation,
    opponentSide,
  ]);

  useEffect(() => {
    if (!pendingAutoMove || navigation) return;

    setAlternateMoveRequested(false);
    queueNavigation({ type: "play", uci: pendingAutoMove.uci });
  }, [navigation, pendingAutoMove, queueNavigation]);

  useEffect(() => {
    if (!pendingAutoMove || currentTurn === opponentSide) return;

    setPendingAutoMove(null);
  }, [currentTurn, opponentSide, pendingAutoMove]);

  const playPracticeMove = useCallback(
    (uci: string): void => {
      if (puzzleDraft) {
        setHoveredMoveUci(null);
        setDraftNavigation({ type: "play", uci });
        return;
      }
      clearAutoMoveState();
      setHoveredMoveUci(null);
      queueNavigation({ type: "play", uci });
    },
    [queueNavigation, clearAutoMoveState, puzzleDraft],
  );

  const playAtomicDbLine = useCallback(
    (ucis: string[]): void => {
      const firstMove = ucis[0];
      if (!firstMove) return;
      if (ucis.length === 1) {
        playPracticeMove(firstMove);
        return;
      }

      clearAutoMoveState();
      setHoveredMoveUci(null);
      setGamePaused(true);
      beginVariationPlayback();
      queueNavigation({ type: "line", ucis });
    },
    [beginVariationPlayback, clearAutoMoveState, playPracticeMove, queueNavigation],
  );

  const toggleGamePaused = useCallback((): void => {
    if (!canRunPractice) return;

    if (gamePaused) {
      setAtomicDbEngineSettings((current) => ({ ...current, enabled: false }));
      lastAutoFenRef.current = "";
      setReplicaRetry((value) => value + 1);
      setSessionStarted(true);
      setGamePaused(false);
      return;
    }

    lastAutoFenRef.current = "";
    setPendingAutoMove(null);
    setGamePaused(true);
  }, [canRunPractice, gamePaused, setAtomicDbEngineSettings]);

  useEffect(() => {
    if (!gameFinished) return;

    setPendingAutoMove(null);
    setGamePaused(true);
  }, [gameFinished]);

  const updateClockEnabled = useCallback(
    (enabled: boolean): void => {
      updateSettings({ clockEnabled: enabled });
      if (enabled) {
        resetPracticeClock(clockMinutes, false);
      }
    },
    [clockMinutes, resetPracticeClock, updateSettings],
  );

  const requestNavigation = useCallback(
    (command: PlaybackCommand): void => {
      if (puzzleDraft) {
        setDraftNavigation({ type: "command", command });
        return;
      }
      clearAutoMoveState();
      if (command === "previous" || command === "start") {
        setGamePaused(true);
      }
      queueNavigation({ type: "command", command });
    },
    [clearAutoMoveState, puzzleDraft, queueNavigation],
  );

  const navigateToPly = useCallback(
    (plyIndex: number): void => {
      clearAutoMoveState();
      if (plyIndex < currentPly) {
        setGamePaused(true);
      }
      queueNavigation({ type: "history", ply: plyIndex });
    },
    [clearAutoMoveState, currentPly, queueNavigation],
  );

  const navigateToAnalysisMove = useCallback(
    (lineIndex: number, moveIndex: number): void => {
      clearAutoMoveState();
      if (moveIndex + 1 < currentPly) setGamePaused(true);
      const target = boardVariationNavigation(lineTargets, lineIndex, moveIndex);
      if (target) queueNavigation(target);
    },
    [clearAutoMoveState, currentPly, lineTargets, queueNavigation],
  );

  const moveEditing = useBoardMoveEditing({
    fen: practiceRootFen,
    lines: analysisLines,
    lineTargets,
    onNavigate: (next) => {
      clearAutoMoveState();
      setGamePaused(true);
      queueNavigation(next);
    },
  });
  const draftMoveEditing = useBoardMoveEditing({
    fen: puzzleDraft?.fen ?? practiceRootFen,
    lines: draftBoard.lines,
    lineTargets: draftBoard.lineTargets,
    onNavigate: setDraftNavigation,
    disabled: puzzleSaving,
  });

  const handleBoardStateChange = useCallback(
    (nextState: ChessboardState): void => {
      const command = navigationRef.current;
      if (
        (!command || command.type === "play") &&
        !gamePaused &&
        clockEnabled &&
        boardState?.turn &&
        nextState.turn !== boardState.turn &&
        boardPly(nextState) > boardPly(boardState)
      )
        addPracticeIncrement(boardState.turn);
      setBoardState(nextState);
    },
    [addPracticeIncrement, boardState, clockEnabled, gamePaused],
  );

  const handleNavigationHandled = useCallback((): void => {
    const handledNavigation = navigationRef.current;
    if (handledNavigation?.type === "line") finishVariationPlayback();
    clearHandledNavigation(handledNavigation);
  }, [clearHandledNavigation, finishVariationPlayback]);

  useBoardWheelNavigation({
    boardPanelRef,
    canStepBack: puzzleDraft ? draftBoard.canStepBack : canStepBack,
    canStepForward: puzzleDraft ? draftBoard.canStepForward : canStepForward,
    onNavigate: requestNavigation,
  });

  const flipPracticeSide = useCallback((): void => {
    resetOpponentMoveChoices();
    resetPracticeClock();
    setSettings((current) => ({ ...current, side: oppositeSide(current.side) }));
  }, [resetOpponentMoveChoices, resetPracticeClock, setSettings]);

  const openUsernamePicker = useCallback((): void => {
    updateSettings({ opponentSource: "player" });
    openPicker();
  }, [openPicker, updateSettings]);

  const pauseForOpponentChange = useCallback((): void => {
    resetOpponentMoveChoices();
    setHoveredMoveUci(null);
    resetPracticeClock();
  }, [resetOpponentMoveChoices, resetPracticeClock]);

  useEffect(() => {
    const firstRender = !routeInitializedRef.current;
    if (!firstRender && previousRouteOpponentsRef.current === routeOpponents) return;
    routeInitializedRef.current = true;
    previousRouteOpponentsRef.current = routeOpponents;

    if (routeOpponentUsernames.length === 0) {
      if (firstRender && opponentSource === "player" && opponentUsernames.length > 0) {
        navigateToPracticeOpponents(opponentUsernames, true);
      } else if (!firstRender && opponentSource !== "general") {
        updateSettings({ opponentSource: "general", activeOpponentListId: null });
        pauseForOpponentChange();
      }
      return;
    }

    // Opponent actions already update settings, reset clocks and select the URL.
    // Only apply route changes coming from outside those actions.
    if (
      opponentSource === "player" &&
      samePracticeUsernames(opponentUsernames, routeOpponentUsernames)
    ) {
      return;
    }

    setSettings((current) => {
      const list = current.opponentLists.find((entry) => entry.id === current.activeOpponentListId);
      const keepList =
        list &&
        routeOpponentUsernames.length === 1 &&
        listContainsPlayer(list, routeOpponentUsernames[0]);
      return {
        ...current,
        opponentSource: "player",
        opponentUsernames: routeOpponentUsernames,
        allowMultiplePlayers: routeOpponentUsernames.length > 1,
        activeOpponentListId: keepList ? current.activeOpponentListId : null,
      };
    });
    if (firstRender) setEngineHandoff(null);
    else pauseForOpponentChange();
  }, [
    navigateToPracticeOpponents,
    opponentSource,
    opponentUsernames,
    pauseForOpponentChange,
    routeOpponentUsernames,
    routeOpponents,
    setSettings,
    updateSettings,
  ]);

  const equipOpponentList = (
    list: PracticeOpponentList,
    fen = currentFen,
    savedLists = opponentLists,
  ): void => {
    const username = randomListPlayer(list);
    const nextSide = randomPracticeSide(fen, side);
    updateSettings({
      opponentLists: savedLists,
      activeOpponentListId: list.id,
      opponentSource: "player",
      opponentUsernames: [username],
      allowMultiplePlayers: false,
      side: nextSide,
    });
    navigateToPracticeOpponents([username]);
    pauseForOpponentChange();
    setRandomPlayerError("");
  };

  const selectOpponentList = (id: string): void => {
    const list = opponentLists.find((entry) => entry.id === id);
    if (list) equipOpponentList(list);
    else updateSettings({ activeOpponentListId: null });
  };

  const saveOpponentList = (list: PracticeOpponentList): void => {
    const nextLists = opponentLists.some((entry) => entry.id === list.id)
      ? opponentLists.map((entry) => (entry.id === list.id ? list : entry))
      : [...opponentLists, list];
    if (activeOpponentListId === list.id && listContainsPlayer(list, opponentUsernames[0])) {
      updateSettings({ opponentLists: nextLists });
    } else {
      equipOpponentList(list, currentFen, nextLists);
    }
    closeListEditor();
  };

  const deleteOpponentList = (id: string): void => {
    updateSettings({
      opponentLists: opponentLists.filter((list) => list.id !== id),
      activeOpponentListId: activeOpponentListId === id ? null : activeOpponentListId,
    });
    closeListEditor();
  };

  const boardDocument = useBoardDocument({
    fen: currentFen,
    pgn: currentPracticePgn,
    boardState,
    pgnAfterFenCommit: (nextFen) => buildPracticePgn(nextFen),
    onCommitFen: (nextFen) => {
      resetOpponentMoveChoices();
      setHoveredMoveUci(null);
      resetPracticeClock();
      setSessionStarted(false);
      setPracticeRootFen(nextFen);
      queueNavigation(buildBoardLoadNavigation({ fen: nextFen }));
    },
    onCommitPgn: (draft, initialFen) => {
      const nextRootFen = initialFen ?? practiceRootFen;
      const imported = buildPgnHistory(nextRootFen, draft);
      if (!imported.ok) throw new Error(imported.error);
      if (practiceMoveText && imported.history.plies.length <= 1) {
        throw new Error("Use Start over to clear the practice PGN.");
      }
      resetOpponentMoveChoices();
      setHoveredMoveUci(null);
      resetPracticeClock();
      setSessionStarted(false);
      if (initialFen) setPracticeRootFen(initialFen);
      queueNavigation(buildBoardLoadNavigation({ fen: nextRootFen, pgn: draft }));
    },
  });

  const restartPracticeGame = (): void => {
    if (activeOpponentList) equipOpponentList(activeOpponentList, practiceRootFen);
    else pauseForOpponentChange();
    setSessionStarted(false);
    boardDocument.resetDrafts(practiceRootFen, buildPracticePgn(practiceRootFen));
    queueNavigation(buildBoardLoadNavigation({ fen: practiceRootFen }));
  };

  const selectOpening = (opening: AtomicOpeningRow): void => {
    const document = openingBoardDocument(practiceRootFen, analysisLines, opening);
    if (!document) {
      openOpeningInNewTab(opening, side, window.location.pathname);
      return;
    }
    resetOpponentMoveChoices();
    setHoveredMoveUci(null);
    resetPracticeClock();
    setSessionStarted(false);
    setEngineHandoff(null);
    setPracticeRootFen(document.fen);
    queueNavigation(buildBoardLoadNavigation(document));
  };

  const draftDocument = useBoardDocument({
    fen: puzzleDraft?.fen ?? "",
    pgn: draftMoveText,
    boardState: draftBoardState,
    onCommitFen: () => {},
    onCommitPgn: (pgn, initialFen) => {
      if (puzzleDraft) setDraftNavigation(loadPuzzleDraftPgn(puzzleDraft.fen, pgn, initialFen));
    },
  });

  const startPuzzle = (event: MouseEvent<HTMLButtonElement>): void => {
    if (!boardState || gameFinished || navigation || puzzleDraft) return;
    draftLauncherFocus.remember(event.currentTarget);
    setGamePaused(true);
    clearAutoMoveState();
    setHoveredMoveUci(null);
    setCreatedPuzzle(null);
    setDraftBoardState(null);
    setDraftExplorerOpen(false);
    setPuzzleDraft({
      fen: currentFen,
      orientation: currentTurn,
      sourcePly: currentPly,
      positionHistory: { positionInitialFen: practiceRootFen, positionMoves: currentMoves },
    });
  };

  const closePuzzle = (result?: PuzzleCreationResult): void => {
    setPuzzleDraft(null);
    setDraftNavigation(null);
    setDraftBoardState(null);
    setHoveredMoveUci(null);
    if (result) setCreatedPuzzle(result);
    draftLauncherFocus.restore();
  };

  const navigateToDraftMove = (line: number, index: number): void => {
    const target = boardVariationNavigation(draftBoard.lineTargets, line, index);
    if (target) setDraftNavigation(target);
  };

  const commitUsername = useCallback(
    (nextUsername: string, randomizedSide?: PracticeSide): void => {
      const trimmedUsername = nextUsername.trim();
      if (!trimmedUsername) return;

      const nextUsernames = allowMultiplePlayers
        ? normalizePracticeUsernames([...opponentUsernames, trimmedUsername])
        : [trimmedUsername];

      setSettings((current) => ({
        ...current,
        opponentUsernames: nextUsernames,
        opponentSource: "player",
        activeOpponentListId: null,
        ...(randomizedSide ? { side: randomizedSide } : {}),
      }));
      navigateToPracticeOpponents(nextUsernames);
      pauseForOpponentChange();
      rememberUsername(trimmedUsername);

      if (!allowMultiplePlayers) {
        closeUsernamePicker();
      }
    },
    [
      allowMultiplePlayers,
      closeUsernamePicker,
      navigateToPracticeOpponents,
      opponentUsernames,
      rememberUsername,
      pauseForOpponentChange,
      setSettings,
    ],
  );

  const selectRandomPlayer = async (): Promise<void> => {
    if (randomPlayerRequest.current || !canChoosePracticePlayer || navigation) return;
    if (activeOpponentList) {
      equipOpponentList(activeOpponentList);
      return;
    }

    const request = new AbortController();
    randomPlayerRequest.current = request;
    setRandomPlayerLoading(true);
    setRandomPlayerError("");

    try {
      const data = await fetchRandomPracticePlayer(request.signal);
      if (request.signal.aborted) return;
      const { fen, side } = randomSelectionPosition.current;
      commitUsername(data.username, randomPracticeSide(fen, side));
    } catch (randomError) {
      if (!request.signal.aborted)
        setRandomPlayerError(getErrorMessage(randomError, "Could not select a random player"));
    } finally {
      randomPlayerRequest.current = null;
      setRandomPlayerLoading(false);
    }
  };

  const clearSelectedPlayers = (): void => {
    updateSettings({ opponentUsernames: [], opponentSource: "player", activeOpponentListId: null });
    navigateToPracticeOpponents([]);
    resetOpponentMoveChoices();
  };

  const removeOpponentUsername = useCallback(
    (usernameToRemove: string): void => {
      const nextUsernames = opponentUsernames.filter(
        (username) => username.toLowerCase() !== usernameToRemove.toLowerCase(),
      );
      updateSettings({ opponentUsernames: nextUsernames });
      navigateToPracticeOpponents(nextUsernames);
      pauseForOpponentChange();
    },
    [navigateToPracticeOpponents, opponentUsernames, pauseForOpponentChange, updateSettings],
  );

  const updateAllowMultiplePlayers = (allowMultiple: boolean): void => {
    const nextUsernames = allowMultiple ? opponentUsernames : opponentUsernames.slice(0, 1);
    updateSettings({ allowMultiplePlayers: allowMultiple, opponentUsernames: nextUsernames });
    if (!allowMultiple && opponentSource === "player") navigateToPracticeOpponents(nextUsernames);
    pauseForOpponentChange();
  };

  const showGeneralOpponent = (): void => {
    if (opponentSource === "general") return;
    updateSettings({ opponentSource: "general", activeOpponentListId: null });
    navigateToPracticeOpponents([]);
    pauseForOpponentChange();
  };

  const showPlayerOpponent = (): void => {
    if (opponentSource !== "player") {
      updateSettings({ opponentSource: "player" });
      navigateToPracticeOpponents(opponentUsernames);
      pauseForOpponentChange();
    }
    if (opponentUsernames.length === 0) openUsernamePicker();
  };

  const requestAlternateAutoMove = useCallback((): void => {
    if (navigation || (currentTurn !== opponentSide && !canStepBack)) return;
    clearAutoMoveState();
    setAlternateMoveRequested(true);
    setReplicaRetry((value) => value + 1);
    setSessionStarted(true);
    setGamePaused(false);

    if (currentTurn !== opponentSide && canStepBack) {
      queueNavigation({ type: "command", command: "previous" });
    }
  }, [canStepBack, clearAutoMoveState, currentTurn, opponentSide, queueNavigation, navigation]);

  useWorkspaceShortcuts({
    blocked: usernamePickerOpen || listEditor !== undefined || settingsOpen || puzzleSaving,
    engineEnabled: atomicDbEngineSettings.enabled,
    moves: practiceMoves,
    status,
    explorerOpen,
    onPlay: playPracticeMove,
    onExplorer: toggleExplorer,
    onPause: puzzleDraft ? undefined : toggleGamePaused,
    onAlternate: puzzleDraft ? undefined : requestAlternateAutoMove,
  });

  const practiceSettingsContent = (
    <div className="analysisFilterPanel practiceSettingsPanel" id="practice-settings-panel">
      <PracticeOpponentLists
        lists={opponentLists}
        activeList={activeOpponentList}
        disabled={randomPlayerLoading || Boolean(puzzleDraft || navigation)}
        onSelect={selectOpponentList}
        onEdit={setListEditor}
      />
      {opponentSource === "player" ? (
        <>
          {!activeOpponentList ? (
            <div className="analysisPlayerSettings practicePlayerSettings">
              <span>{allowMultiplePlayers ? "Players" : "Player"}</span>
              <div
                className={`practicePlayerChooserRow ${allowMultiplePlayers ? "multiple" : "single"}`}
              >
                <button
                  type="button"
                  className="analysisPlayerNameButton"
                  onClick={openUsernamePicker}
                  disabled={!canChoosePracticePlayer}
                >
                  {canChoosePracticePlayer
                    ? allowMultiplePlayers
                      ? "Add player"
                      : opponentUsernames[0] || "Choose player"
                    : "Player limit reached"}
                </button>
                {allowMultiplePlayers && opponentUsernames.length ? (
                  <button
                    type="button"
                    className="analysisOpponentClearButton"
                    aria-label={allowMultiplePlayers ? "Clear players" : "Clear player"}
                    title={allowMultiplePlayers ? "Clear players" : "Clear player"}
                    onClick={clearSelectedPlayers}
                  >
                    <FontAwesomeIcon icon={faXmark} />
                  </button>
                ) : null}
              </div>
              {allowMultiplePlayers && opponentUsernames.length ? (
                <div className="practicePlayerChipList" aria-label="Selected players">
                  {opponentUsernames.map((opponentUsername) => (
                    <span className="practicePlayerChip" key={opponentUsername}>
                      <span>{opponentUsername}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${opponentUsername}`}
                        onClick={() => removeOpponentUsername(opponentUsername)}
                      >
                        <FontAwesomeIcon icon={faXmark} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          <label className="analysisFilterCheckbox">
            <span>Show performance rating</span>
            <input
              type="checkbox"
              checked={showPerformance}
              onChange={(event) => updateSettings({ showPerformance: event.target.checked })}
            />
          </label>
        </>
      ) : null}

      <div className="practiceSettingGroup">
        <span>Move choice</span>
        <div className="practiceModeGrid" role="group" aria-label="Database move selection">
          <button
            type="button"
            className={opponentMode === "frequency" ? "active" : ""}
            aria-pressed={opponentMode === "frequency"}
            onClick={() => updateSettings({ opponentMode: "frequency" })}
          >
            Frequency
          </button>
          <button
            type="button"
            className={opponentMode === "random" ? "active" : ""}
            aria-pressed={opponentMode === "random"}
            onClick={() => updateSettings({ opponentMode: "random" })}
          >
            Random
          </button>
          <button
            type="button"
            className={opponentMode === "popular" ? "active" : ""}
            aria-pressed={opponentMode === "popular"}
            onClick={() => updateSettings({ opponentMode: "popular" })}
          >
            Popular
          </button>
        </div>
      </div>

      <label className="practiceCheckbox">
        <span>Enable clock</span>
        <input
          type="checkbox"
          checked={clockEnabled}
          onChange={(event) => updateClockEnabled(event.target.checked)}
        />
      </label>

      {clockEnabled ? (
        <div className="practiceSettingGroup">
          <div className="practiceTimeControl" aria-label="Practice time control">
            <label>
              <span>Minutes</span>
              <input
                type="number"
                min="0"
                max="180"
                step="1"
                value={clockMinutes}
                onChange={(event) => {
                  const nextMinutes = normalizeClockValue(event.target.value, 0, 180);
                  updateSettings({ clockMinutes: nextMinutes });
                  resetPracticeClock(nextMinutes);
                }}
              />
            </label>
            <span aria-hidden="true">+</span>
            <label>
              <span>Increment</span>
              <input
                type="number"
                min="0"
                max="60"
                step="1"
                value={clockIncrementSeconds}
                onChange={(event) =>
                  updateSettings({
                    clockIncrementSeconds: normalizeClockValue(event.target.value, 0, 60),
                  })
                }
              />
            </label>
          </div>
        </div>
      ) : null}

      {!activeOpponentList ? (
        <label className="practiceCheckbox">
          <span>Allow multiple players</span>
          <input
            type="checkbox"
            checked={allowMultiplePlayers}
            onChange={(event) => updateAllowMultiplePlayers(event.target.checked)}
          />
        </label>
      ) : null}

      {opponentSource === "player" ? (
        <div className="practiceSettingGroup">
          <span>Continue with</span>
          <div className="practiceSegmented" role="group" aria-label="Player continuation">
            <button
              type="button"
              className={playerContinuation === "general" ? "active" : ""}
              aria-pressed={playerContinuation === "general"}
              onClick={() => {
                updateSettings({ playerContinuation: "general" });
                resetOpponentMoveChoices();
              }}
            >
              General DB
            </button>
            <button
              type="button"
              className={playerContinuation === "engine" ? "active" : ""}
              aria-pressed={playerContinuation === "engine"}
              onClick={() => {
                updateSettings({ playerContinuation: "engine" });
                resetOpponentMoveChoices();
              }}
            >
              <FontAwesomeIcon icon={faRobot} />
              <span>Engine</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );

  const practiceOpeningExplorer = explorerOpen ? (
    <OpeningExplorerPanel
      className={`practiceMovesPanel ${settingsOpen ? "settingsOpen" : ""}`}
      ariaLabel="Opening explorer"
      tableClassName="practiceMoveTableWrap"
      displayProps={
        settingsOpen
          ? undefined
          : {
              moves: practiceMoves,
              recentGames,
              summary: explorerResponse?.summary,
              status,
              error,
              emptyMessage:
                opponentSource === "player" && opponentUsernames.length === 0
                  ? "Choose a player or use the general database."
                  : "No database continuation.",
              showPerformance: opponentSource === "player" && showPerformance,
              orientation: puzzleDraft?.orientation ?? side,
              currentPly: puzzleDraft ? draftBoard.currentPly : currentPly,
              onPlayMove: playPracticeMove,
              onHoverMove: setHoveredMoveUci,
              showInlineError: false,
            }
      }
    >
      <OpeningExplorerResizeHandle {...separatorProps} />
      <section className="practiceSettings" aria-label="Opponent settings">
        <OpeningExplorerCompactHeader
          controlsId="practice-settings-panel"
          settingsOpen={settingsOpen}
          settingsTitle="Practice settings"
          tabListLabel="Opponent source"
          onSettingsToggle={() => setSettingsOpen((open) => !open)}
        >
          <button
            type="button"
            role="tab"
            className={opponentSource === "general" ? "active" : ""}
            aria-selected={opponentSource === "general"}
            onClick={showGeneralOpponent}
          >
            <FontAwesomeIcon icon={faBookOpen} />
            <span>General</span>
          </button>
          <button
            type="button"
            role="tab"
            className={opponentSource === "player" ? "active" : ""}
            aria-selected={opponentSource === "player"}
            title={`${selectedPlayerSummary} as ${opponentSide}`}
            onClick={showPlayerOpponent}
          >
            <span className="analysisExplorerPlayerLabel">
              <span>{selectedPlayerTabLabel}</span>
              <small>{selectedPlayerTabDetail}</small>
            </span>
          </button>
        </OpeningExplorerCompactHeader>
        {settingsOpen ? practiceSettingsContent : null}
      </section>
    </OpeningExplorerPanel>
  ) : null;

  const { width: viewportWidth } = useWorkspaceViewport();
  const pageStyle = analysisBoardStyle(viewportWidth);

  return (
    <AnalysisWorkspaceLayout
      data-board-resize="practice"
      className="practicePage"
      style={pageStyle}
    >
      <Seo
        title={
          opponentSource === "player" && opponentUsernames.length === 1
            ? `Practice against ${opponentUsernames[0]}`
            : "Opening Database Practice"
        }
        description={
          opponentSource === "player" && opponentUsernames.length === 1
            ? `Practice atomic openings against games played by ${opponentUsernames[0]}.`
            : "Practice atomic openings against the general database or selected players' games."
        }
        path={opponentSource === "player" ? practicePath(opponentUsernames) : "/practice"}
      />

      <AnalysisWorkspacePanel
        ref={practicePanelRef}
        className={`practicePanel ${puzzleDraft ? "puzzleDraftOpen" : ""} ${explorerOpen ? "explorerOpen" : "explorerCollapsed"} ${movePanelHeight !== null ? "customExplorerSplit" : ""} ${movePanelHeight === 0 ? "movesCollapsed" : ""} ${explorerResizing ? "explorerResizing" : ""}`}
        style={
          {
            ...(alignedPanelHeight === null
              ? {}
              : {
                  "--analysis-side-panel-height": `${alignedPanelHeight}px`,
                  "--analysis-side-panel-max-height": `${alignedPanelHeight}px`,
                }),
            ...(movePanelHeight === null
              ? {}
              : {
                  "--practice-move-panel-height": `${movePanelHeight}px`,
                }),
          } as CSSProperties
        }
        aria-label="Practice controls"
      >
        <div className="practiceSessionControls" role="group" aria-label="Practice session">
          <div className="practiceHeaderTitle">
            <h1>{isReplica ? `Practice against ${replicaName}` : "Opening Database Practice"}</h1>
          </div>
          <div className="practiceStatus" aria-live="polite">
            <strong>
              {isReplica
                ? `${replicaName}${settings.opponentModel === "human" ? ` · ${settings.humanRating}` : ""}`
                : totalGames
                  ? `${formatGameCount(totalGames)} games`
                  : "0 games"}
            </strong>
          </div>

          <PracticeMoveButtons
            paused={gamePaused}
            onToggle={toggleGamePaused}
            onRandom={() => void selectRandomPlayer()}
            onDifferent={requestAlternateAutoMove}
            toggleLabel={
              gamePaused ? (sessionStarted ? "Resume game" : "Start game") : "Pause game"
            }
            toggleTitle={`${gamePaused ? "Start or resume game" : "Pause game"}${pauseShortcutHint ? ` (${pauseShortcutHint})` : ""}`}
            toggleDisabled={!canRunPractice}
            randomDisabled={
              isReplica ||
              Boolean(puzzleDraft || navigation) ||
              randomPlayerLoading ||
              !canChoosePracticePlayer
            }
            differentDisabled={
              Boolean(puzzleDraft || navigation) ||
              (currentTurn !== opponentSide && !canStepBack) ||
              (!isReplica && !handoffActive && status !== "ready")
            }
            afterToggle={
              <button
                type="button"
                onClick={restartPracticeGame}
                disabled={Boolean(puzzleDraft)}
                aria-label="Start over"
                title="Start over from the initial position"
              >
                <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
              </button>
            }
          />
          {createdPuzzle ? (
            <PuzzleCreationConfirmation
              className="practicePuzzleConfirmation"
              result={createdPuzzle}
            />
          ) : null}
        </div>

        <AnalysisEngineExplorerPanels
          movePanelRef={movePanelRef}
          movePanelAriaLabel="Position analysis and played moves"
          movePanelClassName="practicePlayedMovesPanel"
          engine={
            <AtomicDbAnalysisBlock
              beforeSettings={
                <>
                  <OpeningSearch onSelect={selectOpening} disabled={Boolean(puzzleDraft)} />
                  {auth.isAuthenticated ? (
                    <PuzzleComposerButton
                      disabled={Boolean(puzzleDraft || navigation) || !boardState || gameFinished}
                      onClick={startPuzzle}
                    />
                  ) : null}
                </>
              }
              {...analysisPanelProps}
              notationInline={notationLayout === "inline"}
              onToggleNotation={() =>
                setNotationLayout((current) => (current === "inline" ? "non-inline" : "inline"))
              }
              settings={atomicDbEngineSettings}
              setSettings={setAtomicDbEngineSettings}
              onDisable={() => setHoveredMoveUci(null)}
              onFlipBoard={() => {
                if (!puzzleDraft) flipPracticeSide();
                else
                  setPuzzleDraft({
                    ...puzzleDraft,
                    orientation: oppositeSide(puzzleDraft.orientation),
                  });
              }}
              onPlayLine={(ucis) => {
                if (!puzzleDraft) playAtomicDbLine(ucis);
                else {
                  beginVariationPlayback();
                  setDraftNavigation({ type: "line", ucis });
                }
              }}
              onHoverMove={setHoveredMoveUci}
              disabled={atomicDbLinePlaying || threatMode || puzzleSaving}
            />
          }
          moveContent={
            puzzleDraft ? (
              <PuzzleComposer
                saving={puzzleSaving}
                onSavingChange={setPuzzleSaving}
                positionHistory={puzzleDraft.positionHistory}
                fen={puzzleDraft.fen}
                currentFen={draftBoard.currentFen}
                solution={draftNavigation || draftDocument.pgn.error ? "" : draftMoveText}
                onCancel={() => closePuzzle()}
                onAdded={closePuzzle}
              >
                <MoveNotation
                  lines={draftBoard.lines}
                  initialFen={puzzleDraft.fen}
                  moves={draftBoard.moveList}
                  currentPly={draftBoard.currentPly}
                  pinnedLineIndex={draftBoard.activeLineIndex}
                  inline
                  onNavigate={(ply) => setDraftNavigation({ type: "history", ply })}
                  onSelectVariation={navigateToDraftMove}
                  {...draftMoveEditing}
                />
                <AnalysisContinuationChoices
                  lines={draftBoard.lines}
                  moves={draftBoard.moveList}
                  currentPly={draftBoard.currentPly}
                  initialPly={startingPlyFromFen(puzzleDraft.fen)}
                  pinnedLineIndex={draftBoard.activeLineIndex}
                  onSelect={navigateToDraftMove}
                  onCycleOptions={(command) => setDraftNavigation({ type: "command", command })}
                />
              </PuzzleComposer>
            ) : (
              <MoveNotation
                lines={analysisLines}
                initialFen={practiceRootFen}
                moves={moveList}
                currentPly={currentPly}
                pinnedLineIndex={activeLineIndex}
                inline={notationLayout === "inline"}
                onNavigate={navigateToPly}
                onSelectVariation={navigateToAnalysisMove}
                {...moveEditing}
              />
            )
          }
          explorer={practiceOpeningExplorer}
          continuationChoices={
            puzzleDraft ? null : (
              <AnalysisContinuationChoices
                lines={analysisLines}
                moves={moveList}
                currentPly={currentPly}
                initialPly={startingPlyFromFen(practiceRootFen)}
                pinnedLineIndex={activeLineIndex}
                onSelect={navigateToAnalysisMove}
                onCycleOptions={requestNavigation}
              />
            )
          }
        />

        <AnalysisToolbar
          active={explorerOpen}
          ariaLabel="Practice navigation"
          canStepBack={puzzleDraft ? draftBoard.canStepBack : canStepBack}
          canStepForward={puzzleDraft ? draftBoard.canStepForward : canStepForward}
          className="practiceToolbar"
          onNavigate={requestNavigation}
          toggleDisabled={puzzleSaving}
          onToggle={toggleExplorer}
          toggleAriaLabel={explorerOpen ? "Hide database moves" : "Show database moves"}
          toggleTitle={`${explorerOpen ? "Hide database moves" : "Show database moves"}${explorerShortcutHint ? ` (${explorerShortcutHint})` : ""}`}
        />
      </AnalysisWorkspacePanel>

      {listEditor !== undefined ? (
        <PracticeOpponentListEditor
          list={listEditor}
          recentUsernames={recentUsernames}
          onRemember={rememberUsername}
          onRemoveRecentUsername={removeRecentUsername}
          onSave={saveOpponentList}
          onDelete={deleteOpponentList}
          onClose={closeListEditor}
        />
      ) : null}
      {usernamePickerOpen ? (
        <UsernamePickerModal
          id="practice-username-picker-title"
          title={allowMultiplePlayers ? "Choose players" : "Choose player"}
          recentUsernames={recentUsernames}
          selectedUsernames={opponentUsernames}
          maxSelectedUsernames={maxPracticePlayers}
          submitLabel={allowMultiplePlayers ? "Add" : "Choose"}
          showSelectedUsernames={allowMultiplePlayers}
          onClose={closeUsernamePicker}
          onSelectUsername={commitUsername}
          onRemoveRecentUsername={removeRecentUsername}
          onRemoveSelectedUsername={removeOpponentUsername}
        />
      ) : null}

      <BoardWorkspace
        className="practiceBoardColumn"
        boardPanelRef={boardPanelRef}
        boardAriaLabel="Atomic practice board"
        chessboardProps={{
          puzzleId: "practice",
          fen: practiceRootFen,
          orientation: side,
          coordinates: true,
          solution: "",
          showSolution: false,
          analysisMode: true,
          premoveColor: side,
          premovesEnabled:
            sessionStarted && !gamePaused && !gameFinished && !(clockEnabled && clockExpired),
          captureNavigationShortcuts: true,
          solutionNavigation: puzzleDraft ? null : navigation,
          previewMove: hoveredMoveUci,
          engineMoves,
          threatMove,
          onNavigateHandled: handleNavigationHandled,
          onStateChange: handleBoardStateChange,
        }}
        draftChessboardProps={
          puzzleDraft
            ? {
                puzzleId: "practice-puzzle-draft",
                linkTranspositions: true,
                disabled: puzzleSaving,
                fen: puzzleDraft.fen,
                orientation: puzzleDraft.orientation,
                coordinates: true,
                solution: "",
                showSolution: false,
                analysisMode: true,
                captureNavigationShortcuts: true,
                solutionNavigation: draftNavigation,
                previewMove: hoveredMoveUci,
                engineMoves,
                threatMove,
                onNavigateHandled: () => {
                  finishVariationPlayback();
                  setDraftNavigation(null);
                },
                onStateChange: setDraftBoardState,
              }
            : undefined
        }
        boardOverlay={
          <AtomicDbEvalBar
            fen={displayedFen}
            analysis={displayedAnalysis}
            threatMode={threatMode}
            enabled={atomicDbEngineSettings.enabled}
            orientation={puzzleDraft?.orientation ?? side}
          />
        }
        positionStatus={{
          fen: analysisFen,
          lowerRowRef: lowerClockRef,
          clockFor: (color) => ({
            value: clockEnabled ? formatClockTime(remainingClockMs[color]) : undefined,
            ariaLabel: `${color === side ? "Your" : "Opponent"} clock: ${formatClockTime(remainingClockMs[color])}`,
            active: runningSide === color && !clockExpired,
            expired: expiredSide === color,
          }),
        }}
        boardAfter={
          <>
            <ShareExportPanel
              className="practiceShareExport"
              title="Share & export"
              document={
                puzzleDraft
                  ? {
                      ...draftDocument,
                      fen: { value: draftBoard.currentFen, readOnly: true, error: "" },
                      pgn: { ...draftDocument.pgn, readOnly: puzzleSaving },
                    }
                  : practiceMoveText
                    ? { ...boardDocument, fen: { value: currentFen, readOnly: true, error: "" } }
                    : boardDocument
              }
              fileName={puzzleDraft ? "atomic-puzzle.pgn" : "atomic-practice.pgn"}
              actions={
                <>
                  <a href={currentLichessAnalysisUrl} target="_blank" rel="noreferrer">
                    View on Lichess
                  </a>
                  <a
                    href={
                      atomicDbAnalysis.result?.position?.key
                        ? atomicDbPositionUrl(atomicDbAnalysis.result.position.key)
                        : ATOMIC_DB_HOME_URL
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    View on AtomicDB
                  </a>
                </>
              }
            />
          </>
        }
        lichessHref={currentLichessAnalysisUrl}
        atomicDbHref={
          atomicDbAnalysis.result?.position?.key
            ? atomicDbPositionUrl(atomicDbAnalysis.result.position.key)
            : ATOMIC_DB_HOME_URL
        }
        document={boardDocument}
        showActions={false}
        showDocument={false}
      />

      {visiblePopupError ? (
        <div className="practiceErrorToast" role="alert" aria-atomic="true">
          <FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" />
          <span>{visiblePopupError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setDismissedError(visiblePopupError)}
          >
            <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </AnalysisWorkspaceLayout>
  );
};
