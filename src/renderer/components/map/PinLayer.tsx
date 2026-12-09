import type Konva from 'konva'
import { Circle, Group, Layer, Text } from 'react-konva'
import type { PinRecord } from '@shared/domain'
import { PIN_META } from '../../lib/pins'

interface Props {
  pins: PinRecord[]
  scale: number
  selectedId: string | null
  draggable: boolean
  listening: boolean
  onSelect(pin: PinRecord): void
  onOpenLinked(pin: PinRecord): void
  onMove(pin: PinRecord, x: number, y: number): void
}

const setCursor = (e: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
  const container = e.target.getStage()?.container()
  if (container) container.style.cursor = cursor
}

export function PinLayer({ pins, scale, selectedId, draggable, listening, onSelect, onOpenLinked, onMove }: Props) {
  const inv = 1 / scale
  return (
    <Layer listening={listening}>
      {pins.map((pin) => {
        const meta = PIN_META[pin.category] ?? PIN_META.location
        const selected = pin.id === selectedId
        return (
          <Group
            key={pin.id}
            x={pin.x}
            y={pin.y}
            scaleX={inv}
            scaleY={inv}
            draggable={draggable}
            onClick={(e) => {
              if (e.evt.button !== 0) return
              e.cancelBubble = true
              onSelect(pin)
            }}
            onDblClick={(e) => {
              e.cancelBubble = true
              if (pin.linkedMapId) onOpenLinked(pin)
            }}
            onDragStart={(e) => {
              e.cancelBubble = true
            }}
            onDragMove={(e) => {
              e.cancelBubble = true
            }}
            onDragEnd={(e) => {
              e.cancelBubble = true
              onMove(pin, e.target.x(), e.target.y())
            }}
            onMouseEnter={(e) => setCursor(e, draggable ? 'move' : 'pointer')}
            onMouseLeave={(e) => setCursor(e, '')}
          >
            {selected && <Circle radius={20} fill="#f5b544" opacity={0.35} />}
            {!pin.playerVisible && (
              <Circle radius={17} stroke="#e6e8ef" strokeWidth={1.5} dash={[3, 3]} opacity={0.7} />
            )}
            <Circle
              radius={13}
              fill={meta.color}
              stroke={selected ? '#f5b544' : '#0f1117'}
              strokeWidth={selected ? 3 : 2}
              shadowColor="black"
              shadowBlur={6}
              shadowOpacity={0.6}
            />
            <Text
              text={meta.glyph}
              fontSize={14}
              fontStyle="bold"
              fill="#0f1117"
              width={26}
              height={26}
              offsetX={13}
              offsetY={13}
              align="center"
              verticalAlign="middle"
              listening={false}
            />
            {pin.linkedMapId && <Circle x={10} y={-10} radius={5} fill="#f5b544" stroke="#0f1117" strokeWidth={1.5} />}
            {pin.title && (
              <Text
                text={pin.title}
                y={19}
                width={180}
                offsetX={90}
                align="center"
                fontSize={12}
                fontStyle="600"
                fill="#ffffff"
                shadowColor="black"
                shadowBlur={4}
                shadowOpacity={1}
                listening={false}
              />
            )}
          </Group>
        )
      })}
    </Layer>
  )
}
