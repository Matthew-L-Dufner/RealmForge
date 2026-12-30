import { memo } from 'react'
import { Circle, Group, Layer, Line, Rect, Shape as KonvaShape } from 'react-konva'
import type { FogShape } from '@shared/domain'

const FOG = '#05060a'

function Shape({ s }: { s: FogShape }) {
  const op = s.mode === 'reveal' ? 'destination-out' : 'source-over'
  if (s.type === 'area') return <AreaShape rings={s.rings ?? []} fill={FOG} op={op} />
  if (s.type === 'rect') {
    const [x = 0, y = 0, width = 0, height = 0] = s.points
    return <Rect x={x} y={y} width={width} height={height} fill={FOG} globalCompositeOperation={op} perfectDrawEnabled={false} />
  }
  if (s.type === 'poly') {
    return <Line points={s.points} closed fill={FOG} globalCompositeOperation={op} perfectDrawEnabled={false} />
  }
  const r = s.radius ?? 1
  if (s.points.length <= 2) {
    return <Circle x={s.points[0] ?? 0} y={s.points[1] ?? 0} radius={r} fill={FOG} globalCompositeOperation={op} perfectDrawEnabled={false} />
  }
  return (
    <Line
      points={s.points}
      stroke={FOG}
      strokeWidth={r * 2}
      lineCap="round"
      lineJoin="round"
      globalCompositeOperation={op}
      perfectDrawEnabled={false}
    />
  )
}

/** Phase 26: rings filled even-odd (sight with holes in it). Also used to outline sight on the DM map. */
export function AreaShape({
  rings,
  fill,
  op,
  stroke,
  strokeWidth,
  dash,
  opacity
}: {
  rings: number[][]
  fill?: string
  op?: GlobalCompositeOperation
  stroke?: string
  strokeWidth?: number
  dash?: number[]
  opacity?: number
}) {
  return (
    <KonvaShape
      listening={false}
      perfectDrawEnabled={false}
      fill={fill}
      fillRule="evenodd"
      stroke={stroke}
      strokeWidth={strokeWidth}
      dash={dash}
      opacity={opacity}
      globalCompositeOperation={op}
      sceneFunc={(ctx, shape) => {
        ctx.beginPath()
        for (const r of rings) {
          if (r.length < 6) continue
          ctx.moveTo(r[0]!, r[1]!)
          for (let i = 2; i + 1 < r.length; i += 2) ctx.lineTo(r[i]!, r[i + 1]!)
          ctx.closePath()
        }
        ctx.fillStrokeShape(shape)
      }}
    />
  )
}

const Shapes = memo(function Shapes({ shapes }: { shapes: FogShape[] }) {
  return shapes.map((s, i) => <Shape key={i} s={s} />)
})

/**
 * Fog of war: a fogged rectangle the size of the map with the shapes applied on top
 * (`reveal` erases, `hide` paints). It has a layer of its own so erasing only cuts the fog.
 * The DM sees it translucent, players opaque.
 */
export function FogLayer({
  width,
  height,
  shapes,
  draft,
  opacity
}: {
  width: number
  height: number
  shapes: FogShape[]
  /** Shape being drawn right now. */
  draft?: FogShape | null
  opacity: number
}) {
  return (
    <Layer listening={false} opacity={opacity}>
      <Group clipX={0} clipY={0} clipWidth={width} clipHeight={height}>
        <Rect width={width} height={height} fill={FOG} perfectDrawEnabled={false} />
        <Shapes shapes={shapes} />
        {draft && <Shape s={draft} />}
      </Group>
    </Layer>
  )
}

/** Outline of the shape being drawn, on the DM map (fog edits are hard to see at low opacity). */
export function FogDraftOutline({ draft, scale }: { draft: FogShape | null; scale: number }) {
  if (!draft) return null
  const color = draft.mode === 'reveal' ? '#f5b544' : '#94a3b8'
  const w = 1.5 / scale
  if (draft.type === 'rect') {
    const [x = 0, y = 0, width = 0, height = 0] = draft.points
    return <Rect x={x} y={y} width={width} height={height} stroke={color} strokeWidth={w} dash={[6 / scale, 4 / scale]} listening={false} />
  }
  if (draft.type === 'poly') {
    return <Line points={draft.points} stroke={color} strokeWidth={w} dash={[6 / scale, 4 / scale]} listening={false} />
  }
  return null
}
