import "./ConnectFour.css";

import { faRotateLeft } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  CONNECT_FOUR_FILES,
  CONNECT_FOUR_HEIGHT,
  type ConnectFourPosition,
  connectFourPosition,
  connectFourSquare,
} from "../../../shared/domain/connectFour";
import { pickConnectFourMove } from "../../../shared/domain/connectFourOpponent";
import { CONNECT_FOUR_ANALYSIS_PATH, CONNECT_FOUR_ANALYSIS_TITLE } from "../../../shared/seo";
import { AnalysisMoveTree } from "../../components/AnalysisMoveTree/AnalysisMoveTree";
import { AnalysisEngineToggle } from "../../components/AtomicDbEngine/AnalysisEngineHeader";
import {
  AnalysisEvaluationBar,
  AnalysisEvaluationLine,
} from "../../components/AtomicDbEngine/AnalysisEvaluation";
import {
  type AnalysisMoveArrow,
  AnalysisMoveArrows,
} from "../../components/AtomicDbEngine/AnalysisMoveArrows";
import { useBoardShortcuts } from "../../components/Chessboard/boardShortcuts";
import { PracticeMoveButtons } from "../../components/PracticeMoveButtons/PracticeMoveButtons";
import { Seo } from "../../components/Seo/Seo";
import { useKeyboardShortcutSettings } from "../../context/AppSettings";
import { useVariantBoardSettings } from "../../context/VariantBoardSettings";
import { AnalysisEngineExplorerPanels } from "../../features/analysisWorkspace/AnalysisEngineExplorerPanels";
import { AnalysisToolbar } from "../../features/analysisWorkspace/AnalysisToolbar";
import {
  AnalysisWorkspaceLayout,
  AnalysisWorkspacePanel,
} from "../../features/analysisWorkspace/AnalysisWorkspaceLayout";
import { OpeningExplorerPanel } from "../../features/analysisWorkspace/OpeningExplorerPanel";
import { type BoardActions, useBoardActionShortcuts } from "../../hooks/useBoardActionShortcuts";
import { useBoardWheelNavigation } from "../../hooks/useBoardWheelNavigation";
import {
  defaultLineAt,
  resolveBranchNavigation,
  sequenceBranches,
} from "../../lib/analysis/continuationOptions";
import { keyboardShortcutHint } from "../../lib/keyboardShortcuts";
import type { PlaybackCommand } from "../../types/chessboard";
import { formatConnectFourEvaluation } from "./connectFourEvaluation";
import { useConnectFourSolution } from "./useConnectFourSolution";

const ranks = Array.from(
  { length: CONNECT_FOUR_HEIGHT },
  (_, index) => CONNECT_FOUR_HEIGHT - index - 1,
);

type ComputerGame = {
  sequence: string;
  human: ConnectFourPosition["turn"];
  paused: boolean;
};

const initialHistory = { lines: [""], lineIndex: 0, ply: 0 };
const positionStatus = ({ turn, outcome }: ConnectFourPosition): string => {
  if (outcome === "Draw") return "Draw";
  return outcome ? `${outcome} wins` : `${turn} to move`;
};

export const ConnectFourPage = () => {
  const {
    connectFour: settings,
    connectFourEngine: engine,
    setConnectFourEngine,
  } = useVariantBoardSettings();
  const keyboardShortcuts = useKeyboardShortcutSettings();
  const explorerShortcutHint = keyboardShortcutHint(keyboardShortcuts, "toggleExplorer");
  const pauseShortcutHint = keyboardShortcutHint(keyboardShortcuts, "pausePractice");
  const [history, setHistory] = useState(initialHistory);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const toggleExplorer = () => setExplorerOpen((open) => !open);
  const [game, setGame] = useState<ComputerGame | null>(null);
  const { lines, lineIndex, ply } = history;
  const line = lines[lineIndex]!;
  const branches = useMemo(() => sequenceBranches(lines), [lines]);
  const sequence = game?.sequence ?? line.slice(0, ply);
  const position = useMemo(() => connectFourPosition(sequence)!, [sequence]);
  const moveLines = useMemo(
    () => lines.map((variation) => connectFourPosition(variation)!.moves),
    [lines],
  );
  const boardRef = useRef<HTMLDivElement>(null);
  const { columns, moves, turn, outcome, winningCells } = position;
  const lastMove = moves.at(-1);
  const canStepBack = !game && ply > 0;
  const canStepForward =
    !game && Boolean(resolveBranchNavigation(branches, branches[lineIndex]!, ply, "next"));
  const computerTurn = game !== null && !outcome && turn !== game.human;
  const paused = Boolean(game?.paused);
  const computerCanMove = computerTurn && !paused;
  const showAnalysis = !game && engine.enabled;

  const solution = useConnectFourSolution(sequence, !outcome && (showAnalysis || computerCanMove));
  const { level, style } = engine;

  useEffect(() => {
    if (!game || !computerCanMove || !solution.data) return;
    const scores = solution.data;
    const timer = window.setTimeout(() => {
      const file = pickConnectFourMove(scores, level, style);
      if (file === undefined) return;
      setGame((current) =>
        current === game ? { ...game, sequence: game.sequence + String(file + 1) } : current,
      );
    }, 350);
    return () => window.clearTimeout(timer);
  }, [computerCanMove, game, level, solution.data, style]);

  const startGame = () => {
    setGame({ human: engine.human, sequence: "", paused: false });
  };

  const toggleGame = (): void | false => {
    if (!game) {
      startGame();
      return;
    }
    if (outcome) return false;
    setGame((current) => (current ? { ...current, paused: !current.paused } : current));
  };
  const toggleLabel = game ? (paused ? "Resume game" : "Pause game") : "Start game";

  const analyzeGame = () => {
    if (game?.sequence) {
      const gameLine = game.sequence;
      setHistory((current) => {
        const existing = current.lines.indexOf(gameLine);
        return existing >= 0
          ? { ...current, lineIndex: existing, ply: gameLine.length }
          : {
              lines: [...current.lines, gameLine],
              lineIndex: current.lines.length,
              ply: gameLine.length,
            };
      });
    }
    setGame(null);
  };
  const solvedMoves =
    showAnalysis && !outcome
      ? (solution.data ?? [])
          .flatMap((score, file) => (score === null ? [] : [{ file, score }]))
          .sort((left, right) => right.score - left.score)
          .slice(0, engine.lineCount)
      : [];
  const arrows = engine.showMoveArrows
    ? solvedMoves.map(({ file }, index): AnalysisMoveArrow => {
        const landing = CONNECT_FOUR_HEIGHT - columns[file]!.length - 0.5;
        return {
          from: [file + 0.5, Math.max(0.06, landing - 0.9)],
          to: [file + 0.5, landing],
          best: index === 0,
        };
      })
    : [];
  const bestScore = solvedMoves[0]?.score;
  const evaluation =
    bestScore === undefined
      ? positionStatus(position)
      : formatConnectFourEvaluation(bestScore, ply);
  const redAdvantage =
    outcome === "Red" ||
    (bestScore !== undefined && bestScore !== 0 && bestScore > 0 === (turn === "Red"));
  const decisive = outcome === "Red" || outcome === "Yellow" || Boolean(bestScore);
  const redPercent = decisive ? (redAdvantage ? 100 : 0) : 50;

  const play = (file: number) => {
    if (outcome || paused || computerTurn || columns[file]?.length === CONNECT_FOUR_HEIGHT) return;
    const next = sequence + String(file + 1);
    if (game) {
      setGame((current) => (current === game ? { ...game, sequence: next } : current));
      return;
    }
    const existing = line.startsWith(next)
      ? lineIndex
      : lines.findIndex((variation) => variation.startsWith(next));
    if (existing >= 0) {
      setHistory({
        lines,
        lineIndex: defaultLineAt(branches, branches[existing]!, next.length)?.index ?? existing,
        ply: next.length,
      });
    } else if (ply === line.length) {
      setHistory({
        lines: lines.map((variation, index) => (index === lineIndex ? next : variation)),
        lineIndex,
        ply: next.length,
      });
    } else {
      setHistory({ lines: [...lines, next], lineIndex: lines.length, ply: next.length });
    }
  };
  const playSolvedMove = (index: number): void | false => {
    const move = solvedMoves[index];
    if (outcome || !move) return false;
    play(move.file);
  };
  const engineShortcuts: BoardActions = { pausePractice: toggleGame };
  if (!game) {
    engineShortcuts.toggleExplorer = toggleExplorer;
    if (solvedMoves.length) engineShortcuts.playBestMove = () => playSolvedMove(0);
  }
  for (const index of solvedMoves.keys()) {
    engineShortcuts[`explorerMove${index + 1}` as keyof BoardActions] = () => playSolvedMove(index);
  }
  useBoardActionShortcuts(engineShortcuts, true, true);

  const navigate = useCallback(
    (command: PlaybackCommand) => {
      if (game) return false;
      setHistory((current) => {
        const branches = sequenceBranches(current.lines);
        const next = resolveBranchNavigation(
          branches,
          branches[current.lineIndex]!,
          current.ply,
          command,
        );
        return next ? { ...current, lineIndex: next.line.index, ply: next.ply } : current;
      });
      return true;
    },
    [game],
  );
  useBoardShortcuts(navigate, { captureInteractive: true, analysisLineNavigation: true });
  useBoardWheelNavigation({
    boardPanelRef: boardRef,
    canStepBack,
    canStepForward,
    onNavigate: navigate,
  });

  const handleKeys = (event: KeyboardEvent<HTMLElement>) => {
    const alternateColumnE = event.shiftKey && event.key.toLowerCase() === "e";
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.shiftKey && !alternateColumnE) ||
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest('[role="dialog"]'))
    )
      return;
    const file = CONNECT_FOUR_FILES.findIndex((name) => name === event.key.toLowerCase());
    if (file < 0 || event.repeat) return;
    event.preventDefault();
    play(file);
  };

  return (
    <AnalysisWorkspaceLayout
      className="connectFourPage"
      data-board-style={settings.board}
      data-disc-style={settings.discs}
      data-playing={Boolean(game)}
      aria-labelledby="connectFour-title"
      onKeyDown={handleKeys}
    >
      <Seo
        title={CONNECT_FOUR_ANALYSIS_TITLE}
        description="Analyze Connect Four positions, explore openings, or play against the computer."
        path={CONNECT_FOUR_ANALYSIS_PATH}
        robots="noindex,nofollow"
      />
      <h1 id="connectFour-title" className="visuallyHidden">
        {CONNECT_FOUR_ANALYSIS_TITLE}
      </h1>
      <div className="analysisBoardColumn">
        <div
          ref={boardRef}
          className="analysisBoardPanel connectFourBoard"
          data-coordinates={settings.coordinates}
          role="group"
          aria-label="Connect Four board"
          tabIndex={0}
        >
          <AnalysisEvaluationBar
            label={`Connect Four evaluation: ${evaluation}`}
            percent={redPercent}
            enabled={showAnalysis}
            loading={!outcome && solution.isPending}
          />
          {settings.coordinates ? (
            <div className="connectFourRanks" aria-hidden="true">
              {ranks.map((rank) => (
                <span key={rank}>{rank + 1}</span>
              ))}
            </div>
          ) : null}
          <div className="connectFourGrid">
            <AnalysisMoveArrows
              arrows={arrows}
              files={CONNECT_FOUR_FILES.length}
              ranks={CONNECT_FOUR_HEIGHT}
            />
            {CONNECT_FOUR_FILES.map((name, file) => {
              const column = columns[file]!;
              const full = column.length === CONNECT_FOUR_HEIGHT;
              const legal = !outcome && !paused && !computerTurn && !full;
              const landing = connectFourSquare(file, column.length);
              return (
                <button
                  key={name}
                  type="button"
                  className="connectFourColumn"
                  aria-label={
                    legal
                      ? `Drop ${turn.toLowerCase()} at ${landing}`
                      : `Column ${name}${full ? ", full" : ""}`
                  }
                  aria-describedby={`connectFour-column-${name}`}
                  aria-disabled={!legal}
                  aria-keyshortcuts={name === "e" && !game ? "Shift+E" : name.toUpperCase()}
                  onClick={() => play(file)}
                >
                  {ranks.map((rank) => {
                    const square = connectFourSquare(file, rank);
                    const disc = column[rank];
                    return (
                      <span className="connectFourSlot" key={rank} aria-hidden="true">
                        <span
                          className="connectFourDisc"
                          data-disc={disc?.toLowerCase()}
                          data-preview={
                            settings.landingPreview && legal && square === landing
                              ? turn.toLowerCase()
                              : undefined
                          }
                          data-last={(settings.lastMove && square === lastMove) || undefined}
                          data-win={winningCells.has(square) || undefined}
                        />
                      </span>
                    );
                  })}
                  <span id={`connectFour-column-${name}`} className="visuallyHidden">
                    {column.length
                      ? column
                          .map((disc, rank) => `${connectFourSquare(file, rank)} ${disc}`)
                          .join(", ")
                      : "Empty"}
                  </span>
                </button>
              );
            })}
          </div>
          {settings.coordinates ? (
            <div className="connectFourFiles" aria-hidden="true">
              {CONNECT_FOUR_FILES.map((file) => (
                <span key={file}>{file}</span>
              ))}
            </div>
          ) : null}
        </div>
        <div className="connectFourGameBar">
          <p className="connectFourTurn" role="status">
            {outcome !== "Draw" ? (
              <span
                className="connectFourDisc"
                data-disc={(outcome ?? turn).toLowerCase()}
                aria-hidden="true"
              />
            ) : null}
            {paused
              ? "Game paused"
              : game && !outcome
                ? computerTurn
                  ? solution.isError
                    ? "Computer unavailable"
                    : "Computer thinking…"
                  : `Your turn · ${turn}`
                : positionStatus(position)}
          </p>
          <div className="connectFourGameActions">
            <PracticeMoveButtons
              paused={!game || paused}
              onToggle={toggleGame}
              toggleLabel={toggleLabel}
              toggleTitle={
                pauseShortcutHint ? `${toggleLabel} (${pauseShortcutHint})` : toggleLabel
              }
              toggleDisabled={Boolean(game && outcome)}
            />
            {game ? (
              <>
                {computerCanMove && solution.isError ? (
                  <button type="button" onClick={() => void solution.refetch()}>
                    Retry
                  </button>
                ) : null}
                <button type="button" onClick={analyzeGame}>
                  Analyze game
                </button>
                <button type="button" onClick={startGame}>
                  New game
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {!game ? (
        <div className="analysisRightRail">
          <AnalysisWorkspacePanel
            className={`analysisRightPanel${explorerOpen ? "" : " explorerCollapsed"}`}
            aria-label="Analysis controls"
          >
            <AnalysisEngineExplorerPanels
              engine={
                <section
                  className="analysisEngineBlock connectFourEngine"
                  aria-label="Move evaluations"
                >
                  <div className="atomicDbHeaderControls">
                    <AnalysisEngineToggle
                      enabled={engine.enabled}
                      onToggle={() =>
                        setConnectFourEngine((current) => ({
                          ...current,
                          enabled: !current.enabled,
                        }))
                      }
                    />
                    <strong className="atomicDbTopEvaluation" aria-live="polite">
                      {outcome || bestScore !== undefined ? evaluation : "Position analysis"}
                    </strong>
                  </div>
                  {outcome || !engine.enabled ? null : solution.isError ? (
                    <div className="connectFourSolverMessage">
                      <span role="status">Solver unavailable.</span>
                      <button type="button" onClick={() => void solution.refetch()}>
                        Retry
                      </button>
                    </div>
                  ) : solution.isPending ? (
                    <p className="connectFourSolverMessage" role="status">
                      Loading moves…
                    </p>
                  ) : (
                    <ol className="atomicDbEngineLines connectFourSolvedMoves">
                      {solvedMoves.map(({ file, score }, index) => {
                        const square = connectFourSquare(file, columns[file]!.length);
                        const label = formatConnectFourEvaluation(score, ply);
                        return (
                          <AnalysisEvaluationLine
                            key={file}
                            evaluation={label}
                            mate={score !== 0}
                            label={`Evaluation ${label}, move ${square}`}
                          >
                            <button
                              type="button"
                              className="atomicDbEngineMoveButton first"
                              onClick={() => {
                                playSolvedMove(index);
                                boardRef.current?.focus({ preventScroll: true });
                              }}
                            >
                              {square}
                            </button>
                          </AnalysisEvaluationLine>
                        );
                      })}
                    </ol>
                  )}
                </section>
              }
              explorer={
                explorerOpen ? (
                  <OpeningExplorerPanel
                    ariaLabel="Opening explorer"
                    className="analysisExplorerPanel"
                    tableClassName="analysisExplorerTableWrap"
                  >
                    <p className="connectFourExplorerMessage">No opening database configured.</p>
                  </OpeningExplorerPanel>
                ) : null
              }
              moveContent={
                <AnalysisMoveTree
                  lines={moveLines}
                  moves={moveLines[lineIndex]!}
                  currentPly={ply}
                  pinnedLineIndex={lineIndex}
                  onSelect={(nextLine, moveIndex) => {
                    const ply = moveIndex + 1;
                    setHistory({
                      lines,
                      lineIndex:
                        defaultLineAt(branches, branches[nextLine]!, ply)?.index ?? nextLine,
                      ply,
                    });
                  }}
                  onCycleOptions={navigate}
                />
              }
            />
            <AnalysisToolbar
              ariaLabel="Analysis menu"
              active={explorerOpen}
              className="connectFourAnalysisToolbar"
              onToggle={toggleExplorer}
              toggleAriaLabel={explorerOpen ? "Hide opening explorer" : "Show opening explorer"}
              toggleClassName="explorer"
              toggleTitle={
                explorerShortcutHint
                  ? `Opening explorer (${explorerShortcutHint})`
                  : "Opening explorer"
              }
              canStepBack={canStepBack}
              canStepForward={canStepForward}
              onNavigate={navigate}
              afterToggle={
                <button
                  className="analysisToolbarButton"
                  type="button"
                  title="Clear board"
                  aria-label="Clear board"
                  disabled={!lines.some((variation) => variation.length > 0)}
                  onClick={() => setHistory(initialHistory)}
                >
                  <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
                </button>
              }
            />
          </AnalysisWorkspacePanel>
        </div>
      ) : null}
    </AnalysisWorkspaceLayout>
  );
};
