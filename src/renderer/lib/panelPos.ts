/** Position of a floating panel over the map, in pixels from the map area's top-left corner. */
export interface PanelPos {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/**
 * Keeps a floating panel inside the map area with a small margin. A panel bigger than the area
 * sticks to the top-left corner so its header (and close button) stays reachable.
 * Returns `pos` itself when nothing changes.
 */
export function clampPanel(pos: PanelPos, panel: Size, area: Size, margin = 8): PanelPos {
  const fix = (v: number) => (Number.isFinite(v) ? v : margin)
  const maxX = Math.max(margin, area.width - panel.width - margin)
  const maxY = Math.max(margin, area.height - panel.height - margin)
  const x = Math.round(Math.min(maxX, Math.max(margin, fix(pos.x))))
  const y = Math.round(Math.min(maxY, Math.max(margin, fix(pos.y))))
  return x === pos.x && y === pos.y ? pos : { x, y }
}

/** Reads a saved panel state (`{ x, y, collapsed }` JSON); null for anything unusable. */
export function parsePanelState(raw: string | null): { pos: PanelPos | null; collapsed: boolean } {
  try {
    const v = raw ? (JSON.parse(raw) as { x?: unknown; y?: unknown; collapsed?: unknown }) : null
    const pos = v && typeof v.x === 'number' && typeof v.y === 'number' && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: v.x, y: v.y } : null
    return { pos, collapsed: v?.collapsed === true }
  } catch {
    return { pos: null, collapsed: false }
  }
}
