declare module "@tanstack/history" {
  interface HistoryState {
    autoplayGameId?: string;
  }
}

export const gameReplayRoute = (gameId: string, autoplay = false) => ({
  to: "/game/$gameId" as const,
  params: { gameId },
  ...(autoplay ? { state: { autoplayGameId: gameId } } : {}),
});
