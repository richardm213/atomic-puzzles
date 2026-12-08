import { findFairyStockfishMove } from "../practice/fairyStockfish";
import { chooseDefenderMove, queenContactDefenseUcis } from "./endgamePractice";
import { chooseEqualTablebaseDefense, probeEndgameTablebase } from "./tablebaseDefense";

export const selectEndgameDefense = async (
  fen: string,
  signal: AbortSignal,
): Promise<string | null> => {
  const contactMoves = queenContactDefenseUcis(fen);
  const allowedUcis = contactMoves.size ? contactMoves : undefined;
  try {
    const tablebase = await probeEndgameTablebase(fen, signal);
    const tablebaseMove =
      tablebase && chooseEqualTablebaseDefense(tablebase, Math.random, allowedUcis);
    if (tablebaseMove) return tablebaseMove;
    if (contactMoves.size === 1) return [...contactMoves][0] ?? null;

    const engineMove = await findFairyStockfishMove(
      fen,
      signal,
      undefined,
      "atomic-stockfish",
      allowedUcis && [...allowedUcis],
    );
    if (engineMove && (!allowedUcis || allowedUcis.has(engineMove))) return engineMove;
  } catch {
    // The local defender still works if the engine is unavailable or times out.
  }
  return chooseDefenderMove(fen, Math.random, allowedUcis);
};
