import { INITIAL_FEN } from "chessops/fen";
import type { Color } from "chessops/types";

export type PracticeOpponentList = { id: string; name: string; usernames: string[] };

export const uniquePracticeUsernames = (value: unknown): string[] => {
  const usernames = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const seen = new Set<string>();
  return usernames.flatMap((value) => {
    if (typeof value !== "string") return [];
    const username = value.trim();
    const key = username.toLowerCase();
    if (!username || seen.has(key)) return [];
    seen.add(key);
    return [username];
  });
};

export const listContainsPlayer = (
  list: PracticeOpponentList,
  username: string | undefined,
): boolean =>
  username !== undefined &&
  list.usernames.some((entry) => entry.toLowerCase() === username.toLowerCase());

export const normalizeOpponentLists = (value: unknown): PracticeOpponentList[] => {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((item) => {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.id !== "string" ||
      !item.id.trim() ||
      typeof item.name !== "string" ||
      ids.has(item.id)
    )
      return [];
    const name = item.name.trim();
    const usernames = uniquePracticeUsernames(item.usernames);
    if (!name || !usernames.length) return [];
    ids.add(item.id);
    return [{ id: item.id, name, usernames }];
  });
};

export const randomPracticeSide = (fen: string, side: Color, random = Math.random): Color =>
  fen === INITIAL_FEN ? (random() < 0.5 ? "white" : "black") : side;

export const randomListPlayer = (list: PracticeOpponentList, random = Math.random): string =>
  list.usernames[Math.floor(random() * list.usernames.length)]!;
