import "./AtomicDbEngine.css";

import type { ReactNode } from "react";

export const AnalysisEvaluationLine = ({
  evaluation,
  mate = false,
  label,
  children,
  depth,
  depthTitle,
}: {
  evaluation: string;
  mate?: boolean;
  label: string;
  children: ReactNode;
  depth?: string;
  depthTitle?: string | undefined;
}) => (
  <li className="atomicDbEngineLine" aria-label={label}>
    <span className={`atomicDbEngineScore ${mate ? "mate" : ""}`}>{evaluation}</span>
    <span className="atomicDbEngineMove">{children}</span>
    <span className="atomicDbEngineDepth" title={depthTitle}>
      {depth}
    </span>
  </li>
);

export const AnalysisEvaluationBar = ({
  label,
  percent,
  title = label,
  enabled = true,
  flipped = false,
  loading = false,
}: {
  label: string;
  percent: number;
  title?: string;
  enabled?: boolean;
  flipped?: boolean;
  loading?: boolean;
}) => (
  <div
    className={`atomicDbEvalBar ${enabled ? "expanded" : "collapsed"} ${flipped ? "flipped" : ""} ${loading ? "loading" : ""}`}
    role={enabled ? "meter" : undefined}
    aria-hidden={!enabled}
    aria-label={enabled ? label : undefined}
    aria-valuemin={enabled ? 0 : undefined}
    aria-valuemax={enabled ? 100 : undefined}
    aria-valuenow={enabled ? percent : undefined}
    title={enabled ? title : undefined}
  >
    <span className="atomicDbEvalWhite" style={{ height: `${percent}%` }} />
  </div>
);
