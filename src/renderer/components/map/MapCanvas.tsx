import type Konva from 'konva'
import { Loader2, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Circle, Image as KImage, Layer, Line, Rect, Stage } from 'react-konva'
import { assetUrl } from '@preload/types'
import type { MapRecord, PinRecord, ZoneRecord } from '@shared/domain'
import {
  fitToView,
  formatDistance,
  formatDuration,
  pathLengthPx,
  pxToDistance,
  screenToWorld,
  travelTime,
  zoomAt,
  type Vec
} from '../../lib/mapMath'
import { useMaps, type ViewState } from '../../stores/mapStore'
import { useUi } from '../../stores/uiStore'
import { CalibrateDialog } from './CalibrateDialog'
import { GridOverlay } from './GridLayer'
import { GridSettingsPanel } from './GridSettingsPanel'
import { MapToolbar } from './MapToolbar'
import { PinLayer } from './PinLayer'
import { translatePolygon } from '../../lib/zones'
import { useHtmlImage } from './useHtmlImage'
import { VttOverlay } from './VttOverlay'
import { ZoneLayer } from './ZoneLayer'

const WHEEL_STEP = 1.12

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

export function MapCanvas({ map }: { map: MapRecord }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [image, imageStatus] = useHtmlImage(assetUrl(map.imagePath))

  const pins = useMaps((s) => s.pins)
  const zones = useMaps((s) => s.zones)
  const createZone = useMaps((s) => s.createZone)
  const updateZone = useMaps((s) => s.updateZone)
  const tool = useMaps((s) => s.tool)
  const setTool = useMaps((s) => s.setTool)
  const showWalls = useMaps((s) => s.showWalls)
  const toggleWalls = useMaps((s) => s.toggleWalls)
  const storedView = useMaps((s) => s.views[map.id])
  const setStoredView = useMaps((s) => s.setView)
  const createPin = useMaps((s) => s.createPin)
  const updatePin = useMaps((s) => s.updatePin)
  const selectMap = useMaps((s) => s.selectMap)
  const drawer = useUi((s) => s.drawer)
  const openDrawer = useUi((s) => s.openDrawer)

  const [view, setView] = useState<ViewState | null>(storedView ?? null)
  const viewRef = useRef(view)
  viewRef.current = view

  const [gridOpen, setGridOpen] = useState(false)
  const [ruler, setRuler] = useState<{ points: Vec[]; done: boolean }>({ points: [], done: false })
  const [calStart, setCalStart] = useState<Vec | null>(null)
  const [calLine, setCalLine] = useState<[Vec, Vec] | null>(null)
  const [hover, setHover] = useState<Vec | null>(null)
  const [zoneDraft, setZoneDraftState] = useState<Vec[]>([])
  // Mirror of the draft that updates immediately: a click and the dblclick that follows it fire in the same tick.
  const zoneDraftRef = useRef<Vec[]>([])
  const setZoneDraft = useCallback((next: Vec[] | ((d: Vec[]) => Vec[])) => {
    zoneDraftRef.current = typeof next === 'function' ? next(zoneDraftRef.current) : next
    setZoneDraftState(zoneDraftRef.current)
  }, [])

  /* ------------------------------ sizing ------------------------------ */

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return
      setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = useCallback(() => {
    if (size.width > 0) setView(fitToView(map.width, map.height, size.width, size.height))
  }, [map.width, map.height, size.width, size.height])

  useEffect(() => {
    if (!viewRef.current && size.width > 0) fit()
  }, [fit, size.width])

  // Remember zoom/pan per map when leaving it.
  useEffect(
    () => () => {
      if (viewRef.current) setStoredView(map.id, viewRef.current)
    },
    [map.id, setStoredView]
  )

  // Reset transient tool state when switching tools.
  useEffect(() => {
    setRuler({ points: [], done: false })
    setCalStart(null)
    setZoneDraft([])
    setHover(null)
    const container = stageRef.current?.container()
    if (container) container.style.cursor = ''
  }, [tool])

  const zoomBy = useCallback(
    (factor: number, pointer?: Vec) => {
      const v = viewRef.current
      if (!v) return
      const p = pointer ?? { x: size.width / 2, y: size.height / 2 }
      setView(zoomAt(v.scale, v.position, p, factor))
    },
    [size.width, size.height]
  )

  /* ----------------------------- keyboard ----------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
      if (useUi.getState().page !== 'maps' || document.querySelector('[role="dialog"]')) return
      if (e.key === 'Escape') {
        // Consume Esc for in-progress map gestures before the global handler closes drawers.
        if (ruler.points.length > 0 || calStart || zoneDraft.length > 0) {
          e.stopImmediatePropagation()
          setRuler({ points: [], done: false })
          setCalStart(null)
          setZoneDraft([])
        } else if (gridOpen) {
          e.stopImmediatePropagation()
          setGridOpen(false)
        }
        return
      }
      if (e.key === 'Enter' && tool === 'ruler') {
        setRuler((r) => ({ ...r, done: true }))
        return
      }
      if (e.key === 'Enter' && tool === 'zone') {
        void finishZone()
        return
      }
      const k = e.key.toLowerCase()
      if (k === 'v') setTool('select')
      else if (k === 'p') setTool('pin')
      else if (k === 'r') setTool('ruler')
      else if (k === 'c') setTool('calibrate')
      else if (k === 'z') setTool('zone')
      else if (k === 'g') setGridOpen((o) => !o)
      else if (k === 'w' && map.vtt) toggleWalls()
      else if (k === 'f') fit()
      else if (k === '+' || k === '=') zoomBy(1.25)
      else if (k === '-' || k === '_') zoomBy(0.8)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  /* ------------------------------ events ------------------------------ */

  const worldPointer = (): Vec | null => {
    const stage = stageRef.current
    const p = stage?.getPointerPosition()
    const v = viewRef.current
    if (!p || !v) return null
    return screenToWorld(p, v.scale, v.position)
  }

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault()
    const pointer = stageRef.current?.getPointerPosition() ?? undefined
    zoomBy(e.evt.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP, pointer)
  }

  const syncDrag = (e: Konva.KonvaEventObject<DragEvent>) => {
    const stage = stageRef.current
    if (!stage || e.target !== stage || !viewRef.current) return
    setView({ scale: viewRef.current.scale, position: stage.position() })
  }

  const onStageClick = async (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== 0) return
    const w = worldPointer()
    if (!w) return
    if (tool === 'pin') {
      if (w.x < 0 || w.y < 0 || w.x > map.width || w.y > map.height) return
      const pin = await createPin(w.x, w.y)
      if (pin) openDrawer({ kind: 'pin', pinId: pin.id })
    } else if (tool === 'ruler') {
      setRuler((r) => (r.done ? { points: [w], done: false } : { points: [...r.points, w], done: false }))
    } else if (tool === 'zone') {
      const draft = zoneDraftRef.current
      const first = draft[0]
      // Clicking the first point again closes the shape.
      if (first && draft.length >= 3 && Math.hypot(first.x - w.x, first.y - w.y) * scale < 12) void finishZone()
      else setZoneDraft((d) => [...d, w])
    } else if (tool === 'calibrate') {
      if (!calStart) setCalStart(w)
      else {
        setCalLine([calStart, w])
        setCalStart(null)
      }
    }
  }

  const finishZone = async () => {
    // A double-click adds the same point twice; drop near-duplicates.
    const draft = zoneDraftRef.current
    const pts = draft.filter((p, i) => i === 0 || Math.hypot(p.x - draft[i - 1]!.x, p.y - draft[i - 1]!.y) * scale > 4)
    if (pts.length < 3) return
    setZoneDraft([])
    const zone = await createZone(pts.flatMap((p) => [p.x, p.y]))
    if (zone) {
      setTool('select')
      openDrawer({ kind: 'zone', zoneId: zone.id })
    }
  }

  const onStageDblClick = () => {
    if (tool === 'zone') {
      // Two quick clicks in different places are two points, not "finish".
      const d = zoneDraftRef.current
      const a = d[d.length - 1]
      const b = d[d.length - 2]
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) * scale <= 4) void finishZone()
      return
    }
    if (tool !== 'ruler') return
    setRuler((r) => {
      // The double-click's second click added a duplicate waypoint — drop it and finish.
      // Two quick clicks in different places are just two waypoints.
      const pts = r.points.slice()
      const a = pts[pts.length - 1]
      const b = pts[pts.length - 2]
      if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) * scale > 4) return r
      pts.pop()
      return { points: pts, done: true }
    })
  }

  const onMouseMove = () => {
    if (tool === 'ruler' || tool === 'calibrate' || tool === 'zone') setHover(worldPointer())
  }

  const onContextMenu = (e: Konva.KonvaEventObject<PointerEvent>) => {
    e.evt.preventDefault()
    if (tool === 'ruler') setRuler({ points: [], done: false })
    if (tool === 'calibrate') setCalStart(null)
    if (tool === 'zone') setZoneDraft((d) => d.slice(0, -1))
  }

  const onPinSelect = useCallback((pin: PinRecord) => openDrawer({ kind: 'pin', pinId: pin.id }), [openDrawer])
  const onPinMove = useCallback((pin: PinRecord, x: number, y: number) => updatePin(pin.id, { x, y }, true), [updatePin])
  const onZoneSelect = useCallback((zone: ZoneRecord) => openDrawer({ kind: 'zone', zoneId: zone.id }), [openDrawer])
  const onZoneMove = useCallback(
    (zone: ZoneRecord, dx: number, dy: number) => updateZone(zone.id, { points: translatePolygon(zone.points, dx, dy) }, true),
    [updateZone]
  )
  const onOpenLinked = useCallback(
    (pin: PinRecord) => {
      if (pin.linkedMapId) void selectMap(pin.linkedMapId)
    },
    [selectMap]
  )

  /* ------------------------------ ruler ------------------------------- */

  const rulerPoints = useMemo(() => {
    const pts = ruler.points.slice()
    if (!ruler.done && hover && pts.length > 0) pts.push(hover)
    return pts
  }, [ruler, hover])

  const rulerReadout = useMemo(() => {
    if (rulerPoints.length < 2) return null
    const dist = pxToDistance(pathLengthPx(rulerPoints), map.gridSize, map.distancePerCell)
    const travel = travelTime(dist, map.distanceUnit)
    return { dist, travel, at: rulerPoints[rulerPoints.length - 1]! }
  }, [rulerPoints, map.gridSize, map.distancePerCell, map.distanceUnit])

  const scale = view?.scale ?? 1
  const toScreen = (p: Vec): Vec => ({
    x: p.x * scale + (view?.position.x ?? 0),
    y: p.y * scale + (view?.position.y ?? 0)
  })

  const selectedPinId = drawer?.kind === 'pin' ? drawer.pinId : null
  const selectedZoneId = drawer?.kind === 'zone' ? drawer.zoneId : null
  const crosshair = tool !== 'select'

  const hint =
    tool === 'pin'
      ? 'Click the map to drop a pin'
      : tool === 'ruler'
        ? ruler.points.length === 0
          ? 'Click to start measuring · add waypoints with more clicks'
          : 'Double-click or Enter to finish · right-click / Esc to clear'
        : tool === 'calibrate'
          ? calStart
            ? 'Click the end of a known distance'
            : 'Click the start of a known distance (e.g. one grid square edge)'
          : null

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#0b0d12]" style={{ cursor: crosshair ? 'crosshair' : undefined }}>
      {size.width > 0 && view && (
        <Stage
          ref={stageRef}
          width={size.width}
          height={size.height}
          x={view.position.x}
          y={view.position.y}
          scaleX={view.scale}
          scaleY={view.scale}
          draggable
          dragDistance={4}
          onWheel={onWheel}
          onDragMove={syncDrag}
          onDragEnd={syncDrag}
          onClick={(e) => void onStageClick(e)}
          onDblClick={onStageDblClick}
          onMouseMove={onMouseMove}
          onMouseLeave={() => setHover(null)}
          onContextMenu={onContextMenu}
        >
          <Layer listening={false}>
            <Rect width={map.width} height={map.height} fill="#151821" shadowColor="black" shadowBlur={30} shadowOpacity={0.6} />
            {image && <KImage image={image} width={map.width} height={map.height} />}
            <GridOverlay map={map} scale={scale} />
            {showWalls && map.vtt && <VttOverlay vtt={map.vtt} scale={scale} />}
          </Layer>

          <ZoneLayer
            zones={zones}
            scale={scale}
            selectedId={selectedZoneId}
            draggable={tool === 'select'}
            listening={tool === 'select'}
            draft={tool === 'zone' ? zoneDraft : []}
            hover={tool === 'zone' ? hover : null}
            onSelect={onZoneSelect}
            onMove={onZoneMove}
          />

          <PinLayer
            pins={pins}
            scale={scale}
            selectedId={selectedPinId}
            draggable={tool === 'select'}
            listening={tool === 'select' || tool === 'pin'}
            onSelect={onPinSelect}
            onOpenLinked={onOpenLinked}
            onMove={onPinMove}
          />

          <Layer listening={false}>
            {rulerPoints.length >= 2 && (
              <>
                <Line points={rulerPoints.flatMap((p) => [p.x, p.y])} stroke="#000" opacity={0.5} strokeWidth={5 / scale} lineCap="round" lineJoin="round" />
                <Line
                  points={rulerPoints.flatMap((p) => [p.x, p.y])}
                  stroke="#f5b544"
                  strokeWidth={2.5 / scale}
                  dash={[10 / scale, 6 / scale]}
                  lineCap="round"
                  lineJoin="round"
                />
              </>
            )}
            {ruler.points.map((p, i) => (
              <Circle key={i} x={p.x} y={p.y} radius={4.5 / scale} fill="#f5b544" stroke="#000" strokeWidth={1.5 / scale} />
            ))}
            {calStart && (
              <>
                <Circle x={calStart.x} y={calStart.y} radius={5 / scale} fill="#22d3ee" stroke="#000" strokeWidth={1.5 / scale} />
                {hover && (
                  <Line points={[calStart.x, calStart.y, hover.x, hover.y]} stroke="#22d3ee" strokeWidth={2.5 / scale} />
                )}
              </>
            )}
            {calLine && (
              <Line points={[calLine[0].x, calLine[0].y, calLine[1].x, calLine[1].y]} stroke="#22d3ee" strokeWidth={2.5 / scale} />
            )}
          </Layer>
        </Stage>
      )}

      {rulerReadout && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-primary/50 bg-card/95 px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: toScreen(rulerReadout.at).x + 14, top: toScreen(rulerReadout.at).y + 14 }}
        >
          <div className="font-display text-sm font-semibold text-primary">
            {formatDistance(rulerReadout.dist, map.distanceUnit)}
          </div>
          {rulerReadout.travel && (
            <div className="mt-0.5 flex gap-2 text-muted-foreground">
              {rulerReadout.travel.map((t) => (
                <span key={t.pace}>
                  <span className="capitalize">{t.pace}</span> {formatDuration(t.hours)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {imageStatus === 'loading' && (
        <div className="absolute inset-0 grid place-items-center text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}
      {imageStatus === 'error' && (
        <div className="absolute inset-x-0 top-16 mx-auto flex w-fit items-center gap-2 rounded-lg border border-destructive/50 bg-card px-3 py-2 text-sm">
          <TriangleAlert className="size-4 text-destructive" /> Could not load map image ({map.imagePath})
        </div>
      )}

      {hint && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow">
          {hint}
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-md bg-card/80 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
        {Math.round(scale * 100)}%
      </div>

      <MapToolbar
        hasVtt={!!map.vtt}
        gridOpen={gridOpen}
        onToggleGrid={() => setGridOpen((o) => !o)}
        onFit={fit}
        onZoom={(f) => zoomBy(f)}
      />
      {gridOpen && (
        <GridSettingsPanel
          map={map}
          onClose={() => setGridOpen(false)}
          onCalibrate={() => {
            setGridOpen(false)
            setTool('calibrate')
          }}
        />
      )}
      <CalibrateDialog
        map={map}
        line={calLine}
        onDone={() => {
          setCalLine(null)
          setTool('select')
        }}
      />
    </div>
  )
}
