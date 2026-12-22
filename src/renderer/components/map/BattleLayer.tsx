import type Konva from 'konva'
import { memo } from 'react'
import { Circle, Group, Image as KImage, Layer, Line, Text } from 'react-konva'
import { useAssetUrl } from '../assetUrl'
import type { PlayerHealth } from '@shared/playerView'
import type { AreaGeometry, BattleTokenView, TokenSide } from '../../lib/battleMap'
import { useHtmlImage } from './useHtmlImage'

export type { BattleTokenView }

export const SIDE_COLOR: Record<TokenSide, string> = { party: '#0ea5e9', ally: '#10b981', enemy: '#dc2626' }
const HEALTH_EDGE: Record<PlayerHealth, string> = { unhurt: '#0f1117', hurt: '#f5b544', bloodied: '#e5484d', down: '#6b7280' }

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s?]/gu, ' ').split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const last = words[words.length - 1]!
  // "Goblin 2" → "G2": the number tells copies apart.
  if (words.length > 1 && /^\d+$/.test(last)) return `${words[0]![0]!.toUpperCase()}${last}`
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}

/** One combatant token: portrait or initials in a disc the size of its creature, a turn ring, health edge, condition count. */
export const BattleToken = memo(function BattleToken({
  t,
  scale,
  selected = false,
  draggable = false,
  labelSize = 11,
  onSelect,
  onMove
}: {
  t: BattleTokenView
  scale: number
  selected?: boolean
  draggable?: boolean
  /** Label font size in screen pixels. */
  labelSize?: number
  onSelect?(id: string): void
  onMove?(id: string, x: number, y: number, free: boolean): void
}) {
  const inv = 1 / scale
  const assetUrl = useAssetUrl()
  const [image] = useHtmlImage(t.portraitPath ? assetUrl(t.portraitPath) : null)
  // Small tokens stay big enough to see and grab when zoomed out.
  const r = Math.max(t.size / 2, 9 * inv)
  const edge = Math.max(2 * inv, r * 0.08)
  const setCursor = (e: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
    const c = e.target.getStage()?.container()
    if (c && (draggable || onSelect)) c.style.cursor = cursor
  }
  const crop = image
    ? (() => {
        const side = Math.min(image.width, image.height)
        return { x: (image.width - side) / 2, y: (image.height - side) / 2, width: side, height: side }
      })()
    : undefined
  return (
    <Group
      x={t.x}
      y={t.y}
      draggable={draggable}
      opacity={t.hidden ? 0.55 : 1}
      onDragEnd={(e) => onMove?.(t.id, e.target.x(), e.target.y(), e.evt.altKey)}
      onMouseEnter={(e) => setCursor(e, draggable ? 'grab' : 'pointer')}
      onMouseLeave={(e) => setCursor(e, '')}
      onClick={(e) => {
        e.cancelBubble = true
        onSelect?.(t.id)
      }}
    >
      {t.current && (
        <Circle radius={r + 6 * inv} stroke="#f5b544" strokeWidth={4 * inv} shadowColor="#f5b544" shadowBlur={14 * inv} shadowOpacity={0.9} listening={false} />
      )}
      {selected && <Circle radius={r + (t.current ? 12 : 6) * inv} stroke="#ffffff" strokeWidth={2 * inv} dash={[5 * inv, 4 * inv]} listening={false} />}
      <Circle
        radius={r}
        fill={SIDE_COLOR[t.side]}
        stroke={HEALTH_EDGE[t.health]}
        strokeWidth={edge * (t.health === 'unhurt' ? 1 : 1.6)}
        dash={t.hidden ? [4 * inv, 3 * inv] : undefined}
        shadowColor="black"
        shadowBlur={8 * inv}
        shadowOpacity={0.6}
      />
      {image ? (
        <Group clipFunc={(ctx) => ctx.arc(0, 0, Math.max(1, r - edge), 0, Math.PI * 2, false)} listening={false} opacity={t.defeated ? 0.45 : 1}>
          <KImage image={image} x={-r} y={-r} width={r * 2} height={r * 2} crop={crop} />
        </Group>
      ) : (
        <Text
          text={initials(t.label)}
          fontSize={Math.max(9 * inv, r * 0.75)}
          fontStyle="bold"
          fill="#ffffff"
          width={r * 2}
          height={r * 2}
          offsetX={r}
          offsetY={r}
          align="center"
          verticalAlign="middle"
          listening={false}
          opacity={t.defeated ? 0.5 : 1}
        />
      )}
      {t.defeated && (
        <Group listening={false}>
          <Line points={[-r * 0.6, -r * 0.6, r * 0.6, r * 0.6]} stroke="#0f1117" strokeWidth={Math.max(3 * inv, r * 0.22)} lineCap="round" />
          <Line points={[-r * 0.6, r * 0.6, r * 0.6, -r * 0.6]} stroke="#0f1117" strokeWidth={Math.max(3 * inv, r * 0.22)} lineCap="round" />
          <Line points={[-r * 0.6, -r * 0.6, r * 0.6, r * 0.6]} stroke="#e5484d" strokeWidth={Math.max(1.5 * inv, r * 0.1)} lineCap="round" />
          <Line points={[-r * 0.6, r * 0.6, r * 0.6, -r * 0.6]} stroke="#e5484d" strokeWidth={Math.max(1.5 * inv, r * 0.1)} lineCap="round" />
        </Group>
      )}
      {t.conditions.length > 0 && !t.defeated && (
        <Group x={r * 0.72} y={-r * 0.72} listening={false}>
          <Circle radius={8 * inv} fill="#f5b544" stroke="#0f1117" strokeWidth={1.5 * inv} />
          <Text
            text={String(t.conditions.length)}
            fontSize={10 * inv}
            fontStyle="bold"
            fill="#0f1117"
            width={16 * inv}
            height={16 * inv}
            offsetX={8 * inv}
            offsetY={8 * inv}
            align="center"
            verticalAlign="middle"
          />
        </Group>
      )}
      {t.label.trim() && (
        <Text
          text={t.label}
          y={r + 3 * inv}
          fontSize={labelSize * inv}
          fontStyle="bold"
          fill="#fff"
          stroke="#000"
          strokeWidth={3 * inv}
          fillAfterStrokeEnabled
          width={180 * inv}
          offsetX={90 * inv}
          align="center"
          listening={false}
        />
      )}
    </Group>
  )
})

/** The combat tokens on a map. */
export function BattleLayer({
  tokens,
  scale,
  selectedId,
  draggable,
  listening,
  onSelect,
  onMove
}: {
  tokens: BattleTokenView[]
  scale: number
  selectedId: string | null
  draggable: boolean
  listening: boolean
  onSelect(id: string): void
  onMove(id: string, x: number, y: number, free: boolean): void
}) {
  // The active token and the selected one draw on top.
  const sorted = [...tokens].sort((a, b) => Number(a.current || a.id === selectedId) - Number(b.current || b.id === selectedId))
  return (
    <Layer listening={listening}>
      {sorted.map((t) => (
        <BattleToken key={t.id} t={t} scale={scale} selected={t.id === selectedId} draggable={draggable} onSelect={onSelect} onMove={onMove} />
      ))}
    </Layer>
  )
}

/** One spell area: a translucent fill, its outline and a label at its origin. */
export function AreaShapeView({
  geometry,
  color,
  label,
  labelX,
  labelY,
  scale,
  faint = false,
  labelSize = 12
}: {
  geometry: AreaGeometry
  color: string
  label: string
  labelX: number
  labelY: number
  scale: number
  /** Not shown to players (DM map): lighter and dashed. */
  faint?: boolean
  labelSize?: number
}) {
  const inv = 1 / scale
  const common = {
    fill: color,
    opacity: 1,
    stroke: color,
    strokeWidth: 2.5 * inv,
    dash: faint ? [8 * inv, 6 * inv] : undefined
  }
  return (
    <>
      {geometry.kind === 'circle' ? (
        <>
          <Circle x={geometry.x} y={geometry.y} radius={geometry.radius} {...common} opacity={faint ? 0.12 : 0.25} strokeEnabled={false} />
          <Circle x={geometry.x} y={geometry.y} radius={geometry.radius} stroke={color} strokeWidth={common.strokeWidth} dash={common.dash} />
        </>
      ) : (
        <>
          <Line points={geometry.points} closed {...common} opacity={faint ? 0.12 : 0.25} strokeEnabled={false} />
          <Line points={geometry.points} closed stroke={color} strokeWidth={common.strokeWidth} dash={common.dash} lineJoin="round" />
        </>
      )}
      <Circle x={labelX} y={labelY} radius={3.5 * inv} fill={color} stroke="#000" strokeWidth={1 * inv} />
      {label && (
        <Text
          x={labelX}
          y={labelY + 6 * inv}
          text={label}
          fontSize={labelSize * inv}
          fontStyle="bold"
          fill="#fff"
          stroke="#000"
          strokeWidth={3 * inv}
          fillAfterStrokeEnabled
          width={200 * inv}
          offsetX={100 * inv}
          align="center"
        />
      )}
    </>
  )
}

/** A measured path with its distance, drawn for the players. */
export function MeasureView({ points, label, scale, labelSize = 14 }: { points: number[]; label: string; scale: number; labelSize?: number }) {
  const inv = 1 / scale
  const n = points.length
  const x = points[n - 2] ?? 0
  const y = points[n - 1] ?? 0
  return (
    <>
      <Line points={points} stroke="#000" opacity={0.5} strokeWidth={6 * inv} lineCap="round" lineJoin="round" />
      <Line points={points} stroke="#f5b544" strokeWidth={3 * inv} dash={[12 * inv, 7 * inv]} lineCap="round" lineJoin="round" />
      {Array.from({ length: n / 2 }, (_, i) => (
        <Circle key={i} x={points[i * 2]!} y={points[i * 2 + 1]!} radius={5 * inv} fill="#f5b544" stroke="#000" strokeWidth={1.5 * inv} />
      ))}
      <Text
        x={x + 12 * inv}
        y={y + 10 * inv}
        text={label}
        fontSize={labelSize * inv}
        fontStyle="bold"
        fill="#f5b544"
        stroke="#000"
        strokeWidth={4 * inv}
        fillAfterStrokeEnabled
      />
    </>
  )
}
