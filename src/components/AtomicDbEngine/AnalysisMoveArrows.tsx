import "./AnalysisMoveArrows.css";

type Point = readonly [number, number];
export type AnalysisMoveArrow = { from: Point; to: Point; best: boolean };

export const AnalysisMoveArrows = ({
  arrows,
  files,
  ranks,
}: {
  arrows: AnalysisMoveArrow[];
  files: number;
  ranks: number;
}) => {
  if (!arrows.length) return null;
  return (
    <svg
      className="analysisMoveArrows"
      viewBox={`0 0 ${files} ${ranks}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {[...arrows].reverse().map(({ from: [x1, y1], to: [x2, y2], best }) => {
        const length = Math.hypot(x2 - x1, y2 - y1);
        if (!length) return null;
        const dx = (x2 - x1) / length;
        const dy = (y2 - y1) / length;
        const head = Math.min(0.27, length / 2);
        const baseX = x2 - head * dx;
        const baseY = y2 - head * dy;
        const width = head * 0.57;
        return (
          <g key={`${x1},${y1}-${x2},${y2}`} data-best={best || undefined}>
            <line x1={x1} y1={y1} x2={baseX} y2={baseY} />
            <polygon
              points={`${x2},${y2} ${baseX - dy * width},${baseY + dx * width} ${baseX + dy * width},${baseY - dx * width}`}
            />
          </g>
        );
      })}
    </svg>
  );
};
