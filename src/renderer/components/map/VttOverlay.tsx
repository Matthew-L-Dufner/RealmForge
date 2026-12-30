import { Circle, Group, Line, Rect } from 'react-konva'
import type { VttData, VttPortal } from '@shared/domain'
import { doorOpen, lightOn } from '@shared/walls'
import type { Vec } from '../../lib/mapMath'

function rgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6), 16)
  if (Number.isNaN(n)) return `rgba(255,255,255,${alpha})`
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/**
 * DM-only view of the map's walls, doors and lights (from .dd2vtt/.uvtt or Foundry files, or drawn
 * in the Walls panel). Phase 26: doors and lights show this campaign's state (open, put out).
 */
export function VttOverlay({
  vtt,
  scale,
  doors,
  lights
}: {
  vtt: VttData
  scale: number
  doors?: Record<string, boolean> | null
  lights?: Record<string, boolean> | null
}) {
  const sw = 3 / scale
  return (
    <Group listening={false}>
      {vtt.lights.filter((l) => lightOn(l, lights)).map((l, i) => (
        <Circle
          key={`l${i}`}
          x={l.position.x}
          y={l.position.y}
          radius={l.range}
          fillRadialGradientStartRadius={0}
          fillRadialGradientEndRadius={l.range}
          fillRadialGradientColorStops={[0, rgba(l.color, 0.35 * Math.min(1, l.intensity)), 1, rgba(l.color, 0)]}
        />
      ))}
      {[...vtt.walls, ...vtt.objectWalls].map((w, i) => (
        <Line key={`w${i}`} points={w.points} stroke="#22d3ee" strokeWidth={sw} lineCap="round" lineJoin="round" opacity={0.85} />
      ))}
      {vtt.portals.map((p, i) => (
        <Line
          key={`p${i}`}
          points={[p.bounds[0].x, p.bounds[0].y, p.bounds[1].x, p.bounds[1].y]}
          stroke={doorOpen(p, doors) ? '#84cc16' : '#f97316'}
          strokeWidth={sw * 2}
          lineCap="round"
          dash={doorOpen(p, doors) ? [6 / scale, 4 / scale] : undefined}
        />
      ))}
      {vtt.lights.map((l, i) => (
        <Circle
          key={`lc${i}`}
          x={l.position.x}
          y={l.position.y}
          radius={5 / scale}
          fill={lightOn(l, lights) ? l.color : '#334155'}
          stroke="#000"
          strokeWidth={1 / scale}
        />
      ))}
    </Group>
  )
}

/** Phase 26: a handle at each door's middle; a click opens or closes it in this campaign. */
export function DoorHandles({
  portals,
  doors,
  scale,
  onToggle
}: {
  portals: VttPortal[]
  doors: Record<string, boolean> | null | undefined
  scale: number
  onToggle(id: string): void
}) {
  const size = 12 / scale
  return (
    <Group>
      {portals.map((p, i) => {
        if (!p.id) return null
        const open = doorOpen(p, doors)
        const mid = { x: (p.bounds[0].x + p.bounds[1].x) / 2, y: (p.bounds[0].y + p.bounds[1].y) / 2 }
        return (
          <Rect
            key={p.id ?? i}
            name="door-handle"
            x={mid.x - size / 2}
            y={mid.y - size / 2}
            width={size}
            height={size}
            cornerRadius={2 / scale}
            fill={open ? '#84cc16' : '#f97316'}
            stroke="#0f1117"
            strokeWidth={1.5 / scale}
            onClick={(e) => {
              if (e.evt.button !== 0) return
              e.cancelBubble = true
              onToggle(p.id!)
            }}
            onTap={(e) => {
              e.cancelBubble = true
              onToggle(p.id!)
            }}
            onMouseEnter={(e) => {
              const c = e.target.getStage()?.container()
              if (c) c.style.cursor = 'pointer'
            }}
            onMouseLeave={(e) => {
              const c = e.target.getStage()?.container()
              if (c) c.style.cursor = ''
            }}
          />
        )
      })}
    </Group>
  )
}

/** The wall or door being drawn, with a line to the pointer. */
export function WallDraft({ points, hover, scale, door }: { points: Vec[]; hover: Vec | null; scale: number; door: boolean }) {
  if (points.length === 0) return null
  const pts = [...points, ...(hover ? [hover] : [])].flatMap((p) => [p.x, p.y])
  return (
    <Group listening={false}>
      <Line points={pts} stroke={door ? '#f97316' : '#22d3ee'} strokeWidth={(door ? 5 : 3) / scale} dash={[8 / scale, 5 / scale]} lineCap="round" lineJoin="round" />
      {points.map((p, i) => (
        <Circle key={i} x={p.x} y={p.y} radius={4 / scale} fill="#f5b544" />
      ))}
    </Group>
  )
}
