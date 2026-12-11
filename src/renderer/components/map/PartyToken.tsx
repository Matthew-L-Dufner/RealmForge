import type Konva from 'konva'
import { Circle, Group, Text } from 'react-konva'

/** The party's position on a map. Draggable on the DM map; drawn above the fog for players. */
export function PartyToken({
  x,
  y,
  scale,
  draggable = false,
  onMove
}: {
  x: number
  y: number
  scale: number
  draggable?: boolean
  onMove?(x: number, y: number): void
}) {
  const inv = 1 / scale
  const setCursor = (e: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
    const container = e.target.getStage()?.container()
    if (container && draggable) container.style.cursor = cursor
  }
  return (
    <Group
      x={x}
      y={y}
      draggable={draggable}
      onDragEnd={(e) => onMove?.(e.target.x(), e.target.y())}
      onMouseEnter={(e) => setCursor(e, 'grab')}
      onMouseLeave={(e) => setCursor(e, '')}
      onClick={(e) => {
        e.cancelBubble = true
      }}
    >
      <Circle radius={22 * inv} fill="#f5b544" opacity={0.25} />
      <Circle radius={14 * inv} fill="#f5b544" stroke="#1a1d27" strokeWidth={3 * inv} shadowColor="black" shadowBlur={8 * inv} shadowOpacity={0.6} />
      <Text text="★" fontSize={16 * inv} fill="#1a1d27" width={28 * inv} height={28 * inv} offsetX={14 * inv} offsetY={14 * inv} align="center" verticalAlign="middle" listening={false} />
      <Text
        text="Party"
        y={18 * inv}
        fontSize={12 * inv}
        fontStyle="bold"
        fill="#fff"
        stroke="#000"
        strokeWidth={3 * inv}
        fillAfterStrokeEnabled
        width={80 * inv}
        offsetX={40 * inv}
        align="center"
        listening={false}
      />
    </Group>
  )
}
