import { useEffect } from "react";

import { useKeyboardShortcutSettings } from "../../context/AppSettings";
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  keyboardShortcutAction,
  type KeyboardShortcutSettings,
} from "../../lib/keyboardShortcuts";
import type { PlaybackCommand } from "../../types/chessboard";

export type BoardShortcutCommand = PlaybackCommand;

const commandByAction: Partial<Record<string, BoardShortcutCommand>> = {
  previousMove: "previous",
  nextMove: "next",
  previousLine: "previousOption",
  nextLine: "nextOption",
};

const analysisLineKeys: Partial<Record<string, BoardShortcutCommand>> = {
  ArrowUp: "previousOption",
  ArrowDown: "nextOption",
  Home: "start",
  End: "end",
};

const interactiveSelector =
  "a, button, summary, [role='button'], [role='menuitem'], [role='option'], [role='tab']";

const isUnmodified = (event: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">) =>
  !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;

export const shortcutIndexFromKeyboardEvent = (
  event: Pick<KeyboardEvent, "key" | "code"> &
    Partial<Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey">>,
  settings = DEFAULT_KEYBOARD_SHORTCUTS,
): number | null => {
  const action = keyboardShortcutAction(event, settings);
  if (action === "playBestMove") return 0;
  return action?.startsWith("explorerMove")
    ? Number(action.slice("explorerMove".length)) - 1
    : null;
};

export const isTextEntryTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  Boolean(
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable ||
    target.contentEditable === "true",
  );

const canCaptureTarget = (target: EventTarget | null, captureInteractive: boolean): boolean =>
  !(target instanceof Element) ||
  (!isTextEntryTarget(target) &&
    !target.closest(
      "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='slider'], [role='dialog'], dialog",
    ) &&
    (captureInteractive || !target.closest(interactiveSelector)));

export const boardShortcutCommand = (
  event: Pick<KeyboardEvent, "key" | "target" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  captureInteractive = false,
  settings: KeyboardShortcutSettings = DEFAULT_KEYBOARD_SHORTCUTS,
  analysisLineNavigation = false,
): BoardShortcutCommand | null => {
  if (!canCaptureTarget(event.target, captureInteractive)) return null;
  const action = keyboardShortcutAction(event, settings);
  const lineCommand =
    analysisLineNavigation && settings.enabled && isUnmodified(event)
      ? analysisLineKeys[event.key]
      : undefined;
  return lineCommand ?? (action ? (commandByAction[action] ?? null) : null);
};

export const useBoardShortcuts = (
  onCommand: (command: BoardShortcutCommand) => boolean,
  {
    disabled = false,
    captureInteractive = false,
    analysisLineNavigation = false,
    preventArrowScroll = !disabled,
  }: {
    disabled?: boolean;
    captureInteractive?: boolean;
    analysisLineNavigation?: boolean;
    preventArrowScroll?: boolean;
  } = {},
): void => {
  const settings = useKeyboardShortcutSettings();
  useEffect(() => {
    if (!settings.enabled || (disabled && !preventArrowScroll)) return;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return;
      if (
        event.target instanceof Element &&
        event.target.closest('[data-board-navigation="local"]')
      )
        return;
      const command = disabled
        ? null
        : boardShortcutCommand(event, captureInteractive, settings, analysisLineNavigation);
      const blocksArrowScroll =
        preventArrowScroll &&
        (event.key === "ArrowUp" || event.key === "ArrowDown") &&
        isUnmodified(event) &&
        canCaptureTarget(event.target, captureInteractive);

      if (
        (command &&
          (onCommand(command) ||
            (analysisLineNavigation && (command === "start" || command === "end")))) ||
        blocksArrowScroll
      ) {
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    analysisLineNavigation,
    captureInteractive,
    disabled,
    onCommand,
    preventArrowScroll,
    settings,
  ]);
};
