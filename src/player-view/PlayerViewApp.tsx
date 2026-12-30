import { Check, Circle as CircleIcon, Crosshair, MonitorPlay, Pause, Shield, Skull, Sparkles, Swords, UserRound, WifiOff, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type Konva from 'konva'
import { Circle, Group, Image as KImage, Layer, Rect, Stage, Text } from 'react-konva'
import { remoteAssetUrl } from '@preload/types'
import type { JoinStatus, PlayerControlsView, PlayerSheet, SharedView } from '@shared/gameProtocol'
import {
  BLANK_FRAME,
  type PlayerBoardScene,
  type PlayerCombatant,
  type PlayerFrame,
  type PlayerHandoutScene,
  type PlayerKnownEntry,
  type PlayerMapScene,
  type PlayerPartyMember,
  type PlayerQuest
} from '@shared/playerView'
import { AssetUrlContext, useAssetUrl } from '../renderer/components/assetUrl'
import { AreaShapeView, BattleToken, MeasureView } from '../renderer/components/map/BattleLayer'
import { AreaShape, FogLayer } from '../renderer/components/map/FogLayer'
import { GridOverlay } from '../renderer/components/map/GridLayer'
import { PartyToken } from '../renderer/components/map/PartyToken'
import { TrackerToken } from '../renderer/components/map/TrackerLayer'
import { useDocumentVisible, useMapPicture } from '../renderer/components/map/useMapPicture'
import { PIN_META } from '../renderer/lib/pins'
import { QUEST_META } from '../renderer/lib/quests'
import { cn } from '../renderer/lib/utils'
import {
  ActToasts,
  ConditionControls,
  DeathSaveButton,
  DiceRoller,
  HpControls,
  InspirationButton,
  RollFeed,
  SharedButton,
  SharedPanel,
  SlotPips,
  SpellList,
  TakenOverNote,
  ruleOf,
  useActions,
  useNewShares
} from './PlayerControls'

/** `?remote=1`: a game joined on another PC (Phase 22a) instead of the DM's own second screen. */
const REMOTE = new URLSearchParams(window.location.search).get('remote') === '1'

/**
 * Player-facing display (second window, for a TV or external monitor). It only renders the
 * player-safe frames the DM window publishes; it never reads the world database itself. In
 * remote mode it shows a game joined on another PC, with the player's own character.
 */
export default function PlayerViewApp() {
  return REMOTE ? <JoinedGameApp /> : <TableApp />
}

function TableApp() {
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
  return <TableView frame={frame} idle={idle} />
}

function TableView({ frame, idle, map, overlay, own }: { frame: PlayerFrame; idle: boolean; map?: MapControls; overlay?: React.ReactNode; own?: OwnToken }) {
  const { scene, initiative } = frame
  const party = frame.party && frame.party.length > 0 ? frame.party : null
  const bottom = initiative?.at === 'bottom'
  return (
    <div
      className={cn('flex h-full overflow-hidden bg-black text-foreground select-none', bottom ? 'flex-col' : 'flex-row', idle && 'cursor-none')}
      onDoubleClick={() => void window.api.playerView.toggleFullscreen()}
      data-testid="player-view"
      data-scene={scene.kind}
    >
      <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        {scene.kind === 'map' && <MapScene scene={scene} controls={map} own={own} />}
        {scene.kind === 'board' && <BoardScene scene={scene} roomForParty={!!party} />}
        {scene.kind === 'handout' && <HandoutScene scene={scene} roomForParty={!!party} />}
        {scene.kind === 'blank' && <BlankScene message={scene.message} />}

        {frame.clock && (
          <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-white/10 bg-black/70 px-4 py-1.5 text-sm text-white/85 backdrop-blur" data-testid="player-clock">
            {frame.clock}
          </div>
        )}
        {party && <PartyBar party={party} />}
        <RollFeed rolls={frame.rolls} className={initiative && !bottom ? undefined : 'right-4'} />
        {overlay}
      </main>
      {initiative && <InitiativeStrip init={initiative} />}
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

type StageView = { scale: number; x: number; y: number }

/** Glides from one view to the next (following the turn), but jumps on a new map or a resize. */
function useGlide(target: StageView | null, key: string): StageView | null {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  const lastKey = useRef(key)
  useEffect(() => {
    if (!target) {
      from.current = null
      setShown(null)
      return
    }
    const start = from.current
    if (!start || lastKey.current !== key) {
      lastKey.current = key
      from.current = target
      setShown(target)
      return
    }
    const t0 = performance.now()
    const ms = 350
    let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / ms)
      const e = 1 - Math.pow(1 - k, 3)
      const v = { scale: start.scale + (target.scale - start.scale) * e, x: start.x + (target.x - start.x) * e, y: start.y + (target.y - start.y) * e }
      from.current = v
      setShown(v)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.scale, target?.x, target?.y, key])
  return shown
}

/** A joined game's map can be panned and zoomed by the player; "Follow the table" goes back to the DM's view. */
interface MapControls {
  follow: boolean
  setFollow(follow: boolean): void
}

/** The player's own battle token: they drag it (when the DM allows) and the DM's app snaps and places it. */
interface OwnToken {
  id: string
  mapId: string
  canMove: boolean
  /** Why it can't move right now ("Wait for your turn"). */
  why: string | null
  onMove(x: number, y: number): void
}

const MIN_SCALE = 0.05
const MAX_SCALE = 8

function MapScene({ scene, controls, own }: { scene: PlayerMapScene; controls?: MapControls; own?: OwnToken }) {
  const ref = useRef<HTMLDivElement>(null)
  const size = useSize(ref)
  // Phase 25: a moving map plays in step with the DM's clock; only its own layer redraws per frame.
  const mediaLayer = useRef<Konva.Layer>(null)
  const windowShown = useDocumentVisible()
  const picture = useMapPicture(
    { imagePath: scene.imagePath, media: scene.media?.kind ?? null, posterPath: scene.posterPath ?? null },
    {
      play: windowShown,
      clock: { epoch: scene.media?.epoch ?? 0, pausedAt: scene.media?.pausedAt ?? null },
      still: !!scene.media?.still,
      onFrame: () => mediaLayer.current?.batchDraw()
    }
  )
  const image = picture.image
  const status = picture.status
  const [local, setLocal] = useState<StageView | null>(null)
  const drag = useRef<{ x: number; y: number; view: StageView } | null>(null)
  const [ghost, setGhost] = useState<{ x: number; y: number; size: number; moved: boolean } | null>(null)

  const target = useMemo(() => {
    const r = scene.view ?? { x: 0, y: 0, width: scene.width, height: scene.height }
    if (size.width === 0 || r.width <= 0 || r.height <= 0) return null
    const scale = Math.min(size.width / r.width, size.height / r.height)
    return {
      scale,
      x: size.width / 2 - (r.x + r.width / 2) * scale,
      y: size.height / 2 - (r.y + r.height / 2) * scale
    }
  }, [scene.view, scene.width, scene.height, size.width, size.height])
  const glided = useGlide(target, `${scene.mapId}:${size.width}x${size.height}`)
  const free = !!controls && !controls.follow
  useEffect(() => {
    if (!free) setLocal(null)
  }, [free])
  useEffect(() => setLocal(null), [scene.mapId])
  const view = free && local ? local : glided
  const combat = scene.combat ?? []
  const areas = scene.areas ?? []

  const onWheel = (e: React.WheelEvent) => {
    if (!controls || !view || !ref.current) return
    const box = ref.current.getBoundingClientRect()
    const px = e.clientX - box.left
    const py = e.clientY - box.top
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, view.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
    const k = scale / view.scale
    setLocal({ scale, x: px - (px - view.x) * k, y: py - (py - view.y) * k })
    controls.setFollow(false)
  }
  const mine = own && own.mapId === scene.mapId ? combat.find((t) => t.id === own.id) : undefined
  const toMap = (e: React.PointerEvent) => {
    const box = ref.current!.getBoundingClientRect()
    return { x: (e.clientX - box.left - view!.x) / view!.scale, y: (e.clientY - box.top - view!.y) / view!.scale }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    if (!controls || !view || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (mine && own?.canMove && !mine.defeated) {
      const p = toMap(e)
      const r = Math.max(mine.size / 2, 14 / view.scale)
      if (Math.hypot(p.x - mine.x, p.y - mine.y) <= r) {
        setGhost({ x: mine.x, y: mine.y, size: mine.size, moved: false })
        return
      }
    }
    drag.current = { x: e.clientX, y: e.clientY, view }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (ghost && view) {
      const p = toMap(e)
      if (ghost.moved || Math.hypot(p.x - ghost.x, p.y - ghost.y) * view.scale > 3) setGhost({ ...ghost, x: Math.max(0, Math.min(scene.width, p.x)), y: Math.max(0, Math.min(scene.height, p.y)), moved: true })
      return
    }
    const d = drag.current
    if (!d || !controls) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (Math.abs(dx) + Math.abs(dy) < 3 && controls.follow) return
    setLocal({ scale: d.view.scale, x: d.view.x + dx, y: d.view.y + dy })
    controls.setFollow(false)
  }
  const endDrag = () => {
    drag.current = null
    if (ghost) {
      if (ghost.moved) own?.onMove(Math.round(ghost.x), Math.round(ghost.y))
      setGhost(null)
    }
  }

  return (
    <div
      ref={ref}
      className={cn('absolute inset-0', controls && 'cursor-grab active:cursor-grabbing')}
      onWheel={controls ? onWheel : undefined}
      onPointerDown={controls ? onPointerDown : undefined}
      onPointerMove={controls ? onPointerMove : undefined}
      onPointerUp={controls ? endDrag : undefined}
      onPointerCancel={controls ? endDrag : undefined}
    >
      {status === 'error' && <p className="grid h-full place-items-center text-sm text-muted-foreground">Map image could not be loaded.</p>}
      {scene.floor && (
        <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg bg-black/60 px-3 py-1 text-sm font-semibold text-white shadow" data-testid="pv-floor">
          {scene.floor}
        </div>
      )}
      {view && (
        <Stage width={size.width} height={size.height} scaleX={view.scale} scaleY={view.scale} x={view.x} y={view.y} listening={false}>
          <Layer ref={mediaLayer} listening={false}>
            {image && <KImage image={image} width={scene.width} height={scene.height} />}
          </Layer>
          <Layer listening={false}>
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
          {/* Phase 26: what the party saw before but can't see now, dimmed. */}
          {scene.fog.enabled && scene.sight && (
            <Layer listening={false}>
              <Rect width={scene.width} height={scene.height} fill="#000" opacity={0.45} />
              <AreaShape rings={scene.sight} fill="#000" op="destination-out" />
            </Layer>
          )}
          {areas.length > 0 && (
            <Layer listening={false}>
              {areas.map((a) => (
                <AreaShapeView key={a.id} geometry={a} color={a.color} label={a.label} labelX={a.labelX} labelY={a.labelY} scale={view.scale} labelSize={16} />
              ))}
            </Layer>
          )}
          {((scene.tokens ?? []).length > 0 || scene.party) && (
            <Layer listening={false}>
              {(scene.tokens ?? []).map((t) => (
                <TrackerToken key={t.id} x={t.x} y={t.y} color={t.color} label={t.label} scale={view.scale} />
              ))}
              {scene.party && <PartyToken x={scene.party.x} y={scene.party.y} scale={view.scale} />}
            </Layer>
          )}
          {combat.length > 0 && (
            <Layer listening={false}>
              {[...combat]
                .sort((a, b) => Number(a.current) - Number(b.current))
                .map((t) => (
                  <BattleToken key={t.id} t={t} scale={view.scale} labelSize={15} />
                ))}
            </Layer>
          )}
          {scene.measure && (
            <Layer listening={false}>
              <MeasureView points={scene.measure.points} label={scene.measure.label} scale={view.scale} labelSize={20} />
            </Layer>
          )}
          {mine && (
            <Layer listening={false}>
              <Circle x={mine.x} y={mine.y} radius={mine.size / 2 + 4 / view.scale} stroke={own?.canMove ? '#f5b544' : '#ffffff55'} strokeWidth={2 / view.scale} dash={own?.canMove ? undefined : [6 / view.scale, 4 / view.scale]} />
              {ghost?.moved && (
                <Group x={ghost.x} y={ghost.y}>
                  <Circle radius={ghost.size / 2} fill="#f5b54433" stroke="#f5b544" strokeWidth={2 / view.scale} dash={[8 / view.scale, 5 / view.scale]} />
                </Group>
              )}
            </Layer>
          )}
        </Stage>
      )}
      {mine && own && !own.canMove && own.why && controls && (
        <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-xs text-white/70">{own.why}</p>
      )}
    </div>
  )
}

function HandoutScene({ scene, roomForParty }: { scene: PlayerHandoutScene; roomForParty: boolean }) {
  const assetUrl = useAssetUrl()
  return (
    <div className={cn('flex h-full flex-col items-center justify-center gap-4 p-10', roomForParty && 'pb-32')}>
      {scene.videoPath ? (
        <>
          <video
            key={scene.videoPath}
            src={assetUrl(scene.videoPath)}
            autoPlay
            controls
            playsInline
            className="min-h-0 max-w-full flex-1 object-contain drop-shadow-2xl"
            aria-label={scene.title}
            data-testid="handout-video"
          />
          {scene.text && (
            <p className="max-w-3xl text-center font-serif text-xl leading-relaxed whitespace-pre-wrap text-white/85" data-testid="handout-caption">
              {scene.text}
            </p>
          )}
        </>
      ) : scene.imagePath ? (
        <>
          <img src={assetUrl(scene.imagePath)} alt={scene.title} className="min-h-0 max-w-full flex-1 object-contain drop-shadow-2xl" />
          {scene.text && (
            <p className="max-w-3xl text-center font-serif text-xl leading-relaxed whitespace-pre-wrap text-white/85" data-testid="handout-caption">
              {scene.text}
            </p>
          )}
        </>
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

/* ------------------------------ Quest board ------------------------------ */

function BoardScene({ scene, roomForParty }: { scene: PlayerBoardScene; roomForParty: boolean }) {
  const side = [
    { key: 'places', title: 'Places', items: scene.places },
    { key: 'people', title: 'People', items: scene.people },
    { key: 'lore', title: 'Lore', items: scene.lore }
  ].filter((s) => s.items.length > 0)
  const empty = scene.quests.length === 0 && side.length === 0
  return (
    <div
      className={cn(
        'flex h-full flex-col gap-6 overflow-hidden bg-[radial-gradient(ellipse_at_top,#1d2130,#07080c_70%)] px-10 pt-16 pb-8',
        roomForParty && 'pb-32'
      )}
      data-testid="player-board"
    >
      <h1 className="font-display text-4xl font-semibold tracking-tight text-white/90">Quest board</h1>
      {empty ? (
        <p className="grid flex-1 place-items-center text-lg text-white/40">Nothing on the board yet.</p>
      ) : (
        <div className={cn('grid min-h-0 flex-1 gap-8', scene.quests.length > 0 && side.length > 0 ? 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'grid-cols-1')}>
          {scene.quests.length > 0 && (
            <section className="flex min-h-0 flex-col gap-3" aria-label="Quests">
              <BoardHeading>Quests</BoardHeading>
              <div className={cn('min-h-0 gap-3 overflow-hidden', side.length === 0 ? 'columns-2' : 'flex flex-col')}>
                {scene.quests.map((q) => (
                  <QuestCard key={q.id} quest={q} />
                ))}
              </div>
            </section>
          )}
          {side.length > 0 && (
            <div className={cn('min-h-0 gap-6 overflow-hidden', scene.quests.length === 0 ? 'grid grid-cols-3' : 'flex flex-col')}>
              {side.map((s) => (
                <section key={s.key} className="flex min-h-0 flex-col gap-2" aria-label={s.title}>
                  <BoardHeading>{s.title}</BoardHeading>
                  {s.items.map((e) => (
                    <KnownCard key={e.id} entry={e} />
                  ))}
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function BoardHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-primary/90">{children}</h2>
}

function QuestCard({ quest: q }: { quest: PlayerQuest }) {
  const meta = QUEST_META[q.status]
  const finished = q.status === 'completed' || q.status === 'failed'
  return (
    <article className={cn('mb-3 break-inside-avoid rounded-xl border border-white/10 bg-white/[0.04] px-5 py-4', finished && 'opacity-60')} data-testid="board-quest">
      <div className="flex items-baseline gap-3">
        <h3 className="min-w-0 flex-1 font-display text-2xl text-white">{q.title}</h3>
        <span className="shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium" style={{ borderColor: meta.color, color: meta.color }}>
          {meta.label}
        </span>
      </div>
      {q.summary && <p className="mt-1 text-lg leading-snug text-white/75">{q.summary}</p>}
      {q.giver && <p className="mt-1 text-sm text-white/50">From {q.giver}</p>}
      {q.stages.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1">
          {q.stages.map((st, i) => (
            <li key={i} className={cn('flex items-start gap-2 text-base', st.done ? 'text-white/40 line-through' : 'text-white/85')}>
              {st.done ? <Check className="mt-1 size-4 shrink-0 text-emerald-400" /> : <CircleIcon className="mt-1 size-4 shrink-0 text-white/35" />}
              <span>{st.text}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

function KnownCard({ entry: e }: { entry: PlayerKnownEntry }) {
  const assetUrl = useAssetUrl()
  return (
    <article className="flex gap-3 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3" data-testid="board-known">
      {e.portraitPath && <img src={assetUrl(e.portraitPath)} alt="" className="size-14 shrink-0 rounded-md object-cover" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <h3 className="min-w-0 truncate font-display text-xl text-white">{e.title}</h3>
          <span className="shrink-0 text-xs uppercase tracking-wide text-white/40">{e.type}</span>
        </div>
        {e.parent && <p className="text-sm text-white/50">in {e.parent}</p>}
        {e.note && <p className="mt-1 text-base leading-snug whitespace-pre-wrap text-white/75">{e.note}</p>}
      </div>
    </article>
  )
}

/* ------------------------------- Party bar ------------------------------- */

function PartyBar({ party }: { party: PlayerPartyMember[] }) {
  return (
    <aside
      className="pointer-events-none absolute bottom-4 left-4 right-4 flex flex-wrap items-end justify-center gap-2"
      data-testid="player-party"
    >
      {party.map((m) => (
        <PartyMemberCard key={m.id} member={m} />
      ))}
    </aside>
  )
}

const HP_COLOR: Record<PlayerPartyMember['health'], string> = {
  unhurt: 'bg-emerald-500',
  hurt: 'bg-amber-400',
  bloodied: 'bg-red-500',
  down: 'bg-white/20'
}

function PartyMemberCard({ member: m }: { member: PlayerPartyMember }) {
  const assetUrl = useAssetUrl()
  const pct = m.hp.max > 0 ? Math.max(0, Math.min(100, (m.hp.current / m.hp.max) * 100)) : 0
  const tempPct = m.hp.max > 0 ? Math.min(100 - pct, (m.hp.temp / m.hp.max) * 100) : 0
  return (
    <div
      className={cn('flex w-56 items-center gap-2.5 rounded-xl border border-white/10 bg-black/75 p-2 backdrop-blur', m.health === 'down' && 'border-red-500/40')}
      data-testid="party-member"
    >
      <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10 text-sm font-semibold text-white/80">
        {m.portraitPath ? <img src={assetUrl(m.portraitPath)} alt="" className={cn('size-full object-cover', m.health === 'down' && 'grayscale')} /> : initials(m.name)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1">
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{m.name}</span>
          <span className={cn('shrink-0 text-xs tabular-nums', m.health === 'bloodied' || m.health === 'down' ? 'text-red-300' : 'text-white/70')}>
            {m.hp.current}/{m.hp.max}
            {m.hp.temp > 0 && <span className="text-sky-300"> +{m.hp.temp}</span>}
          </span>
        </div>
        <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className={cn('h-full transition-[width]', HP_COLOR[m.health])} style={{ width: `${pct}%` }} />
          {tempPct > 0 && <div className="h-full bg-sky-400" style={{ width: `${tempPct}%` }} />}
        </div>
        {(m.conditions.length > 0 || m.concentration || m.health === 'down') && (
          <div className="mt-1 flex flex-wrap gap-1">
            {m.health === 'down' && (
              <span className="rounded bg-red-500/20 px-1.5 text-[11px] text-red-200">{m.deathSaves?.stable ? 'Stable' : 'Down'}</span>
            )}
            {m.deathSaves && !m.deathSaves.stable && (
              <span className="flex items-center gap-1 rounded bg-white/10 px-1.5 text-[11px] text-white/80" data-testid="player-death-saves" title="Death saving throws">
                <Marks n={m.deathSaves.success} on="bg-emerald-400" />
                <Marks n={m.deathSaves.fail} on="bg-red-500" />
              </span>
            )}
            {m.concentration && (
              <span className="flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 text-[11px] text-violet-200" title="Concentrating">
                <Sparkles className="size-3" /> {m.concentration}
              </span>
            )}
            {m.conditions.map((c) => (
              <span key={c} className="rounded bg-amber-400/15 px-1.5 text-[11px] text-amber-200">
                {c}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Marks({ n, on }: { n: number; on: string }) {
  return (
    <span className="flex gap-0.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className={cn('size-2 rounded-full', i < n ? on : 'bg-white/20')} />
      ))}
    </span>
  )
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?'
  )
}

const HEALTH_LABEL: Record<PlayerCombatant['health'], string> = {
  unhurt: 'Unhurt',
  hurt: 'Hurt',
  bloodied: 'Bloodied',
  down: 'Down'
}

/** The initiative order beside the scene (or along the bottom), the current turn kept in view. */
function InitiativeStrip({ init }: { init: NonNullable<PlayerFrame['initiative']> }) {
  const bottom = init.at === 'bottom'
  const big = init.large
  const currentRef = useRef<HTMLDivElement>(null)
  const currentId = init.combatants.find((c) => c.current)?.id
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [currentId])
  return (
    <aside
      className={cn(
        'pointer-events-none flex shrink-0 gap-1.5 overflow-hidden bg-[#07080c] p-2',
        bottom ? 'flex-row items-stretch border-t border-white/10' : cn('flex-col border-l border-white/10', big ? 'w-96' : 'w-72')
      )}
      data-testid="player-initiative"
      data-at={init.at}
    >
      <div className={cn('shrink-0 rounded-lg bg-white/5 px-3 py-2', bottom && 'flex flex-col justify-center')}>
        <div className={cn('truncate font-display text-white', big ? 'text-2xl' : 'text-base', bottom && 'max-w-48')}>{init.name}</div>
        <div className={cn('text-white/60', big ? 'text-base' : 'text-xs')}>Round {init.round}</div>
      </div>
      <div className={cn('flex min-h-0 min-w-0 flex-1 gap-1.5', bottom ? 'flex-row overflow-x-hidden' : 'flex-col overflow-y-hidden')}>
        {init.combatants.map((c) => (
          <div
            key={c.id}
            ref={c.current ? currentRef : undefined}
            className={cn(
              'flex shrink-0 items-center gap-2 rounded-md border bg-white/[0.04] px-3',
              big ? 'py-2.5' : 'py-1.5',
              bottom && (big ? 'w-64' : 'w-48'),
              c.current ? 'border-primary bg-primary/10 shadow-[0_0_12px_rgba(245,181,68,0.5)]' : 'border-white/5',
              c.health === 'down' && 'opacity-50'
            )}
            data-current={c.current || undefined}
          >
            {c.side === 'party' ? (
              <Shield className={cn('shrink-0 text-sky-300', big ? 'size-6' : 'size-4')} />
            ) : c.side === 'ally' ? (
              <Shield className={cn('shrink-0 text-emerald-300', big ? 'size-6' : 'size-4')} />
            ) : c.health === 'down' ? (
              <Skull className={cn('shrink-0 text-white/60', big ? 'size-6' : 'size-4')} />
            ) : (
              <Swords className={cn('shrink-0 text-red-400', big ? 'size-6' : 'size-4')} />
            )}
            <div className="min-w-0 flex-1">
              <div className={cn('truncate', big ? 'text-xl' : 'text-sm', c.current ? 'font-semibold text-white' : 'text-white/85')}>{c.name}</div>
              {c.conditions.length > 0 && <div className={cn('truncate text-amber-200/80', big ? 'text-sm' : 'text-[11px]')}>{c.conditions.join(', ')}</div>}
            </div>
            <span
              className={cn(
                'shrink-0 tabular-nums',
                big ? 'text-base' : 'text-xs',
                c.health === 'bloodied' ? 'text-red-400' : c.health === 'down' ? 'text-white/50' : 'text-white/60'
              )}
            >
              {c.hp ? `${c.hp.current}/${c.hp.max}${c.hp.temp ? ` +${c.hp.temp}` : ''}` : HEALTH_LABEL[c.health]}
            </span>
          </div>
        ))}
      </div>
    </aside>
  )
}

/* ---------------------------- A joined game ---------------------------- */

/**
 * A game joined on another PC (Phase 22a): the same scenes as the TV, the player's own character
 * beside them, a map the player can pan and zoom, and how the connection is doing.
 */
function JoinedGameApp() {
  const [view, setView] = useState<{ frame: PlayerFrame; you: PlayerSheet | null; controls: PlayerControlsView | null; shared: SharedView[] } | null>(null)
  const [status, setStatus] = useState<JoinStatus | null>(null)
  const [follow, setFollow] = useState(true)
  const [sheetOpen, setSheetOpen] = useState(true)
  const [sharedOpen, setSharedOpen] = useState(false)
  const [sharedId, setSharedId] = useState<string | null>(null)
  const [fresh, setFresh] = useState(false)
  const { act, toasts, dismiss } = useActions()

  useEffect(() => {
    let alive = true
    void window.api.join.current().then((v) => alive && v && setView(v))
    void window.api.join.status().then((s) => alive && setStatus(s))
    const offs = [window.api.join.onFrame(setView), window.api.join.onChanged(setStatus)]
    return () => {
      alive = false
      for (const off of offs) off()
    }
  }, [])

  useEffect(() => {
    document.title = status?.game ? `${status.game}${status.character ? ` — ${status.character}` : ''}` : 'RealmForge — Joined game'
  }, [status?.game, status?.character])

  const shared = view?.shared ?? null
  useNewShares(shared, (v) => {
    setFresh(true)
    setSharedId(v.id)
  })
  useEffect(() => {
    // What was open was unshared: show the first item left, or close.
    if (shared && sharedId && !shared.some((s) => s.id === sharedId)) setSharedId(shared[0]?.id ?? null)
    if (shared && shared.length === 0) setSharedOpen(false)
  }, [shared, sharedId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return
      const k = e.key.toLowerCase()
      if (k === 'c') setSheetOpen((o) => !o)
      if (k === 'f') setFollow(true)
      if (k === 's') {
        setSharedOpen((o) => !o)
        setFresh(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const frame = view?.frame ?? BLANK_FRAME
  const you = view?.you ?? null
  const controls = view?.controls ?? null
  const onMap = frame.scene.kind === 'map'
  const moveRule = ruleOf(controls, 'move')
  const waitTurn = !!controls?.moveOnTurn && !you?.myTurn
  const own =
    you?.token && controls
      ? {
          id: you.token.id,
          mapId: you.token.mapId,
          canMove: moveRule !== 'off' && !waitTurn,
          why: controls.takenOver ? 'The DM is handling your character.' : moveRule === 'off' ? null : waitTurn ? 'You can move your token on your turn.' : null,
          onMove: (x: number, y: number) => act({ kind: 'move', x, y }, 'Move')
        }
      : undefined
  const overlay = (
    <>
      <div className="absolute left-3 top-3 z-10 flex gap-2" onDoubleClick={(e) => e.stopPropagation()}>
        <button
          onClick={() => setSheetOpen((o) => !o)}
          className={cn('flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs backdrop-blur', sheetOpen ? 'border-primary/60 bg-primary/20 text-white' : 'border-white/10 bg-black/70 text-white/80 hover:text-white')}
          data-testid="sheet-toggle"
          title="Your character (C)"
        >
          <UserRound className="size-3.5" /> {you?.name ?? 'My character'}
        </button>
        <SharedButton
          count={shared?.length ?? 0}
          fresh={fresh && !sharedOpen}
          open={sharedOpen}
          onClick={() => {
            setSharedOpen((o) => !o)
            setFresh(false)
          }}
        />
        {onMap && !follow && (
          <button
            onClick={() => setFollow(true)}
            className="flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-black/70 px-3 py-1.5 text-xs text-white/80 backdrop-blur hover:text-white"
            data-testid="follow-table"
            title="Follow the table (F)"
          >
            <Crosshair className="size-3.5" /> Follow the table
          </button>
        )}
      </div>
      {sheetOpen && you && <SheetPanel sheet={you} controls={controls} act={act} onClose={() => setSheetOpen(false)} />}
      {sharedOpen && shared && shared.length > 0 && (
        <SharedPanel shared={shared} sheet={you} controls={controls} act={act} openId={sharedId ?? shared[0]?.id ?? null} setOpenId={setSharedId} onClose={() => setSharedOpen(false)} />
      )}
      {status?.paused && status.state === 'joined' && (
        <div className="absolute inset-x-0 top-14 z-10 flex justify-center">
          <span className="flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-black/80 px-4 py-1.5 text-sm text-amber-200" data-testid="join-paused">
            <Pause className="size-3.5" /> The DM paused the table
          </span>
        </div>
      )}
      <ActToasts toasts={toasts} dismiss={dismiss} />
      <ConnectionOverlay status={status} hasFrame={!!view} />
    </>
  )
  return (
    <AssetUrlContext.Provider value={remoteAssetUrl}>
      <TableView frame={frame} idle={false} map={{ follow, setFollow }} overlay={overlay} own={own} />
    </AssetUrlContext.Provider>
  )
}

function ConnectionOverlay({ status, hasFrame }: { status: JoinStatus | null; hasFrame: boolean }) {
  if (!status || status.state === 'joined') return null
  if (status.state === 'reconnecting' && hasFrame)
    return (
      <div className="absolute inset-x-0 top-14 z-20 flex justify-center">
        <span className="flex items-center gap-1.5 rounded-full border border-red-400/40 bg-black/85 px-4 py-1.5 text-sm text-red-200" data-testid="join-reconnecting">
          <WifiOff className="size-3.5" /> Lost the connection to the DM. Trying again…
        </span>
      </div>
    )
  const ended = status.state === 'ended' || status.state === 'idle'
  const text =
    status.state === 'waiting'
      ? 'Waiting for the DM to let you in…'
      : status.state === 'connecting'
        ? 'Connecting to the DM’s PC…'
        : status.state === 'reconnecting'
          ? 'Lost the connection to the DM. Trying again…'
          : status.message ?? 'Not connected.'
  return (
    <div className="absolute inset-0 z-20 grid place-items-center bg-black/80 p-8" data-testid="join-overlay" data-state={status.state}>
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        {!ended && <span className="size-3 animate-pulse rounded-full bg-primary" />}
        <p className="text-lg text-white/90">{text}</p>
        {ended && (
          <button onClick={() => void window.api.join.leave()} className="cursor-pointer rounded-md bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/20">
            Close this window
          </button>
        )}
      </div>
    </div>
  )
}

const ABILITY_ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n))
const mod = (score: number) => Math.floor((score - 10) / 2)

/** The player's own character: everything on their card, abilities, spells, slots and gear, and what they may change. */
function SheetPanel({
  sheet: s,
  controls,
  act,
  onClose
}: {
  sheet: PlayerSheet
  controls: PlayerControlsView | null
  act: ReturnType<typeof useActions>['act']
  onClose(): void
}) {
  const assetUrl = useAssetUrl()
  const pct = s.hp.max > 0 ? Math.max(0, Math.min(100, (s.hp.current / s.hp.max) * 100)) : 0
  const levels = [...new Set(s.spells.map((x) => x.level))].sort((a, b) => a - b)
  const coins = (['pp', 'gp', 'ep', 'sp', 'cp'] as const).filter((k) => (s.coins?.[k] ?? 0) > 0)
  return (
    <aside
      className="absolute bottom-3 left-3 top-14 z-10 flex w-80 flex-col overflow-hidden rounded-xl border border-white/10 bg-black/85 text-white shadow-2xl backdrop-blur"
      data-testid="own-sheet"
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <header className="flex items-center gap-3 border-b border-white/10 p-3">
        <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10 text-sm font-semibold">
          {s.portraitPath ? <img src={assetUrl(s.portraitPath)} alt="" className="size-full object-cover" /> : initials(s.name)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg font-semibold">{s.name}</p>
          <p className="truncate text-xs text-white/60">{[s.species, s.classes || `Level ${s.level}`].filter(Boolean).join(' · ')}</p>
        </div>
        <button onClick={onClose} className="cursor-pointer rounded p-1 text-white/60 hover:text-white" aria-label="Hide your character">
          <X className="size-4" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 text-sm">
        {controls?.takenOver && <TakenOverNote />}
        <section>
          <div className="flex items-baseline justify-between">
            <span className="text-xs uppercase tracking-wide text-white/50">Hit points</span>
            <span className="tabular-nums" data-testid="own-hp">
              {s.hp.current}/{s.hp.max}
              {s.hp.temp > 0 && <span className="text-sky-300"> +{s.hp.temp}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
            <div className={cn('h-full', pct <= 50 ? 'bg-red-500' : 'bg-emerald-500')} style={{ width: `${pct}%` }} />
          </div>
          {s.deathSaves && (
            <p className="mt-1 flex items-center gap-2 text-xs text-white/70">
              Death saves <Marks n={s.deathSaves.success} on="bg-emerald-400" /> <Marks n={s.deathSaves.fail} on="bg-red-500" />
              {s.deathSaves.stable && 'Stable'}
            </p>
          )}
          <HpControls rule={ruleOf(controls, 'hp')} act={act} />
          <DeathSaveButton sheet={s} rule={ruleOf(controls, 'deathSaves')} act={act} />
        </section>
        <section className="grid grid-cols-4 gap-1.5 text-center">
          {[
            ['AC', String(s.ac)],
            ['Speed', `${s.speed} ft`],
            ['Init', signed(s.initiativeBonus)],
            ['Perc.', String(s.passives.perception)]
          ].map(([k, v]) => (
            <div key={k} className="rounded-md bg-white/5 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-white/50">{k}</div>
              <div className="font-semibold tabular-nums">{v}</div>
            </div>
          ))}
        </section>
        <section className="grid grid-cols-6 gap-1 text-center">
          {ABILITY_ORDER.map((a) => (
            <div key={a} className="rounded-md bg-white/5 py-1">
              <div className="text-[10px] uppercase text-white/50">{a}</div>
              <div className="font-semibold tabular-nums">{s.abilities?.[a] ?? 10}</div>
              <div className="text-[11px] text-white/60">{signed(mod(s.abilities?.[a] ?? 10))}</div>
            </div>
          ))}
        </section>
        {(s.conditions.length > 0 || s.exhaustion > 0 || s.concentration || s.inspiration) && ruleOf(controls, 'conditions') === 'off' && (
          <section className="flex flex-wrap gap-1">
            {s.inspiration && <span className="rounded bg-primary/20 px-1.5 text-xs text-primary">Inspiration</span>}
            {s.concentration && <span className="rounded bg-violet-500/20 px-1.5 text-xs text-violet-200">Concentrating: {s.concentration}</span>}
            {s.exhaustion > 0 && <span className="rounded bg-amber-400/15 px-1.5 text-xs text-amber-200">Exhaustion {s.exhaustion}</span>}
            {s.conditions.map((c) => (
              <span key={c} className="rounded bg-amber-400/15 px-1.5 text-xs text-amber-200">
                {c}
              </span>
            ))}
          </section>
        )}
        {ruleOf(controls, 'conditions') !== 'off' && (
          <section className="flex flex-col gap-1">
            <div className="flex flex-wrap gap-1">
              {s.inspiration && <span className="rounded bg-primary/20 px-1.5 text-xs text-primary">Inspiration</span>}
              {s.concentration && <span className="rounded bg-violet-500/20 px-1.5 text-xs text-violet-200">Concentrating: {s.concentration}</span>}
              {s.exhaustion > 0 && <span className="rounded bg-amber-400/15 px-1.5 text-xs text-amber-200">Exhaustion {s.exhaustion}</span>}
            </div>
            <ConditionControls sheet={s} rule={ruleOf(controls, 'conditions')} act={act} />
          </section>
        )}
        {ruleOf(controls, 'inspiration') !== 'off' && (
          <section>
            <InspirationButton sheet={s} rule={ruleOf(controls, 'inspiration')} act={act} />
          </section>
        )}
        {(s.slots.length > 0 || s.pact) && (
          <section className="flex flex-col gap-1">
            <h4 className="text-xs uppercase tracking-wide text-white/50">Spell slots</h4>
            <SlotPips sheet={s} rule={ruleOf(controls, 'spells')} act={act} />
          </section>
        )}
        {s.spells.length > 0 && (
          <section className="flex flex-col gap-1">
            <h4 className="text-xs uppercase tracking-wide text-white/50">Spells</h4>
            {ruleOf(controls, 'spells') !== 'off' ? (
              <SpellList sheet={s} rule={ruleOf(controls, 'spells')} act={act} />
            ) : (
              levels.map((l) => (
                <p key={l} className="text-xs leading-relaxed">
                  <span className="text-white/50">{l === 0 ? 'Cantrips' : `Level ${l}`}: </span>
                  {s.spells
                    .filter((x) => x.level === l)
                    .map((x) => `${x.name}${x.concentration ? ' (C)' : ''}${l > 0 && !x.prepared ? ' (not prepared)' : ''}`)
                    .join(', ')}
                </p>
              ))
            )}
          </section>
        )}
        <DiceRoller rule={ruleOf(controls, 'rolls')} act={act} />
        {s.items.length > 0 && (
          <section className="flex flex-col gap-1">
            <h4 className="text-xs uppercase tracking-wide text-white/50">Carrying</h4>
            <ul className="text-xs">
              {s.items.map((it, i) => (
                <li key={i}>
                  {it.qty > 1 ? `${it.qty} × ` : ''}
                  {it.name}
                  {it.attuned && <span className="text-violet-300"> (attuned)</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {coins.length > 0 && (
          <p className="text-xs text-white/70">
            {coins.map((k) => `${s.coins[k]} ${k}`).join(' · ')}
          </p>
        )}
        {s.languages.length > 0 && <p className="text-xs text-white/60">Languages: {s.languages.join(', ')}</p>}
        {s.xp !== null && <p className="text-xs text-white/60">{s.xp.toLocaleString()} XP</p>}
      </div>
    </aside>
  )
}
