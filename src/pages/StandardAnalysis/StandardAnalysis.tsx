import "./StandardAnalysis.css";
import "../Practice/Practice.css";

import { faBookOpen, faRotateLeft } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { INITIAL_FEN } from "chessops/fen";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { STANDARD_ANALYSIS_PATH } from "../../../shared/seo";
import { standardPlayers, standardSpeeds } from "../../../shared/standardExplorer";
import { AnalysisContinuationChoices } from "../../components/AnalysisMoveTree/AnalysisMoveTree";
import { AnalysisEvaluationBar } from "../../components/AtomicDbEngine/AnalysisEvaluation";
import { BoardWorkspace } from "../../components/BoardWorkspace/BoardWorkspace";
import { buildPgnHistory } from "../../components/Chessboard/pgnHistory";
import { MoveNotation } from "../../components/MoveNotation/MoveNotation";
import { PracticeMoveButtons } from "../../components/PracticeMoveButtons/PracticeMoveButtons";
import { Seo } from "../../components/Seo/Seo";
import { ShareExportPanel } from "../../components/ShareExportPanel/ShareExportPanel";
import { AnalysisEngineExplorerPanels } from "../../features/analysisWorkspace/AnalysisEngineExplorerPanels";
import { AnalysisToolbar } from "../../features/analysisWorkspace/AnalysisToolbar";
import {
  AnalysisWorkspaceLayout,
  AnalysisWorkspacePanel,
} from "../../features/analysisWorkspace/AnalysisWorkspaceLayout";
import {
  OpeningExplorerCompactHeader,
  OpeningExplorerPanel,
  OpeningExplorerResizeHandle,
} from "../../features/analysisWorkspace/OpeningExplorerPanel";
import {
  useBoardAlignedPanelHeight,
  useOpeningExplorerSplit,
  useWorkspaceViewport,
} from "../../features/analysisWorkspace/useAnalysisWorkspaceLayout";
import { analysisBoardStyle } from "../../features/analysisWorkspace/workspaceSizing";
import { useBoardActionShortcuts } from "../../hooks/useBoardActionShortcuts";
import { useBoardDocument } from "../../hooks/useBoardDocument";
import { useBoardMoveEditing } from "../../hooks/useBoardMoveEditing";
import { useBoardWheelNavigation } from "../../hooks/useBoardWheelNavigation";
import { useMoveNotationLayout } from "../../hooks/useMoveNotationLayout";
import { useOpeningExplorer } from "../../hooks/useOpeningExplorer";
import { readPersistedState, usePersistedState } from "../../hooks/usePersistedState";
import { useWorkspaceShortcuts } from "../../hooks/useWorkspaceShortcuts";
import { buildBoardLoadNavigation } from "../../lib/analysis/boardLoading";
import { boardVariationNavigation, getBoardMoveState } from "../../lib/analysis/boardState";
import {
  createBoardPosition,
  serializeSanLinesToPgn,
  startingPlyFromFen,
  toComparableUci,
} from "../../lib/chess/pgn";
import { excludePracticeMoves, practiceUnplayedMoves } from "../../lib/practice/continuations";
import { chooseStandardPracticeMove } from "../../lib/practice/engineSelection";
import {
  handoffApplies,
  PRACTICE_SEARCH_LIMITS,
  type PracticeHandoff,
} from "../../lib/practice/engineSettings";
import { PRACTICE_AUTOMOVE_MIN_THINK_MS } from "../../lib/practice/moveSource";
import { fetchMastersExplorer } from "../../lib/standardAnalysis/masters";
import {
  useStandardEngineSettings,
  useStandardStockfish,
} from "../../lib/standardAnalysis/useStandardStockfish";
import {
  boardPly,
  type ChessboardState,
  type PlaybackCommand,
  type SolutionNavigation,
} from "../../types/chessboard";
import { appAssetPath } from "../../utils/appAssetPath";
import { chooseDatabaseMove } from "../../utils/boardMoveSelection";
import { setBrowserStorageJson } from "../../utils/browserStorage";
import { threatFenFromFen } from "../../utils/chessNotation";
import { formatGameCount } from "../../utils/formatters";
import { fetchExplorerApiResponse } from "../../utils/openingExplorer";
import { PracticeSessionSettings } from "../Practice/PracticeSessionSettings";
import { usePracticeClocks } from "../Practice/usePracticeClocks";
import { usePracticeSettings } from "../Practice/usePracticeSettings";
import { StandardEnginePanel, standardEvaluation } from "./StandardEnginePanel";

const STANDARD_PRACTICE_PATH = "/practice/standard";
const PRACTICE_BOARD_KEY = "atomic-puzzles.standard-practice.board";
const databases = ["Masters", "Lichess"] as const;
const playerSchema = z.preprocess(
  (value) => (value === true ? "MassterofMayhem" : value === false ? "" : value),
  z.enum(["", ...standardPlayers]),
);
const speedSchema = z.enum(standardSpeeds);
const databaseSchema = z.preprocess(
  (saved) => (saved === "Lichess 1800+" ? "Lichess" : saved),
  z.enum(databases),
);
const boardSchema = z.object({
  fen: z.string(),
  pgn: z.string(),
  line: z.number().int().nonnegative(),
  ply: z.number().int().nonnegative(),
});
const clockTime = (ms: number) => {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

const StandardBoardPage = ({ practice = false }: { practice?: boolean }) => {
  const { settings: practiceSettings, updateSettings } = usePracticeSettings();
  const {
    engine: opponentEngine,
    clockEnabled,
    clockMinutes,
    clockIncrementSeconds,
    opponentMode,
  } = practiceSettings;
  const [restored] = useState(() =>
    practice ? readPersistedState(PRACTICE_BOARD_KEY, boardSchema) : undefined,
  );
  const [rootFen, setRootFen] = useState(restored?.fen ?? INITIAL_FEN);
  const [board, setBoard] = useState<ChessboardState | null>(null);
  const [orientation, setOrientation] = useState<"white" | "black">(
    practice ? practiceSettings.side : "white",
  );
  const [navigation, setNavigation] = useState<SolutionNavigation | null>(() =>
    restored ? buildBoardLoadNavigation(restored) : null,
  );
  const [paused, setPaused] = useState(true);
  const [sessionStarted, setSessionStarted] = useState(false);
  const [alternate, setAlternate] = useState(false);
  const [handoff, setHandoff] = useState<PracticeHandoff | null>(null);
  const [practiceError, setPracticeError] = useState("");
  const [practiceSettingsOpen, setPracticeSettingsOpen] = useState(false);
  const lastAutoFen = useRef("");

  const [hoveredMove, setHoveredMove] = useState<string | null>(null);
  const [settings, setSettings] = useStandardEngineSettings(practice);
  const [notationLayout, setNotationLayout] = useMoveNotationLayout();
  const [database, setDatabase] = usePersistedState(
    "atomic-puzzles.standard.opening-database",
    databaseSchema,
    "Masters",
  );
  const [selectedPlayer, setSelectedPlayer] = usePersistedState(
    "atomic-puzzles.standard.lichess-player",
    playerSchema,
    "",
  );
  const [selectedSpeed, setSelectedSpeed] = usePersistedState(
    "atomic-puzzles.standard.lichess-speed",
    speedSchema,
    "all",
  );
  const [analysisColor, setAnalysisColor] = usePersistedState(
    "atomic-puzzles.standard.lichess-color",
    z.enum(["white", "black"]),
    "white",
  );
  const [explorerOpen, setExplorerOpen] = usePersistedState(
    practice
      ? "atomic-puzzles.standard-practice.masters-open"
      : "atomic-puzzles.standard-analysis.masters-open",
    z.boolean(),
    practice,
  );
  const boardPanelRef = useRef<HTMLDivElement>(null);
  const lowerRowRef = useRef<HTMLDivElement>(null);
  const rightPanelRef = useRef<HTMLElement>(null);
  const movePanelRef = useRef<HTMLDivElement>(null);
  const { width } = useWorkspaceViewport();
  const boardState = useMemo(() => getBoardMoveState(board, rootFen), [board, rootFen]);
  const {
    currentFen,
    currentMoves,
    currentPly,
    lines,
    moveList,
    activeLineIndex,
    lineTargets,
    canStepBack,
    canStepForward,
  } = boardState;
  const position = useMemo(() => createBoardPosition(currentFen, "chess"), [currentFen]);
  const outcome = position.outcome();
  const playing = practice && !paused;
  const opponentSide = orientation === "white" ? "black" : "white";
  const player = database === "Lichess" ? selectedPlayer : "";
  const speed = database === "Lichess" ? selectedSpeed : "all";
  const playerColor = practice ? opponentSide : analysisColor;
  const turn = position.turn;
  const handoffActive = handoffApplies(handoff, currentMoves);
  const moveText = currentMoves.join(" ");
  const requestExplorer = useCallback(
    (signal: AbortSignal) => {
      if (database === "Masters") return fetchMastersExplorer(rootFen, moveText, signal);
      if (startingPlyFromFen(rootFen) + currentPly >= 36) return null;
      const fen = currentFen.split(" ").slice(0, 4).join(" ");
      const params = new URLSearchParams({ fen });
      if (speed !== "all") params.set("speed", speed);
      if (player) {
        params.set("player", player);
        params.set("color", playerColor);
      }
      const url = `${appAssetPath("/api/standard-explorer")}?${params}`;
      return fetchExplorerApiResponse(url, practice ? "practice" : "visible", signal).then(
        (response) => ({ response }),
      );
    },
    [database, rootFen, moveText, currentPly, currentFen, practice, player, playerColor, speed],
  );
  const explorer = useOpeningExplorer({
    enabled: explorerOpen || (practice && !handoffActive),
    rules: "chess",
    fen: currentFen,
    playerColor: practice ? opponentSide : orientation,
    showPerformance: false,
    request: requestExplorer,
    cacheKey: JSON.stringify([database, rootFen, moveText, player, playerColor, speed]),
    debounceMs: practice ? 0 : 150,
    timeoutMs: practice ? 2_000 : 15_000,
  });
  const alternateChoices = useMemo(
    () =>
      alternate && turn === opponentSide
        ? practiceUnplayedMoves(rootFen, lines, currentFen, "chess")
        : undefined,
    [alternate, turn, opponentSide, rootFen, lines, currentFen],
  );
  const availableMoves = useMemo(
    () => excludePracticeMoves(currentFen, explorer.moves, alternateChoices?.played, "chess"),
    [currentFen, explorer.moves, alternateChoices],
  );
  const totalGames =
    explorer.response?.summary?.games ?? explorer.moves.reduce((sum, move) => sum + move.games, 0);
  const engineFallback =
    handoffActive ||
    explorer.status === "error" ||
    (explorer.status === "ready" &&
      (totalGames < opponentEngine.minGames || !availableMoves.length));
  const runningSide =
    clockEnabled && playing && !outcome && !navigation && currentPly === moveList.length
      ? turn
      : null;
  const {
    remaining,
    expired,
    reset: resetClocks,
    addIncrement,
  } = usePracticeClocks(clockMinutes, clockIncrementSeconds, runningSide);
  const clockExpired = clockEnabled && expired !== null;
  const canRun = !outcome && !clockExpired;
  const opponentThinking =
    playing &&
    canRun &&
    !navigation &&
    turn === opponentSide &&
    alternateChoices?.remaining.length !== 0 &&
    lastAutoFen.current !== currentFen;
  const engineTurn = opponentThinking && engineFallback;

  const [threatPosition, setThreatPosition] = useState<string | null>(null);
  const threatFen = useMemo(() => {
    const fen = threatFenFromFen(currentFen, "chess");
    return fen && !createBoardPosition(fen, "chess").isEnd() ? fen : null;
  }, [currentFen]);
  const analysisEnabled = settings.enabled && !playing;
  const threatAvailable = analysisEnabled && !outcome && threatFen !== null;
  const threatMode = threatAvailable && threatPosition === currentFen;
  useEffect(() => setThreatPosition(null), [currentFen, threatAvailable]);
  const setThreatMode = (enabled: boolean) => setThreatPosition(enabled ? currentFen : null);
  const analysisFen = threatMode ? threatFen : currentFen;
  const searchSettings = playing
    ? {
        ...settings,
        enabled: handoffActive || engineTurn,
        lineCount: opponentEngine.strength >= 8 ? 5 : 64,
        seconds: opponentEngine.maxThinkTimeMs / 1000,
      }
    : settings;
  const { state: engineState, retry } = useStandardStockfish(
    threatMode ? analysisFen : rootFen,
    threatMode ? [] : currentMoves,
    analysisFen,
    searchSettings,
    Boolean(navigation) || (playing && !engineTurn),
    playing
      ? {
          maxDepth: PRACTICE_SEARCH_LIMITS[opponentEngine.speed - 1]!.depth,
          minimumThinkTimeMs: opponentEngine.maxThinkTimeMs,
          ...(alternateChoices ? { searchMoves: alternateChoices.remaining } : {}),
        }
      : {},
  );
  const analysis = playing ? null : engineState;
  const evaluated = standardEvaluation(analysis?.candidates[0], analysisFen);
  const evaluation = outcome
    ? {
        label: outcome.winner === "white" ? "1–0" : outcome.winner === "black" ? "0–1" : "½–½",
        percent: outcome.winner === "white" ? 100 : outcome.winner === "black" ? 0 : 50,
      }
    : evaluated;
  const engineMoves =
    threatMode || !analysisEnabled
      ? []
      : (analysis?.candidates.map(({ move }) => toComparableUci(position, move)) ?? []);
  const threatMove =
    threatMode && analysis?.candidates[0]
      ? toComparableUci(createBoardPosition(analysisFen, "chess"), analysis.candidates[0].move)
      : null;
  const toggleExplorer = () => {
    setExplorerOpen((value) => !value);
    setPracticeSettingsOpen(false);
  };
  const clearOpponent = useCallback(() => {
    lastAutoFen.current = "";
    setAlternate(false);
    setPracticeError("");
  }, []);
  const changeSource = () => {
    setHoveredMove(null);
    setPracticeSettingsOpen(false);
    clearOpponent();
    setHandoff(null);
  };
  const sourceName = [player, player && playerColor, speed !== "all" && speed]
    .filter(Boolean)
    .join(" · ");
  const sourceTabs = (
    <>
      {databases.map((source) => (
        <button
          key={source}
          type="button"
          role="tab"
          aria-selected={database === source}
          className={database === source ? "active" : ""}
          title={`${source} database`}
          onClick={() => {
            if (source === database) return;
            setDatabase(source);
            changeSource();
          }}
        >
          {source === "Masters" ? <FontAwesomeIcon icon={faBookOpen} /> : null}
          {source}
        </button>
      ))}
      {sourceName ? (
        <span className="standardOpeningName" title={sourceName}>
          {sourceName}
        </span>
      ) : explorer.response?.opening ? (
        <span className="standardOpeningName" title={explorer.response.opening.name}>
          {explorer.response.opening.eco} · {explorer.response.opening.name}
        </span>
      ) : null}
    </>
  );
  const resetSession = useCallback(
    (minutes = clockMinutes) => {
      clearOpponent();
      setPaused(true);
      setSessionStarted(false);
      setHandoff(null);
      resetClocks(minutes);
    },
    [clearOpponent, clockMinutes, resetClocks],
  );
  const flipBoard = () => {
    const next = orientation === "white" ? "black" : "white";
    setOrientation(next);
    if (practice) {
      updateSettings({ side: next });
      resetSession();
    }
  };
  const togglePractice = useCallback(() => {
    if (!practice || !canRun) return;
    clearOpponent();
    setPaused((value) => !value);
    if (paused) {
      setSessionStarted(true);
      setSettings((value) => ({ ...value, enabled: false }));
      retry();
    }
  }, [practice, canRun, clearOpponent, paused, setSettings, retry]);
  const goTo = useCallback((next: SolutionNavigation) => {
    setHoveredMove(null);
    setNavigation(next);
  }, []);
  const navigate = useCallback(
    (command: PlaybackCommand) => {
      clearOpponent();
      if (practice && (command === "previous" || command === "start")) setPaused(true);
      goTo({ type: "command", command });
    },
    [clearOpponent, goTo, practice],
  );
  const playMove = (uci: string) => {
    clearOpponent();
    goTo({ type: "play", uci });
  };
  const requestAlternate = useCallback(() => {
    if (navigation || (turn !== opponentSide && !canStepBack)) return;
    clearOpponent();
    setAlternate(true);
    setPaused(false);
    setSessionStarted(true);
    setSettings((value) => ({ ...value, enabled: false }));
    if (turn !== opponentSide) goTo({ type: "command", command: "previous" });
  }, [navigation, turn, opponentSide, canStepBack, clearOpponent, goTo, setSettings]);
  useEffect(() => {
    if (!practice || !playing || navigation) return;
    if (!canRun) setPaused(true);
    else if (alternateChoices?.remaining.length === 0) {
      setPracticeError("All legal opponent moves are already in the PGN.");
      setPaused(true);
    }
  }, [practice, playing, navigation, canRun, alternateChoices]);
  useEffect(() => {
    if (!opponentThinking) return;
    if (engineFallback) {
      if (!handoffActive) setHandoff({ prefix: [...currentMoves] });
      if (engineState?.status === "error") {
        setPracticeError(engineState.error);
        setPaused(true);
      }
      if (engineState?.status !== "ready") return;
      const uci = chooseStandardPracticeMove(
        currentFen,
        engineState.candidates,
        opponentEngine,
        alternateChoices?.played,
      );
      if (!uci) {
        setPracticeError("Stockfish did not return a legal opponent move.");
        setPaused(true);
        return;
      }
      lastAutoFen.current = currentFen;
      setAlternate(false);
      goTo({ type: "play", uci });
      return;
    }
    if (explorer.status !== "ready") return;
    const move = chooseDatabaseMove(availableMoves, opponentMode);
    if (!move) return;
    const timer = window.setTimeout(() => {
      lastAutoFen.current = currentFen;
      setAlternate(false);
      goTo({ type: "play", uci: move.uci });
    }, PRACTICE_AUTOMOVE_MIN_THINK_MS);
    return () => window.clearTimeout(timer);
  }, [
    opponentThinking,
    engineFallback,
    handoffActive,
    currentMoves,
    engineState,
    currentFen,
    opponentEngine,
    alternateChoices,
    explorer.status,
    availableMoves,
    opponentMode,
    goTo,
  ]);
  const restart = () => {
    resetSession();
    goTo({ type: "reset", fen: rootFen });
  };
  const handleBoardChange = (next: ChessboardState) => {
    if (
      playing &&
      clockEnabled &&
      board?.turn &&
      board.turn !== next.turn &&
      boardPly(next) > boardPly(board) &&
      (!navigation || navigation.type === "play")
    )
      addIncrement(board.turn);
    setBoard(next);
  };
  const selectVariation = (lineIndex: number, moveIndex: number) => {
    const target = boardVariationNavigation(lineTargets, lineIndex, moveIndex);
    if (target) {
      if (practice) {
        clearOpponent();
        setPaused(true);
      }
      goTo(target);
    }
  };
  const pgnFor = (fen: string, text = "") =>
    fen === INITIAL_FEN ? text : `[SetUp "1"]\n[FEN "${fen}"]\n\n${text}`.trim();
  const pgn = pgnFor(rootFen, serializeSanLinesToPgn(rootFen, lines));
  const document = useBoardDocument({
    rules: "chess",
    fen: currentFen,
    pgn,
    boardState: board,
    pgnAfterFenCommit: pgnFor,
    onCommitFen: (fen) => {
      if (practice) resetSession();
      setRootFen(fen);
      goTo({ type: "reset", fen });
    },
    onCommitPgn: (text, initialFen) => {
      const fen = initialFen ?? rootFen;
      const result = buildPgnHistory(fen, text, "chess");
      if (!result.ok) throw new Error(result.error);
      if (practice) resetSession();
      setRootFen(fen);
      goTo(buildBoardLoadNavigation({ fen, pgn: text }));
    },
  });
  const editing = useBoardMoveEditing({
    fen: rootFen,
    lines,
    lineTargets,
    onNavigate: (next) => {
      if (practice) {
        setPaused(true);
        clearOpponent();
      }
      goTo(next);
    },
    rules: "chess",
  });
  useBoardWheelNavigation({ boardPanelRef, canStepBack, canStepForward, onNavigate: navigate });
  useEffect(() => {
    if (practice && board && !navigation && board.status !== "Invalid PGN") {
      setBrowserStorageJson("local", PRACTICE_BOARD_KEY, {
        fen: rootFen,
        pgn,
        line: activeLineIndex,
        ply: currentPly,
      });
    }
  }, [practice, board, navigation, rootFen, pgn, activeLineIndex, currentPly]);
  useEffect(() => {
    if (handoff && !navigation && !handoffActive) setHandoff(null);
  }, [handoff, navigation, handoffActive]);
  const previousEngine = useRef(opponentEngine);
  useEffect(() => {
    if (practice && previousEngine.current !== opponentEngine) {
      previousEngine.current = opponentEngine;
      resetSession();
    }
  }, [practice, opponentEngine, resetSession]);
  useWorkspaceShortcuts({
    blocked: practiceSettingsOpen,
    engineEnabled: analysisEnabled,
    moves: explorer.moves,
    status: explorer.status,
    explorerOpen,
    onPlay: playMove,
    onExplorer: toggleExplorer,
    onPause: practice ? togglePractice : undefined,
    onAlternate: practice ? requestAlternate : undefined,
  });
  useBoardActionShortcuts({
    flipBoard,
    toggleThreat: () => {
      if (!threatAvailable) return false;
      setThreatMode(!threatMode);
      return undefined;
    },
    playBestMove: () => {
      const bestMove = analysis?.candidates[0]?.move;
      if (!analysisEnabled || threatMode || !bestMove) return false;
      playMove(bestMove);
      return undefined;
    },
  });

  const panelHeight = useBoardAlignedPanelHeight(rightPanelRef, boardPanelRef, lowerRowRef);
  const split = useOpeningExplorerSplit({
    scope: practice ? "standard-practice" : "standard",
    enabled: explorerOpen,
    panelRef: rightPanelRef,
    movePanelRef,
    defaultPercent: 60,
  });
  const panelStyle = {
    ...(panelHeight !== null
      ? {
          "--analysis-side-panel-height": `${panelHeight}px`,
          "--analysis-side-panel-max-height": `${panelHeight}px`,
        }
      : {}),
    ...(explorerOpen && split.movePanelHeight !== null
      ? {
          [practice ? "--practice-move-panel-height" : "--analysis-move-panel-height"]:
            `${split.movePanelHeight}px`,
        }
      : {}),
  } as CSSProperties;
  return (
    <AnalysisWorkspaceLayout
      className={practice ? "standardAnalysisPage practicePage" : "standardAnalysisPage"}
      style={analysisBoardStyle(width)}
      data-board-resize={practice ? "practice" : "analysis"}
    >
      <Seo
        title={practice ? "Standard Chess Practice" : "Standard chess analysis"}
        description={
          practice
            ? "Practice standard chess against Masters and Lichess openings and Stockfish."
            : "Analyze standard chess positions with Stockfish 19, Masters and Lichess openings."
        }
        path={practice ? STANDARD_PRACTICE_PATH : STANDARD_ANALYSIS_PATH}
      />
      <div
        className={practice ? undefined : "analysisRightRail"}
        style={practice ? { display: "contents" } : undefined}
      >
        <AnalysisWorkspacePanel
          ref={rightPanelRef}
          className={`${practice ? "practicePanel" : "analysisRightPanel"} ${explorerOpen ? "explorerOpen" : "explorerCollapsed"} ${explorerOpen && split.movePanelHeight !== null ? "customExplorerSplit" : ""} ${split.resizing ? "explorerResizing" : ""}`}
          style={panelStyle}
          aria-label={practice ? "Practice controls" : "Analysis controls"}
        >
          {practice ? (
            <div className="practiceSessionControls" role="group" aria-label="Practice session">
              <div className="practiceHeaderTitle">
                <h1>Standard Chess Practice</h1>
              </div>
              <div className="practiceStatus" aria-live="polite">
                <strong>
                  {opponentThinking
                    ? engineFallback
                      ? "Stockfish…"
                      : "Database…"
                    : `${formatGameCount(totalGames)} games`}
                </strong>
              </div>
              <PracticeMoveButtons
                paused={paused}
                onToggle={togglePractice}
                onDifferent={requestAlternate}
                toggleLabel={
                  paused ? (sessionStarted ? "Resume game" : "Start game") : "Pause game"
                }
                toggleDisabled={!canRun}
                differentDisabled={Boolean(navigation) || (turn !== opponentSide && !canStepBack)}
                afterToggle={
                  <button
                    type="button"
                    onClick={restart}
                    aria-label="Start over"
                    title="Start over from the initial position"
                  >
                    <FontAwesomeIcon icon={faRotateLeft} />
                  </button>
                }
              />
            </div>
          ) : null}
          <AnalysisEngineExplorerPanels
            movePanelRef={movePanelRef}
            movePanelAriaLabel="Position analysis and played moves"
            {...(practice ? { movePanelClassName: "practicePlayedMovesPanel" } : {})}
            engine={
              <StandardEnginePanel
                fen={analysisFen}
                threatMode={threatMode}
                threatAvailable={threatAvailable}
                onThreatModeChange={setThreatMode}
                evaluation={evaluation.label}
                finished={Boolean(outcome)}
                settings={settings}
                setSettings={(next) => {
                  if (practice && playing) setPaused(true);
                  setSettings(next);
                }}
                analysis={analysis}
                retry={retry}
                onFlip={flipBoard}
                notationInline={notationLayout === "inline"}
                onToggleNotation={() =>
                  setNotationLayout((value) => (value === "inline" ? "non-inline" : "inline"))
                }
                onPlayLine={(ucis) => {
                  if (practice) setPaused(true);
                  goTo({ type: "line", ucis });
                }}
                onHoverMove={setHoveredMove}
              />
            }
            moveContent={
              <MoveNotation
                rules="chess"
                initialFen={rootFen}
                lines={lines}
                moves={moveList}
                currentPly={currentPly}
                pinnedLineIndex={activeLineIndex}
                inline={notationLayout === "inline"}
                onNavigate={(ply) => {
                  if (practice && ply < currentPly) {
                    setPaused(true);
                    clearOpponent();
                  }
                  goTo({ type: "history", ply });
                }}
                onSelectVariation={selectVariation}
                {...editing}
              />
            }
            continuationChoices={
              <AnalysisContinuationChoices
                rules="chess"
                lines={lines}
                moves={moveList}
                currentPly={currentPly}
                pinnedLineIndex={activeLineIndex}
                initialPly={startingPlyFromFen(rootFen)}
                onSelect={selectVariation}
                onCycleOptions={navigate}
              />
            }
            explorer={
              explorerOpen ? (
                <OpeningExplorerPanel
                  className={
                    practice
                      ? `practiceMovesPanel ${practiceSettingsOpen ? "settingsOpen" : ""}`
                      : "analysisExplorerPanel"
                  }
                  tableClassName="analysisOpeningTable"
                  ariaLabel={`${database} opening database`}
                  displayProps={
                    practiceSettingsOpen
                      ? undefined
                      : {
                          moves: explorer.moves,
                          recentGames: explorer.recentGames,
                          summary: explorer.response?.summary,
                          status: explorer.status,
                          error: explorer.error,
                          emptyMessage: `No ${player || database} games in this position.`,
                          showPerformance: false,
                          orientation,
                          currentPly,
                          onPlayMove: playMove,
                          onHoverMove: setHoveredMove,
                        }
                  }
                >
                  <OpeningExplorerResizeHandle {...split.separatorProps} />
                  {practice || database === "Lichess" ? (
                    <section
                      className="practiceSettings"
                      aria-label={practice ? "Opponent settings" : "Explorer settings"}
                    >
                      <OpeningExplorerCompactHeader
                        controlsId="standard-practice-settings"
                        settingsOpen={practiceSettingsOpen}
                        settingsTitle={practice ? "Practice settings" : "Opening explorer settings"}
                        tabListLabel={practice ? "Opponent source" : "Opening explorer source"}
                        onSettingsToggle={() => setPracticeSettingsOpen((value) => !value)}
                      >
                        {sourceTabs}
                      </OpeningExplorerCompactHeader>
                      {practiceSettingsOpen ? (
                        <div
                          id="standard-practice-settings"
                          className="analysisFilterPanel practiceSettingsPanel"
                        >
                          {database === "Lichess" ? (
                            <div className="standardPlayerOptions">
                              <label>
                                Games
                                <select
                                  value={player}
                                  onChange={(event) => {
                                    setSelectedPlayer(playerSchema.parse(event.target.value));
                                    changeSource();
                                  }}
                                >
                                  <option value="">All players</option>
                                  {standardPlayers.map((name) => (
                                    <option key={name} value={name}>
                                      {name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                Time control
                                <select
                                  value={speed}
                                  onChange={(event) => {
                                    setSelectedSpeed(speedSchema.parse(event.target.value));
                                    changeSource();
                                  }}
                                >
                                  {standardSpeeds.map((value) => (
                                    <option key={value} value={value}>
                                      {value === "all"
                                        ? "All"
                                        : value[0]!.toUpperCase() + value.slice(1)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              {player && !practice ? (
                                <label>
                                  Player color
                                  <select
                                    value={analysisColor}
                                    onChange={(event) => {
                                      setAnalysisColor(
                                        event.target.value === "black" ? "black" : "white",
                                      );
                                      changeSource();
                                    }}
                                  >
                                    <option value="white">White</option>
                                    <option value="black">Black</option>
                                  </select>
                                </label>
                              ) : null}
                            </div>
                          ) : null}
                          {practice ? (
                            <PracticeSessionSettings
                              opponentMode={opponentMode}
                              clockEnabled={clockEnabled}
                              clockMinutes={clockMinutes}
                              clockIncrementSeconds={clockIncrementSeconds}
                              onModeChange={(opponentMode) => {
                                updateSettings({ opponentMode });
                                clearOpponent();
                                setPaused(true);
                              }}
                              onClockEnabledChange={(clockEnabled) => {
                                updateSettings({ clockEnabled });
                                if (clockEnabled) resetSession();
                              }}
                              onMinutesChange={(clockMinutes) => {
                                updateSettings({ clockMinutes });
                                resetSession(clockMinutes);
                              }}
                              onIncrementChange={(clockIncrementSeconds) =>
                                updateSettings({ clockIncrementSeconds })
                              }
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </section>
                  ) : (
                    <div className="analysisExplorerCompactHeader">
                      <div
                        className="analysisExplorerTabs"
                        role="tablist"
                        aria-label="Opening explorer source"
                      >
                        {sourceTabs}
                      </div>
                    </div>
                  )}
                </OpeningExplorerPanel>
              ) : null
            }
          />
          <AnalysisToolbar
            active={explorerOpen}
            ariaLabel={practice ? "Practice navigation" : "Analysis menu"}
            {...(practice ? { className: "practiceToolbar" } : {})}
            canStepBack={canStepBack}
            canStepForward={canStepForward}
            onNavigate={navigate}
            onToggle={toggleExplorer}
            toggleAriaLabel={`${explorerOpen ? "Hide" : "Show"} ${database} database`}
            toggleTitle={`${database} database`}
          />
        </AnalysisWorkspacePanel>
      </div>
      <BoardWorkspace
        boardPanelRef={boardPanelRef}
        boardAriaLabel={practice ? "Standard practice board" : "Standard chess board"}
        boardTabIndex={0}
        chessboardProps={{
          puzzleId: practice ? "standard-practice" : "standard-analysis",
          rules: "chess",
          fen: rootFen,
          orientation,
          coordinates: true,
          solution: "",
          showSolution: false,
          analysisMode: true,
          analysisLineNavigation: true,
          ...(practice
            ? { premoveColor: orientation, premovesEnabled: sessionStarted && playing && canRun }
            : {}),
          captureNavigationShortcuts: true,
          preventArrowScroll: true,
          solutionNavigation: navigation,
          onNavigateHandled: () => setNavigation(null),
          onStateChange: practice ? handleBoardChange : setBoard,
          engineMoves,
          threatMove,
          previewMove: hoveredMove ? toComparableUci(position, hoveredMove) : null,
        }}
        positionStatus={{
          fen: currentFen,
          lowerRowRef,
          ...(practice
            ? {
                clockFor: (color: "white" | "black") => ({
                  value: clockEnabled ? clockTime(remaining[color]) : undefined,
                  ariaLabel: `${color === orientation ? "Your" : "Opponent"} clock: ${clockTime(remaining[color])}`,
                  active: runningSide === color && !clockExpired,
                  expired: expired === color,
                }),
              }
            : {}),
        }}
        boardOverlay={
          <AnalysisEvaluationBar
            label={evaluation.label || "Position evaluation"}
            percent={evaluation.percent}
            enabled={analysisEnabled}
            flipped={orientation === "black"}
            loading={!evaluation.label && analysisEnabled}
          />
        }
        boardAfter={
          practice ? (
            <ShareExportPanel
              className="practiceShareExport"
              title="Share & export"
              document={document}
              fileName="standard-practice.pgn"
              actions={
                <a
                  href={`https://lichess.org/analysis/standard/${currentFen.replaceAll(" ", "_")}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View on Lichess
                </a>
              }
            />
          ) : null
        }
        showActions={!practice}
        showDocument={!practice}
        lichessHref={`https://lichess.org/analysis/standard/${currentFen.replaceAll(" ", "_")}`}
        atomicDbHref={null}
        document={document}
      />
      {practice && practiceError ? (
        <div className="practiceErrorToast" role="alert">
          <span>{practiceError}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setPracticeError("")}>
            ×
          </button>
        </div>
      ) : null}
    </AnalysisWorkspaceLayout>
  );
};

export const StandardAnalysisPage = () => <StandardBoardPage />;
export const StandardPracticePage = () => <StandardBoardPage practice />;
