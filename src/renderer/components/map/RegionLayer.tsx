import type Konva from 'konva'
import { useEffect, useRef, useState } from 'react'
import { Group, Image as KImage, Layer, Rect, Text, Transformer } from 'react-konva'
import { assetUrl } from '@preload/types'
import type { MapFootprint, MapRecord } from '@shared/domain'
import { stillPath } from '../../lib/mapMedia'
import { useHtmlImage } from './useHtmlImage'

const setCursor = (e: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
  const container = e.target.getStage()?.container()
  if (container) container.style.cursor = cursor
}

/**
 * Boxes of the sub-maps placed on this map (DM only). Scrolling in on one carries on into it;
 * double-clicking one opens it.
 */
export function RegionLayer({
  regions,
  scale,
  visible,
  listening,
  onOpen
}: {
  regions: MapRecord[]
  scale: number
  /** Outlines drawn (the boxes still open on double-click when hidden). */
  visible: boolean
  listening: boolean
  onOpen(child: MapRecord): void
}) {
  const [hover, setHover] = useState<string | null>(null)
  const inv = 1 / scale
  return (
    <Layer listening={listening}>
      {regions.map((m) => {
        const f = m.footprint!
        const on = hover === m.id
        return (
          <Group key={m.id}>
            <Rect
              x={f.x}
              y={f.y}
              width={f.width}
              height={f.height}
              fill="transparent"
              stroke="#f5b544"
              strokeWidth={(on ? 2.5 : 1.5) * inv}
              dash={[8 * inv, 6 * inv]}
              opacity={visible || on ? (on ? 0.95 : 0.55) : 0}
              onMouseEnter={(e) => {
                setHover(m.id)
                setCursor(e, 'zoom-in')
              }}
              onMouseLeave={(e) => {
                setHover(null)
                setCursor(e, '')
              }}
              onDblClick={(e) => {
                e.cancelBubble = true
                onOpen(m)
              }}
            />
            {(visible || on) && (
              <Text
                x={f.x + 4 * inv}
                y={f.y + 4 * inv}
                text={m.name}
                fontSize={12 * inv}
                fontStyle="600"
                fill="#f5b544"
                opacity={on ? 1 : 0.75}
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

/**
 * Placing a sub-map on its parent: the sub-map's image over the parent, dragged into place and
 * sized from its corners (its shape kept).
 */
export function PlacementLayer({
  child,
  box,
  scale,
  onChange
}: {
  child: MapRecord
  box: MapFootprint
  scale: number
  onChange(box: MapFootprint): void
}) {
  // A video sub-map is placed by its still frame (one video plays per window).
  const still = stillPath(child)
  const [image] = useHtmlImage(still ? assetUrl(still) : null)
  const nodeRef = useRef<Konva.Image>(null)
  const trRef = useRef<Konva.Transformer>(null)

  useEffect(() => {
    if (nodeRef.current && trRef.current) {
      trRef.current.nodes([nodeRef.current])
      trRef.current.getLayer()?.batchDraw()
    }
  }, [image])

  const read = (node: Konva.Image): MapFootprint => {
    const width = Math.max(4, node.width() * node.scaleX())
    const height = Math.max(4, node.height() * node.scaleY())
    node.scaleX(1)
    node.scaleY(1)
    node.width(width)
    node.height(height)
    return { x: node.x(), y: node.y(), width, height }
  }

  return (
    <Layer>
      <Rect x={box.x} y={box.y} width={box.width} height={box.height} fill="#0f1117" opacity={0.25} listening={false} />
      <KImage
        ref={nodeRef}
        image={image ?? undefined}
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        opacity={0.65}
        draggable
        stroke="#f5b544"
        strokeWidth={2 / scale}
        onDragStart={(e) => {
          e.cancelBubble = true
        }}
        onDragMove={(e) => {
          e.cancelBubble = true
        }}
        onDragEnd={(e) => {
          e.cancelBubble = true
          onChange(read(e.target as Konva.Image))
        }}
        onTransformEnd={(e) => onChange(read(e.target as Konva.Image))}
        onMouseEnter={(e) => setCursor(e, 'move')}
        onMouseLeave={(e) => setCursor(e, '')}
      />
      <Transformer
        ref={trRef}
        keepRatio
        rotateEnabled={false}
        flipEnabled={false}
        enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
        anchorSize={10}
        anchorStroke="#f5b544"
        anchorFill="#0f1117"
        borderStroke="#f5b544"
        ignoreStroke
        boundBoxFunc={(oldBox, next) => (next.width < 8 || next.height < 8 ? oldBox : next)}
      />
    </Layer>
  )
}
