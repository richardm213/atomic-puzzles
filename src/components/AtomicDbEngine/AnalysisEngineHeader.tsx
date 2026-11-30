import "./AtomicDbEngine.css";

import { faGear } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useKeyboardShortcutSettings } from "../../context/AppSettings";
import { useBoardActionShortcuts } from "../../hooks/useBoardActionShortcuts";
import { keyboardShortcutAria, keyboardShortcutHint } from "../../lib/keyboardShortcuts";

export const AnalysisEngineToggle = ({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) => {
  const keyboardShortcuts = useKeyboardShortcutSettings();
  const engineShortcutHint = keyboardShortcutHint(keyboardShortcuts, "toggleEngine");
  useBoardActionShortcuts({ toggleEngine: onToggle });
  return (
    <button
      type="button"
      className={`atomicDbEngineToggle ${enabled ? "active" : ""}`}
      aria-label="Toggle position analysis"
      aria-keyshortcuts={keyboardShortcutAria(keyboardShortcuts, "toggleEngine")}
      aria-pressed={enabled}
      title={`Toggle analysis${engineShortcutHint ? ` (${engineShortcutHint})` : ""}`}
      onClick={onToggle}
    >
      <span className="atomicDbToggleTrack" aria-hidden="true">
        <span />
      </span>
    </button>
  );
};

export const AnalysisEngineHeader = ({
  enabled,
  lineCount,
  maxLines = 5,
  onToggle,
  onLineCountChange,
  evaluation,
  source,
  beforeSettings,
  beforeLines,
  moveArrows,
  children,
}: {
  enabled: boolean;
  lineCount: number;
  maxLines?: number;
  onToggle: () => void;
  onLineCountChange: (lineCount: number) => void;
  evaluation?: ReactNode;
  source?: ReactNode;
  beforeSettings?: ReactNode;
  beforeLines?: ReactNode;
  moveArrows?: { enabled: boolean; onChange: (enabled: boolean) => void };
  children?: (closeSettings: () => void) => ReactNode;
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && settingsRef.current?.contains(event.target)) return;
      setSettingsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    window.addEventListener("pointerdown", closeOnOutsideClick);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", closeOnOutsideClick);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [settingsOpen]);

  return (
    <div className="atomicDbHeaderControls" aria-label="Position analysis controls">
      <AnalysisEngineToggle enabled={enabled} onToggle={onToggle} />
      <strong className="atomicDbTopEvaluation" aria-live="polite">
        {evaluation}
      </strong>
      {source !== null && source !== undefined ? (
        <span className="atomicDbTopSource">{source}</span>
      ) : null}
      {beforeSettings ? <div className="atomicDbBeforeSettings">{beforeSettings}</div> : null}
      <div className="atomicDbSettings" ref={settingsRef}>
        <button
          type="button"
          className="atomicDbSettingsButton"
          aria-label="Engine settings"
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          title="Engine settings"
          onClick={() => setSettingsOpen((open) => !open)}
        >
          <FontAwesomeIcon icon={faGear} aria-hidden="true" />
        </button>
        {settingsOpen ? (
          <div className="atomicDbSettingsMenu" role="dialog" aria-label="Engine settings">
            {beforeLines}
            <label className="atomicDbLinesSetting">
              <span>Multiple lines</span>
              <output>{lineCount}</output>
              <input
                type="range"
                aria-label="Multiple lines"
                min="1"
                max={maxLines}
                step="1"
                value={lineCount}
                onChange={(event) =>
                  onLineCountChange(Math.min(maxLines, Math.max(1, event.target.valueAsNumber)))
                }
              />
            </label>
            {moveArrows ? (
              <label className="atomicDbFollowUpSetting">
                <span>Move arrows</span>
                <input
                  type="checkbox"
                  checked={moveArrows.enabled}
                  onChange={(event) => moveArrows.onChange(event.target.checked)}
                />
              </label>
            ) : null}
            {children?.(() => setSettingsOpen(false))}
          </div>
        ) : null}
      </div>
    </div>
  );
};
