import { Group, Shape } from 'react-konva'
import type { PlayerGrid } from '@shared/playerView'
import { hexCenters, hexCorners, squareGridLines } from '../../lib/mapMath'

/** Square / hex grid drawn in one Konva Shape for performance. */
export function GridOverlay({ map, scale }: { map: PlayerGrid & { width: number; height: number }; scale: number }) {
  if (!map.gridVisible || map.gridType === 'none' || map.gridSize < 4) return null
  const { width, height, gridSize, gridOffsetX, gridOffsetY } = map

  return (
    <Group listening={false} clipX={0} clipY={0} clipWidth={width} clipHeight={height}>
    <Shape
      listening={false}
      perfectDrawEnabled={false}
      stroke={map.gridColor}
      opacity={map.gridOpacity}
      strokeWidth={Math.max(0.5, 1 / scale)}
      sceneFunc={(ctx, shape) => {
        ctx.beginPath()
        if (map.gridType === 'square') {
          const { xs, ys } = squareGridLines(width, height, gridSize, gridOffsetX, gridOffsetY)
          for (const x of xs) {
            ctx.moveTo(x, 0)
            ctx.lineTo(x, height)
          }
          for (const y of ys) {
            ctx.moveTo(0, y)
            ctx.lineTo(width, y)
          }
        } else {
          for (const c of hexCenters(width, height, gridSize, gridOffsetX, gridOffsetY)) {
            const p = hexCorners(c.x, c.y, gridSize)
            ctx.moveTo(p[0]!, p[1]!)
            for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!)
            ctx.closePath()
          }
        }
        ctx.strokeShape(shape)
      }}
    />
    </Group>
  )
}
