import init, { type InitInput, Position, Solver } from "connect-four-ai-wasm";

export type ConnectFourScores = (number | null)[];

export const createConnectFourEngine = async (source: InitInput) => {
  await init({ module_or_path: source });
  const solver = new Solver();

  return (sequence: string): ConnectFourScores => {
    const position = Position.fromMoves(sequence);
    try {
      return solver.getAllMoveScores(position) as ConnectFourScores;
    } finally {
      position.free();
    }
  };
};
