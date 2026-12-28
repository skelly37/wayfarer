export const tooltipStyle = {
  background: "Canvas",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "CanvasText",
};

export const gridProps = { stroke: "#8884", strokeDasharray: "3 3" };

/** Extract a valid array index from a Recharts v3 mouse event (returns null when off-data). */
export function chartHoverIndex(
  e: { activeTooltipIndex?: number | string | null } | undefined,
  length: number,
): number | null {
  const raw = e?.activeTooltipIndex;
  if (raw == null || raw === "") return null;
  const idx = Number(raw);
  return Number.isInteger(idx) && idx >= 0 && idx < length ? idx : null;
}
