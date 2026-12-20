import "./Xiangqi.css";

import { faArrowsRotate, faRotateLeft } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { Move } from "elephantops/types";
import { Xiangqi } from "elephantops/xiangqi";
import { useCallback, useMemo, useRef, useState } from "react";

import { XIANGQI_ANALYSIS_PATH, XIANGQI_ANALYSIS_TITLE } from "../../../shared/seo";
import { AnalysisMoveTree } from "../../components/AnalysisMoveTree/AnalysisMoveTree";
import { AnalysisEngineHeader } from "../../components/AtomicDbEngine/AnalysisEngineHeader";
import {
  AnalysisEvaluationBar,
  AnalysisEvaluationLine,
} from "../../components/AtomicDbEngine/AnalysisEvaluation";
import { useBoardShortcuts } from "../../components/Chessboard/boardShortcuts";
import { Seo } from "../../components/Seo/Seo";
import { useVariantBoardSettings } from "../../context/VariantBoardSettings";
import { AnalysisEngineExplorerPanels } from "../../features/analysisWorkspace/AnalysisEngineExplorerPanels";
import { AnalysisPlaybackBar } from "../../features/analysisWorkspace/AnalysisToolbar";
import {
  AnalysisWorkspaceLayout,
  AnalysisWorkspacePanel,
} from "../../features/analysisWorkspace/AnalysisWorkspaceLayout";
import { type BoardActions, useBoardActionShortcuts } from "../../hooks/useBoardActionShortcuts";
import { useBoardWheelNavigation } from "../../hooks/useBoardWheelNavigation";
import { useVariantAnalysisSettings } from "../../hooks/useVariantAnalysisSettings";
import {
  defaultLineAt,
  resolveBranchNavigation,
  sequenceBranches,
} from "../../lib/analysis/continuationOptions";
import type { PlaybackCommand } from "../../types/chessboard";
import { type AtomicDbEvaluation, formatAtomicDbEvaluation } from "../../utils/atomicDb";
import { useXiangqiAnalysis } from "./useXiangqiAnalysis";
import { XiangqiBoard } from "./XiangqiBoard";
import {
  chessDbPositionUrl,
  makeEngineMove,
  parseEngineMove,
  parseXiangqiFen,
  playXiangqiLine,
  xiangqiFen,
  type XiangqiLine,
} from "./xiangqiPosition";

const initialHistory = { lines: [[]] as string[][], active: 0, ply: 0 };

const notationEvaluation = (
  { score, type }: XiangqiLine,
  redTurn: boolean,
): AtomicDbEvaluation => ({
  type: type === "cp" ? "centipawns" : "mate",
  value: redTurn ? score : -score,
});

const redEvaluationPercent = (evaluation: AtomicDbEvaluation) => {
  if (evaluation.type === "unknown" || evaluation.value === 0) return 50;
  if (evaluation.type === "mate") return evaluation.value > 0 ? 100 : 0;
  return Math.round(50 + 50 * Math.tanh(evaluation.value / 400));
};

export const XiangqiPage = () => {
  const { xiangqi: settings } = useVariantBoardSettings();
  const [start, setStart] = useState(() => Xiangqi.default());
  const [history, setHistory] = useState(initialHistory);
  const [flipped, setFlipped] = useState(false);
  const engine = useVariantAnalysisSettings("xiangqi");
  const [fenError, setFenError] = useState(false);
  const [preview, setPreview] = useState<{ position: Xiangqi; uci: string }>();
  const boardRef = useRef<HTMLDivElement>(null);
  const { lines, active, ply } = history;
  const line = lines[active]!;
  const branches = useMemo(() => sequenceBranches(lines), [lines]);
  const canStepForward = Boolean(resolveBranchNavigation(branches, branches[active]!, ply, "next"));
  const played = useMemo(() => line.slice(0, ply), [line, ply]);
  const { position } = useMemo(() => playXiangqiLine(start, played), [start, played]);
  const moveLabels = useMemo(
    () => lines.map((variation) => playXiangqiLine(start, variation).labels),
    [start, lines],
  );
  const last = played.at(-1);
  const outcome = position.outcome();
  const redTurn = position.turn === "red";
  const analysis = useXiangqiAnalysis(
    start,
    position,
    played,
    engine.enabled && !outcome,
    engine.lineCount,
    engine.showFollowUps,
  );
  const { databaseLines, engineLines, cloudPending, enginePending, engineError } = analysis;
  const candidates = engine.enabled && !outcome ? [...databaseLines, ...engineLines] : [];
  const arrowMoves = engine.showMoveArrows
    ? candidates.flatMap((candidate) => {
        const move = parseEngineMove(candidate.moves[0]!);
        return move ? [move] : [];
      })
    : [];
  const best = candidates[0];
  const evaluation = best ? notationEvaluation(best, redTurn) : { type: "unknown" as const };
  const terminalPercent = outcome?.winner === "red" ? 100 : outcome?.winner === "black" ? 0 : 50;

  const play = (moves: string[]): void | false => {
    const legal = playXiangqiLine(position, moves).labels.length;
    if (outcome || !legal) return false;
    const next = [...played, ...moves.slice(0, legal)];
    const beginsWithNext = (candidate: string[]) =>
      next.every((move, index) => move === candidate[index]);
    const existing = beginsWithNext(line) ? active : lines.findIndex(beginsWithNext);
    if (existing >= 0) {
      setHistory({
        lines,
        active: defaultLineAt(branches, branches[existing]!, next.length)?.index ?? existing,
        ply: next.length,
      });
    } else if (ply === line.length) {
      setHistory({
        lines: lines.map((variation, index) => (index === active ? next : variation)),
        active,
        ply: next.length,
      });
    } else {
      setHistory({ lines: [...lines, next], active: lines.length, ply: next.length });
    }
  };

  const navigate = useCallback((command: PlaybackCommand) => {
    setHistory((current) => {
      const branches = sequenceBranches(current.lines);
      const next = resolveBranchNavigation(
        branches,
        branches[current.active]!,
        current.ply,
        command,
      );
      return next ? { ...current, active: next.line.index, ply: next.ply } : current;
    });
    return true;
  }, []);
  useBoardShortcuts(navigate, { captureInteractive: true, analysisLineNavigation: true });
  useBoardWheelNavigation({
    boardPanelRef: boardRef,
    canStepBack: ply > 0,
    canStepForward,
    onNavigate: navigate,
  });

  const playCandidate = (index: number) => {
    const move = candidates[index]?.moves[0];
    return move ? play([move]) : false;
  };
  const actions: BoardActions = {
    ...(candidates.length ? { playBestMove: () => playCandidate(0) } : {}),
    flipBoard: () => setFlipped((value) => !value),
  };
  for (const index of candidates.slice(0, 9).keys()) {
    actions[`explorerMove${index + 1}` as keyof BoardActions] = () => playCandidate(index);
  }
  useBoardActionShortcuts(actions, true, true);

  const reset = (next: Xiangqi) => {
    setStart(next);
    setHistory(initialHistory);
    setFenError(false);
  };
  const status = outcome
    ? outcome.winner
      ? `${outcome.winner === "red" ? "Red" : "Black"} wins`
      : "Draw"
    : `${redTurn ? "Red" : "Black"} to move${position.isCheck() ? " · Check" : ""}`;

  return (
    <AnalysisWorkspaceLayout
      className="xiangqiPage"
      data-board-style={settings.board}
      data-coordinates={settings.coordinates}
      aria-labelledby="xiangqi-title"
    >
      <Seo
        title={XIANGQI_ANALYSIS_TITLE}
        description="Analyze a Xiangqi position."
        path={XIANGQI_ANALYSIS_PATH}
        robots="noindex,nofollow"
      />
      <h1 id="xiangqi-title" className="visuallyHidden">
        {XIANGQI_ANALYSIS_TITLE}
      </h1>
      <div className="analysisBoardColumn">
        <div ref={boardRef} className="analysisBoardPanel" tabIndex={0}>
          <XiangqiBoard
            position={position}
            flipped={flipped}
            arrowMoves={arrowMoves}
            settings={settings}
            last={settings.lastMove && last ? parseEngineMove(last) : undefined}
            preview={preview?.position === position ? parseEngineMove(preview.uci) : undefined}
            onMove={(move: Move) => play([makeEngineMove(move)])}
          />
          <AnalysisEvaluationBar
            label={`Xiangqi evaluation ${outcome ? status : formatAtomicDbEvaluation(evaluation)}`}
            percent={outcome ? terminalPercent : redEvaluationPercent(evaluation)}
            flipped={flipped}
            enabled={engine.enabled}
            loading={!best && (cloudPending || enginePending)}
          />
        </div>
        <div className="xiangqiBoardCaption">
          <p className="xiangqiStatus" role="status">
            {status}
          </p>
          {settings.pieces === "international" ? (
            <a className="xiangqiArtworkCredit" href="https://www.xiangqi.com/graphics">
              Piece artwork by Xiangqi.com
            </a>
          ) : null}
        </div>
        <form
          className="xiangqiFen"
          key={xiangqiFen(position)}
          onSubmit={(event) => {
            event.preventDefault();
            const input = new FormData(event.currentTarget).get("fen");
            const next = typeof input === "string" ? parseXiangqiFen(input) : null;
            if (next) reset(next);
            else setFenError(true);
          }}
        >
          <label htmlFor="xiangqi-fen">FEN</label>
          <input
            id="xiangqi-fen"
            name="fen"
            defaultValue={xiangqiFen(position)}
            spellCheck={false}
            aria-invalid={fenError}
            onChange={() => setFenError(false)}
          />
          <button type="submit" className="analysisToolbarButton">
            Load
          </button>
          {fenError ? <span role="alert">Invalid Xiangqi position.</span> : null}
        </form>
      </div>

      <div className="analysisRightRail">
        <AnalysisWorkspacePanel
          className="analysisRightPanel explorerCollapsed"
          aria-label="Analysis controls"
        >
          <AnalysisEngineExplorerPanels
            engine={
              <section
                className="analysisEngineBlock atomicDbEngine xiangqiEngine"
                aria-label="Move evaluations"
              >
                <AnalysisEngineHeader
                  enabled={engine.enabled}
                  lineCount={engine.lineCount}
                  maxLines={engine.maxLines}
                  onToggle={engine.toggle}
                  onLineCountChange={engine.setLineCount}
                  moveArrows={{ enabled: engine.showMoveArrows, onChange: engine.setMoveArrows }}
                  evaluation={outcome ? status : best ? formatAtomicDbEvaluation(evaluation) : null}
                  source={
                    databaseLines.length ? (
                      <>
                        <a
                          className="atomicDbTopSourceLink"
                          href={chessDbPositionUrl(position)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Open this position on ChessDB"
                        >
                          ChessDB
                        </a>
                        {engineLines.length ||
                        databaseLines.some((line) => line.followUp?.source === "Pikafish")
                          ? "+ Pikafish"
                          : null}
                      </>
                    ) : (
                      "Pikafish NNUE"
                    )
                  }
                >
                  {() => (
                    <label className="atomicDbFollowUpSetting">
                      <span>Show follow-up moves</span>
                      <input
                        type="checkbox"
                        checked={engine.showFollowUps}
                        onChange={(event) => engine.setFollowUps(event.target.checked)}
                      />
                    </label>
                  )}
                </AnalysisEngineHeader>
                {engine.enabled && !outcome ? (
                  <div className="atomicDbEngineBody" aria-busy={cloudPending || enginePending}>
                    <ol className="atomicDbEngineLines">
                      {candidates.map((candidate) => {
                        const tokens = playXiangqiLine(position, candidate.moves).labels;
                        const value = formatAtomicDbEvaluation(
                          notationEvaluation(candidate, redTurn),
                        );
                        const depth = candidate.followUp?.depth ?? candidate.depth;
                        return (
                          <AnalysisEvaluationLine
                            key={candidate.moves[0]}
                            evaluation={value}
                            mate={candidate.type === "mate"}
                            label={`Evaluation ${value}, line ${tokens.join(" ")}`}
                            depth={depth ? `d${depth}` : ""}
                            depthTitle={depth ? `Depth ${depth}` : undefined}
                          >
                            {tokens.map((token, index) => {
                              const movingRed = (index + (redTurn ? 0 : 1)) % 2 === 0;
                              const showNumber = index === 0 || movingRed;
                              const moveNumber =
                                position.fullmoves + Math.floor((index + (redTurn ? 0 : 1)) / 2);
                              return (
                                <span key={index}>
                                  {showNumber ? (
                                    <span className="atomicDbEngineMoveNumber">
                                      {moveNumber}
                                      {movingRed ? "." : "…"}
                                    </span>
                                  ) : null}
                                  <button
                                    className={`atomicDbEngineMoveButton ${index === 0 ? "first" : ""}`}
                                    type="button"
                                    onFocus={() =>
                                      setPreview({ position, uci: candidate.moves[0]! })
                                    }
                                    onBlur={() => setPreview(undefined)}
                                    onPointerEnter={() =>
                                      setPreview({ position, uci: candidate.moves[0]! })
                                    }
                                    onPointerLeave={() => setPreview(undefined)}
                                    onClick={() => {
                                      play(candidate.moves.slice(0, index + 1));
                                      boardRef.current?.focus({ preventScroll: true });
                                    }}
                                  >
                                    {token}
                                  </button>
                                </span>
                              );
                            })}
                          </AnalysisEvaluationLine>
                        );
                      })}
                    </ol>
                    {cloudPending || enginePending ? (
                      <p role="status">
                        {cloudPending ? "Checking ChessDB…" : "Analyzing with Pikafish…"}
                      </p>
                    ) : null}
                    {engineError ? (
                      <p role="status">
                        Pikafish unavailable.
                        <button type="button" onClick={analysis.retry}>
                          Retry
                        </button>
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>
            }
            moveContent={
              <AnalysisMoveTree
                lines={moveLabels}
                moves={moveLabels[active]!}
                currentPly={ply}
                pinnedLineIndex={active}
                initialPly={(start.fullmoves - 1) * 2 + (start.turn === "black" ? 1 : 0)}
                onSelect={(next, index) => {
                  const ply = index + 1;
                  setHistory({
                    lines,
                    active: defaultLineAt(branches, branches[next]!, ply)?.index ?? next,
                    ply,
                  });
                }}
                onCycleOptions={navigate}
              />
            }
          />
          <AnalysisPlaybackBar
            ariaLabel="Move navigation"
            canStepBack={ply > 0}
            canStepForward={canStepForward}
            onNavigate={navigate}
            leading={
              <>
                <button
                  className="analysisToolbarButton"
                  type="button"
                  aria-label="Reset board"
                  title="Reset board"
                  onClick={() => reset(Xiangqi.default())}
                >
                  <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
                </button>
                <button
                  className="analysisToolbarButton"
                  type="button"
                  aria-label="Flip board"
                  title="Flip board"
                  onClick={() => setFlipped((value) => !value)}
                >
                  <FontAwesomeIcon icon={faArrowsRotate} aria-hidden="true" />
                </button>
              </>
            }
          />
        </AnalysisWorkspacePanel>
      </div>
    </AnalysisWorkspaceLayout>
  );
};
