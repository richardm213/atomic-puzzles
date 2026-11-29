export const CONNECT_FOUR_FILES = ["a", "b", "c", "d", "e", "f", "g"] as const;
export const CONNECT_FOUR_HEIGHT = 6;

type Disc = "Red" | "Yellow";

export type ConnectFourPosition = {
  columns: Disc[][];
  moves: string[];
  turn: Disc;
  outcome: Disc | "Draw" | null;
  winningCells: ReadonlySet<string>;
};

export const connectFourSquare = (file: number, rank: number): string =>
  `${CONNECT_FOUR_FILES[file]}${rank + 1}`;

const directions = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

const winningLine = (columns: Disc[][], file: number, rank: number, disc: Disc) => {
  const cells = new Set<string>();
  for (const [dx, dy] of directions) {
    const line = [connectFourSquare(file, rank)];
    for (const sign of [-1, 1]) {
      let x = file + dx * sign;
      let y = rank + dy * sign;
      while (columns[x]?.[y] === disc) {
        line.push(connectFourSquare(x, y));
        x += dx * sign;
        y += dy * sign;
      }
    }
    if (line.length >= 4) for (const cell of line) cells.add(cell);
  }
  return cells;
};

export const connectFourPosition = (sequence: string): ConnectFourPosition | null => {
  const capacity = CONNECT_FOUR_FILES.length * CONNECT_FOUR_HEIGHT;
  if (sequence.length > capacity || /[^1-7]/.test(sequence)) return null;

  const columns = CONNECT_FOUR_FILES.map((): Disc[] => []);
  const moves: string[] = [];
  let turn: Disc = "Red";
  let outcome: ConnectFourPosition["outcome"] = null;
  let winningCells = new Set<string>();

  for (const token of sequence) {
    const file = Number(token) - 1;
    const column = columns[file]!;
    const rank = column.length;
    if (outcome || rank === CONNECT_FOUR_HEIGHT) return null;

    column.push(turn);
    moves.push(connectFourSquare(file, rank));
    winningCells = winningLine(columns, file, rank, turn);
    if (winningCells.size) outcome = turn;
    turn = turn === "Red" ? "Yellow" : "Red";
  }

  return {
    columns,
    moves,
    turn,
    outcome: outcome ?? (moves.length === capacity ? "Draw" : null),
    winningCells,
  };
};
