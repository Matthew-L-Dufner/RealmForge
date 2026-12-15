import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { clampPanel, parsePanelState, type PanelPos } from '../../lib/panelPos'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'

const storageKey = (id: string) => `rf.panel.${id}`
const DEFAULT_POS: PanelPos = { x: 64, y: 12 }

/**
 * A tool panel floating over the map that the DM can drag by its header (or move with the arrow
 * keys on the grip), collapse to its header and close. Position and collapsed state are
 * remembered per panel; double-clicking the header puts it back in the corner.
 */
export function FloatingPanel({
  id,
  title,
  icon,
  onClose,
  closeLabel,
  children,
  testId
}: {
  id: string
  title: string
  icon: ReactNode
  onClose(): void
  closeLabel: string
  children: ReactNode
  testId?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [initial] = useState(() => parsePanelState(localStorage.getItem(storageKey(id))))
  const [pos, setPos] = useState<PanelPos>(initial.pos ?? DEFAULT_POS)
  const [collapsed, setCollapsed] = useState(initial.collapsed)
  const posRef = useRef(pos)
  posRef.current = pos
  const drag = useRef<{ x: number; y: number; origin: PanelPos } | null>(null)

  const clamp = useCallback((p: PanelPos) => {
    const el = ref.current
    const area = el?.offsetParent as HTMLElement | null
    if (!el || !area) return p
    return clampPanel(p, { width: el.offsetWidth, height: el.offsetHeight }, { width: area.clientWidth, height: area.clientHeight })
  }, [])
  const save = (p: PanelPos, c: boolean) => {
    try {
      localStorage.setItem(storageKey(id), JSON.stringify({ x: p.x, y: p.y, collapsed: c }))
    } catch {
      // Storage full or unavailable: the panel just won't remember its place.
    }
  }
  const moveTo = (p: PanelPos, persist = false) => {
    const next = clamp(p)
    setPos(next)
    if (persist) save(next, collapsed)
  }

  // Stay inside the map when the window, the map area or the panel changes size.
  useLayoutEffect(() => {
    const el = ref.current
    const area = el?.offsetParent
    if (!el || !area) return
    const ro = new ResizeObserver(() => setPos((p) => clamp(p)))
    ro.observe(el)
    ro.observe(area)
    return () => ro.disconnect()
  }, [clamp])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button:not([data-grip])')) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, origin: posRef.current }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    moveTo({ x: d.origin.x + e.clientX - d.x, y: d.origin.y + e.clientY - d.y })
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
    save(posRef.current, collapsed)
  }
  const onGripKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    moveTo({ x: posRef.current.x + d[0]!, y: posRef.current.y + d[1]! }, true)
  }
  const toggleCollapsed = () => {
    setCollapsed(!collapsed)
    save(posRef.current, !collapsed)
  }

  return (
    <div
      ref={ref}
      className="absolute z-20 w-72 animate-fade-in rounded-xl border border-border bg-card/95 shadow-2xl shadow-black/50 backdrop-blur"
      style={{ left: pos.x, top: pos.y }}
      data-testid={testId}
      data-panel-x={pos.x}
      data-panel-y={pos.y}
    >
      <div
        className={cn('flex cursor-grab touch-none items-center gap-1.5 py-2 pr-2 pl-1.5 select-none active:cursor-grabbing', !collapsed && 'border-b border-border/60')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button:not([data-grip])')) return
          moveTo(DEFAULT_POS, true)
        }}
        data-testid={testId ? `${testId}-header` : undefined}
      >
        <button
          data-grip
          className="grid size-6 shrink-0 cursor-grab place-items-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          aria-label={`Move ${title} panel (arrow keys)`}
          title="Drag to move · double-click the header to put it back"
          onKeyDown={onGripKey}
        >
          <GripVertical className="size-4" />
        </button>
        {icon}
        <h3 className="flex-1 truncate text-sm font-semibold">{title}</h3>
        <Button variant="ghost" size="icon-sm" onClick={toggleCollapsed} aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`} aria-expanded={!collapsed}>
          {collapsed ? <ChevronDown /> : <ChevronUp />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={closeLabel}>
          <X />
        </Button>
      </div>
      {!collapsed && <div className="p-4 pt-3">{children}</div>}
    </div>
  )
}
