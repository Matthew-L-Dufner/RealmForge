import type Konva from 'konva'
import { Circle, Group, Layer, Line, Rect, Text } from 'react-konva'
import type { MapPoint, TrackerRecord } from '@shared/domain'
import { clockTime, normalizeRoutine, pxPerFoot, type MapScale } from '@shared/tracker'

/** One NPC/monster token. Used on the DM map and (label only) in the Player View. */
export function TrackerToken({
  x,
  y,
  color,
  label,
  scale,
  selected = false,
  dimmed = false,
  fleeing = false,
  draggable = false,
  onSelect,
  onMove
}: {
  x: number
  y: number
  color: string
  label: string
  scale: number
  selected?: boolean
  /** Hidden from players: drawn with a dashed ring on the DM map. */
  dimmed?: boolean
  fleeing?: boolean
  draggable?: boolean
  onSelect?(): void
  onMove?(x: number, y: number): void
}) {
  const inv = 1 / scale
  const setCursor = (e: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
    const c = e.target.getStage()?.container()
    if (c && (draggable || onSelect)) c.style.cursor = cursor
  }
  return (
    <Group
      x={x}
      y={y}
      draggable={draggable}
      onDragEnd={(e) => onMove?.(e.target.x(), e.target.y())}
      onMouseEnter={(e) => setCursor(e, draggable ? 'grab' : 'pointer')}
      onMouseLeave={(e) => setCursor(e, '')}
      onClick={(e) => {
        e.cancelBubble = true
        onSelect?.()
      }}
    >
      {fleeing && <Circle radius={20 * inv} stroke="#e5484d" strokeWidth={2 * inv} dash={[4 * inv, 3 * inv]} />}
      {selected && <Circle radius={17 * inv} stroke="#f5b544" strokeWidth={2.5 * inv} />}
      <Circle
        radius={11 * inv}
        fill={color}
        stroke={dimmed ? '#e6e8ef' : '#0f1117'}
        strokeWidth={2 * inv}
        dash={dimmed ? [3 * inv, 2 * inv] : undefined}
        shadowColor="black"
        shadowBlur={6 * inv}
        shadowOpacity={0.6}
      />
      <Text
        text={(label.trim()[0] ?? '?').toUpperCase()}
        fontSize={12 * inv}
        fontStyle="bold"
        fill="#0f1117"
        width={22 * inv}
        height={22 * inv}
        offsetX={11 * inv}
        offsetY={11 * inv}
        align="center"
        verticalAlign="middle"
        listening={false}
      />
      {label.trim() && (
        <Text
          text={label}
          y={14 * inv}
          fontSize={11 * inv}
          fontStyle="bold"
          fill="#fff"
          stroke="#000"
          strokeWidth={3 * inv}
          fillAfterStrokeEnabled
          width={140 * inv}
          offsetX={70 * inv}
          align="center"
          listening={false}
        />
      )}
    </Group>
  )
}

/** The selected tracker's routine: patrol path, schedule stops, post or wander circle. */
function RoutineOverlay({ t, scale, map, draftHover }: { t: TrackerRecord; scale: number; map: MapScale; draftHover: MapPoint | null }) {
  const inv = 1 / scale
  const r = normalizeRoutine(t.routine)
  const path = r.path
  const linePts = path.flatMap((p) => [p.x, p.y])
  if (draftHover && path.length > 0) linePts.push(draftHover.x, draftHover.y)
  return (
    <Group listening={false}>
      {(t.mode === 'patrol' || draftHover) && path.length > 0 && (
        <>
          <Line points={linePts} closed={r.loop && !draftHover && path.length > 2} stroke="#000" opacity={0.45} strokeWidth={5 * inv} lineJoin="round" />
          <Line
            points={linePts}
            closed={r.loop && !draftHover && path.length > 2}
            stroke={t.color}
            strokeWidth={2.5 * inv}
            dash={[10 * inv, 6 * inv]}
            lineJoin="round"
          />
          {path.map((p, i) => (
            <Group key={i} x={p.x} y={p.y}>
              <Circle radius={6 * inv} fill="#1a1d27" stroke={t.color} strokeWidth={2 * inv} />
              <Text text={String(i + 1)} fontSize={8 * inv} fill="#fff" width={12 * inv} height={12 * inv} offsetX={6 * inv} offsetY={6 * inv} align="center" verticalAlign="middle" />
            </Group>
          ))}
        </>
      )}
      {t.mode === 'schedule' &&
        r.schedule.map((s) => (
          <Group key={s.id} x={s.x} y={s.y}>
            <Line points={[t.x - s.x, t.y - s.y, 0, 0]} stroke={t.color} opacity={0.35} strokeWidth={1.5 * inv} dash={[4 * inv, 4 * inv]} />
            <Rect width={10 * inv} height={10 * inv} offsetX={5 * inv} offsetY={5 * inv} fill="#1a1d27" stroke={t.color} strokeWidth={2 * inv} />
            <Text
              text={`${clockTime(s.minute)} ${s.label}`.trim()}
              y={8 * inv}
              fontSize={10 * inv}
              fill="#fff"
              stroke="#000"
              strokeWidth={3 * inv}
              fillAfterStrokeEnabled
              width={120 * inv}
              offsetX={60 * inv}
              align="center"
            />
          </Group>
        ))}
      {(t.mode === 'guard' || t.mode === 'wander') && r.anchor && (
        <>
          <Circle x={r.anchor.x} y={r.anchor.y} radius={7 * inv} stroke={t.color} strokeWidth={2 * inv} />
          {t.mode === 'wander' && !r.zoneId && (
            <Circle x={r.anchor.x} y={r.anchor.y} radius={r.wanderRadius * pxPerFoot(map)} stroke={t.color} opacity={0.6} strokeWidth={1.5 * inv} dash={[6 * inv, 4 * inv]} />
          )}
        </>
      )}
      {t.mode === 'wander' && !r.anchor && !r.zoneId && (
        <Circle x={t.x} y={t.y} radius={r.wanderRadius * pxPerFoot(map)} stroke={t.color} opacity={0.6} strokeWidth={1.5 * inv} dash={[6 * inv, 4 * inv]} />
      )}
    </Group>
  )
}

export function TrackerLayer({
  trackers,
  map,
  scale,
  selectedId,
  pathEditId,
  hover,
  fleeing,
  listening,
  draggable,
  onSelect,
  onMove
}: {
  trackers: TrackerRecord[]
  map: MapScale
  scale: number
  selectedId: string | null
  /** Tracker whose path is being drawn (shows the rubber band to the cursor). */
  pathEditId: string | null
  hover: MapPoint | null
  fleeing: string[]
  listening: boolean
  draggable: boolean
  onSelect(t: TrackerRecord): void
  onMove(t: TrackerRecord, x: number, y: number): void
}) {
  const selected = trackers.find((t) => t.id === (pathEditId ?? selectedId))
  return (
    <Layer listening={listening}>
      {selected && <RoutineOverlay t={selected} scale={scale} map={map} draftHover={pathEditId ? hover : null} />}
      {trackers.map((t) => (
        <TrackerToken
          key={t.id}
          x={t.x}
          y={t.y}
          color={t.color}
          label={t.name}
          scale={scale}
          selected={t.id === selectedId}
          dimmed={!t.playerVisible}
          fleeing={fleeing.includes(t.id)}
          draggable={draggable}
          onSelect={() => onSelect(t)}
          onMove={(x, y) => onMove(t, x, y)}
        />
      ))}
    </Layer>
  )
}
