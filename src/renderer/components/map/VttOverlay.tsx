import { Circle, Group, Line } from 'react-konva'
import type { VttData } from '@shared/domain'

function rgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6), 16)
  if (Number.isNaN(n)) return `rgba(255,255,255,${alpha})`
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/** DM-only visualisation of walls, doors and light sources parsed from .dd2vtt/.uvtt files. */
export function VttOverlay({ vtt, scale }: { vtt: VttData; scale: number }) {
  const sw = 3 / scale
  return (
    <Group listening={false}>
      {vtt.lights.map((l, i) => (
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
          stroke={p.closed ? '#f97316' : '#84cc16'}
          strokeWidth={sw * 2}
          lineCap="round"
        />
      ))}
      {vtt.lights.map((l, i) => (
        <Circle key={`lc${i}`} x={l.position.x} y={l.position.y} radius={5 / scale} fill={l.color} stroke="#000" strokeWidth={1 / scale} />
      ))}
    </Group>
  )
}
