import { MonitorPlay, Shield, Skull, Swords } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Circle, Group, Image as KImage, Layer, Stage, Text } from 'react-konva'
import { assetUrl } from '@preload/types'
import { BLANK_FRAME, type PlayerCombatant, type PlayerFrame, type PlayerHandoutScene, type PlayerMapScene } from '@shared/playerView'
import { FogLayer } from '../renderer/components/map/FogLayer'
import { GridOverlay } from '../renderer/components/map/GridLayer'
import { PartyToken } from '../renderer/components/map/PartyToken'
import { TrackerToken } from '../renderer/components/map/TrackerLayer'
import { useHtmlImage } from '../renderer/components/map/useHtmlImage'
import { PIN_META } from '../renderer/lib/pins'
import { cn } from '../renderer/lib/utils'

/**
 * Player-facing display (second window, for a TV or external monitor). It only renders the
 * player-safe frames the DM window publishes; it never reads the world database itself.
 */
export default function PlayerViewApp() {
  const [frame, setFrame] = useState<PlayerFrame>(BLANK_FRAME)
  const idle = useIdleCursor()

  useEffect(() => {
    let alive = true
    void window.api.playerView.current().then((f) => alive && setFrame(f))
    const off = window.api.playerView.onFrame(setFrame)
    return () => {
      alive = false
      off()
    }
  }, [])

  const { scene } = frame
  return (
    <div
      className={cn('relative h-full overflow-hidden bg-black text-foreground select-none', idle && 'cursor-none')}
      onDoubleClick={() => void window.api.playerView.toggleFullscreen()}
      data-testid="player-view"
      data-scene={scene.kind}
    >
      {scene.kind === 'map' && <MapScene scene={scene} />}
      {scene.kind === 'handout' && <HandoutScene scene={scene} />}
      {scene.kind === 'blank' && <BlankScene message={scene.message} />}

      {frame.clock && (
        <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-white/10 bg-black/70 px-4 py-1.5 text-sm text-white/85 backdrop-blur" data-testid="player-clock">
          {frame.clock}
        </div>
      )}
      {frame.initiative && <InitiativeOverlay init={frame.initiative} />}
    </div>
  )
}

/** Hides the mouse cursor after a few seconds without movement (it sits on the TV otherwise). */
function useIdleCursor(): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const wake = () => {
      setIdle(false)
      clearTimeout(t)
      t = setTimeout(() => setIdle(true), 3000)
    }
    wake()
    window.addEventListener('mousemove', wake)
    return () => {
      window.removeEventListener('mousemove', wake)
      clearTimeout(t)
    }
  }, [])
  return idle
}

function useSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && setSize({ width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

function MapScene({ scene }: { scene: PlayerMapScene }) {
  const ref = useRef<HTMLDivElement>(null)
  const size = useSize(ref)
  const [image, status] = useHtmlImage(assetUrl(scene.imagePath))

  const view = useMemo(() => {
    const r = scene.view ?? { x: 0, y: 0, width: scene.width, height: scene.height }
    if (size.width === 0 || r.width <= 0 || r.height <= 0) return null
    const scale = Math.min(size.width / r.width, size.height / r.height)
    return {
      scale,
      x: size.width / 2 - (r.x + r.width / 2) * scale,
      y: size.height / 2 - (r.y + r.height / 2) * scale
    }
  }, [scene.view, scene.width, scene.height, size.width, size.height])

  return (
    <div ref={ref} className="absolute inset-0">
      {status === 'error' && <p className="grid h-full place-items-center text-sm text-muted-foreground">Map image could not be loaded.</p>}
      {view && (
        <Stage width={size.width} height={size.height} scaleX={view.scale} scaleY={view.scale} x={view.x} y={view.y} listening={false}>
          <Layer listening={false}>
            {image && <KImage image={image} width={scene.width} height={scene.height} />}
            <GridOverlay map={{ ...scene.grid, width: scene.width, height: scene.height }} scale={view.scale} />
          </Layer>
          <Layer listening={false}>
            {scene.pins.map((p) => {
              const meta = PIN_META[p.category] ?? PIN_META.location
              return (
                <Group key={p.id} x={p.x} y={p.y} scaleX={1 / view.scale} scaleY={1 / view.scale}>
                  <Circle radius={11} fill={meta.color} stroke="#0f1117" strokeWidth={2} shadowColor="black" shadowBlur={6} shadowOpacity={0.6} />
                  <Text text={meta.glyph} fontSize={12} fontStyle="bold" fill="#0f1117" width={22} height={22} offsetX={11} offsetY={11} align="center" verticalAlign="middle" />
                  {scene.showPinLabels && p.title && (
                    <Text
                      text={p.title}
                      y={15}
                      fontSize={14}
                      fill="#fff"
                      stroke="#000"
                      strokeWidth={3}
                      fillAfterStrokeEnabled
                      width={220}
                      offsetX={110}
                      align="center"
                    />
                  )}
                </Group>
              )
            })}
          </Layer>
          {scene.fog.enabled && <FogLayer width={scene.width} height={scene.height} shapes={scene.fog.shapes} draft={null} opacity={1} />}
          {((scene.tokens ?? []).length > 0 || scene.party) && (
            <Layer listening={false}>
              {(scene.tokens ?? []).map((t) => (
                <TrackerToken key={t.id} x={t.x} y={t.y} color={t.color} label={t.label} scale={view.scale} />
              ))}
              {scene.party && <PartyToken x={scene.party.x} y={scene.party.y} scale={view.scale} />}
            </Layer>
          )}
        </Stage>
      )}
    </div>
  )
}

function HandoutScene({ scene }: { scene: PlayerHandoutScene }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-10">
      {scene.imagePath ? (
        <img src={assetUrl(scene.imagePath)} alt={scene.title} className="min-h-0 max-w-full flex-1 object-contain drop-shadow-2xl" />
      ) : (
        <article className="max-h-full max-w-3xl overflow-auto rounded-md bg-[#efe3c2] px-12 py-10 font-serif text-2xl leading-relaxed whitespace-pre-wrap text-[#2b2116] shadow-2xl">
          {scene.text || ' '}
        </article>
      )}
      <h2 className="font-display text-2xl text-white/80">{scene.title}</h2>
    </div>
  )
}

function BlankScene({ message }: { message: string }) {
  return (
    <div className="grid h-full place-items-center p-10 text-center">
      {message ? (
        <h1 className="max-w-4xl font-display text-6xl font-semibold text-white/90">{message}</h1>
      ) : (
        <div className="flex flex-col items-center gap-3 text-white/25">
          <MonitorPlay className="size-12" />
          <p className="text-sm">Player View · double-click or F11 for full screen</p>
        </div>
      )}
    </div>
  )
}

const HEALTH_LABEL: Record<PlayerCombatant['health'], string> = {
  unhurt: 'Unhurt',
  hurt: 'Hurt',
  bloodied: 'Bloodied',
  down: 'Down'
}

function InitiativeOverlay({ init }: { init: NonNullable<PlayerFrame['initiative']> }) {
  return (
    <aside className="pointer-events-none absolute bottom-4 right-4 top-14 flex w-72 flex-col gap-1 overflow-hidden" data-testid="player-initiative">
      <div className="rounded-t-lg bg-black/75 px-3 py-2 backdrop-blur">
        <div className="truncate font-display text-base text-white">{init.name}</div>
        <div className="text-xs text-white/60">Round {init.round}</div>
      </div>
      {init.combatants.map((c) => (
        <div
          key={c.id}
          className={cn(
            'flex items-center gap-2 rounded-md border bg-black/70 px-3 py-1.5 backdrop-blur',
            c.current ? 'border-primary shadow-[0_0_12px_rgba(245,181,68,0.5)]' : 'border-white/5',
            c.health === 'down' && 'opacity-50'
          )}
        >
          {c.side === 'party' ? (
            <Shield className="size-4 shrink-0 text-sky-300" />
          ) : c.side === 'ally' ? (
            <Shield className="size-4 shrink-0 text-emerald-300" />
          ) : c.health === 'down' ? (
            <Skull className="size-4 shrink-0 text-white/60" />
          ) : (
            <Swords className="size-4 shrink-0 text-red-400" />
          )}
          <div className="min-w-0 flex-1">
            <div className={cn('truncate text-sm', c.current ? 'font-semibold text-white' : 'text-white/85')}>{c.name}</div>
            {c.conditions.length > 0 && <div className="truncate text-[11px] text-amber-200/80">{c.conditions.join(', ')}</div>}
          </div>
          <span
            className={cn(
              'shrink-0 text-xs tabular-nums',
              c.health === 'bloodied' ? 'text-red-400' : c.health === 'down' ? 'text-white/50' : 'text-white/60'
            )}
          >
            {c.hp ? `${c.hp.current}/${c.hp.max}${c.hp.temp ? ` +${c.hp.temp}` : ''}` : HEALTH_LABEL[c.health]}
          </span>
        </div>
      ))}
    </aside>
  )
}
