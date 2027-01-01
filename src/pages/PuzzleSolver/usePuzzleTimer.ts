import { useCallback, useLayoutEffect, useRef, useState } from "react";

import {
  getBrowserStorageJson,
  removeBrowserStorageItem,
  setBrowserStorageJson,
} from "../../utils/browserStorage";

const RESUME_WINDOW_MS = 30 * 60 * 1000;
const MAX_DURATION_MS = 60 * 60 * 1000;
type PausedTime = { elapsedMs: number; pausedAt: number };

const resumeElapsed = (paused: PausedTime | null) => {
  if (!paused) return 0;
  const age = Date.now() - paused.pausedAt;
  return age >= 0 && age <= RESUME_WINDOW_MS && Number.isFinite(paused.elapsedMs)
    ? Math.min(MAX_DURATION_MS, Math.max(0, paused.elapsedMs))
    : 0;
};

export const usePuzzleTimer = (key: string, enabled: boolean, persist: boolean) => {
  const clock = useRef({ elapsedMs: 0, startedAt: null as number | null, finished: false });
  const [elapsedTimeMs, setElapsedTimeMs] = useState(0);
  const [running, setRunning] = useState(false);

  const readElapsedTimeMs = useCallback(() => {
    const { elapsedMs, startedAt } = clock.current;
    if (startedAt === null) return elapsedMs;
    return Math.min(MAX_DURATION_MS, elapsedMs + Math.max(0, performance.now() - startedAt));
  }, []);

  const recordDuration = useCallback(
    (finish: boolean) => {
      const elapsed = readElapsedTimeMs();
      if (finish || elapsed >= MAX_DURATION_MS) {
        clock.current = { elapsedMs: elapsed, startedAt: null, finished: true };
        setRunning(false);
      }
      setElapsedTimeMs(elapsed);
      return elapsed >= MAX_DURATION_MS ? null : Math.round(elapsed);
    },
    [readElapsedTimeMs],
  );

  useLayoutEffect(() => {
    clock.current = { elapsedMs: 0, startedAt: null, finished: false };
    setElapsedTimeMs(0);
    setRunning(false);
    if (!enabled) return;

    const storageKey = `atomic-puzzles.puzzle-timer.v2:${key}`;
    let paused = persist
      ? getBrowserStorageJson<PausedTime | null>("local", storageKey, null)
      : null;
    let timeout: number | undefined;
    const resume = () => {
      if (document.hidden || clock.current.finished || clock.current.startedAt !== null) return;
      const elapsed = resumeElapsed(paused);
      paused = null;
      if (persist) removeBrowserStorageItem("local", storageKey);
      setElapsedTimeMs(elapsed);
      clock.current = { elapsedMs: elapsed, startedAt: performance.now(), finished: false };
      setRunning(true);
      timeout = window.setTimeout(() => recordDuration(true), MAX_DURATION_MS - elapsed);
    };
    const pause = () => {
      if (clock.current.startedAt === null) return;
      window.clearTimeout(timeout);
      const elapsedMs = readElapsedTimeMs();
      clock.current = { elapsedMs, startedAt: null, finished: false };
      paused = { elapsedMs, pausedAt: Date.now() };
      if (persist) setBrowserStorageJson("local", storageKey, paused);
      setElapsedTimeMs(elapsedMs);
      setRunning(false);
    };
    const onVisibilityChange = () => (document.hidden ? pause() : resume());
    resume();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", resume);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", resume);
      pause();
      window.clearTimeout(timeout);
    };
  }, [enabled, key, persist, readElapsedTimeMs, recordDuration]);

  return { elapsedTimeMs, running, readElapsedTimeMs, recordDuration };
};
