import type Konva from 'konva'
import { Circle, Group, Layer, Line, Text } from 'react-konva'
import type { ZoneRecord } from '@shared/domain'
import type { Vec } from '../../lib/mapMath'
import { polygonCentroid } from '../../lib/zones'

interface Props {
  zones: ZoneRecord[]
  scale: number
  selectedId: string | null
  draggable: boolean
  listening: boolean
  /** Polygon being drawn with the zone tool, plus the hover point. */
  draft: Vec[]
  hover: Vec | null
  onSelect(zone: ZoneRecord): void
  onMove(zone: ZoneRecord, dx: number, dy: number): void
}

const setCursor = (e: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
  const container = e.target.getStage()?.container()
  if (container) container.style.cursor = cursor
}

/** Polygon encounter zones under the pins. */
export function ZoneLayer({ zones, scale, selectedId, draggable, listening, draft, hover, onSelect, onMove }: Props) {
  const inv = 1 / scale
  const draftPts = hover && draft.length ? [...draft, hover] : draft
  return (
    <Layer listening={listening}>
      {zones.map((z) => {
        const selected = z.id === selectedId
        const c = polygonCentroid(z.points)
        return (
          <Group
            key={z.id}
            draggable={draggable}
            onClick={(e) => {
              if (e.evt.button !== 0) return
              e.cancelBubble = true
              onSelect(z)
            }}
            onDragStart={(e) => {
              e.cancelBubble = true
            }}
            onDragMove={(e) => {
              e.cancelBubble = true
            }}
            onDragEnd={(e) => {
              e.cancelBubble = true
              const { x, y } = e.target.position()
              e.target.position({ x: 0, y: 0 })
              if (x || y) onMove(z, x, y)
            }}
            onMouseEnter={(e) => setCursor(e, draggable ? 'move' : 'pointer')}
            onMouseLeave={(e) => setCursor(e, '')}
          >
            <Line
              points={z.points}
              closed
              fill={`${z.color}${selected ? '55' : '30'}`}
              stroke={z.color}
              strokeWidth={(selected ? 3 : 2) * inv}
              dash={z.playerVisible ? undefined : [10 * inv, 6 * inv]}
            />
            {z.name && (
              <Text
                x={c.x}
                y={c.y}
                text={z.name}
                fontSize={13 * inv}
                fontStyle="600"
                fill="#ffffff"
                width={220 * inv}
                offsetX={110 * inv}
                offsetY={7 * inv}
                align="center"
                shadowColor="black"
                shadowBlur={4}
                shadowOpacity={1}
                listening={false}
              />
            )}
          </Group>
        )
      })}
      {draftPts.length > 0 && (
        <Group listening={false}>
          {draftPts.length >= 2 && <Line points={draftPts.flatMap((p) => [p.x, p.y])} closed={draftPts.length >= 3} fill="#f59e0b" opacity={0.15} />}
          <Line points={draftPts.flatMap((p) => [p.x, p.y])} stroke="#f59e0b" strokeWidth={2.5 * inv} dash={[8 * inv, 5 * inv]} />
          {draft.map((p, i) => (
            <Circle key={i} x={p.x} y={p.y} radius={(i === 0 ? 6 : 4) * inv} fill={i === 0 ? '#f59e0b' : '#fff'} stroke="#000" strokeWidth={1.5 * inv} />
          ))}
        </Group>
      )}
    </Layer>
  )
}
