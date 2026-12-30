import { ClipboardList, FileText, Film, Image, Link2, Map as MapIcon, Maximize, MonitorPlay, MonitorX, Plus, Square, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import type { HandoutRecord, HandoutSourceKind } from '@shared/domain'
import { assetUrl } from '@preload/types'
import type { PlayerSceneMode } from '../../lib/playerFrame'
import { PARTY_LIGHTS } from '../../lib/vision'
import { cn, errorMessage } from '../../lib/utils'
import { useHandouts } from '../../stores/codexStores'
import { openEntity, useEntityTitle } from '../../stores/entityIndex'
import { useMaps } from '../../stores/mapStore'
import { usePlayerView } from '../../stores/playerViewStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect, Textarea } from '../ui/input'
import { Switch } from '../ui/switch'
import { ShareWithPlayers } from '../players/ShareWithPlayers'
import { BoardControls, PartyBarToggle } from './BoardControls'

const MODES: { id: PlayerSceneMode; label: string; icon: typeof MapIcon }[] = [
  { id: 'map', label: 'Map', icon: MapIcon },
  { id: 'board', label: 'Board', icon: ClipboardList },
  { id: 'handout', label: 'Handout', icon: FileText },
  { id: 'blank', label: 'Blank', icon: Square }
]

/** DM controls for the second window: what players see, plus the handout library. */
export function PlayerViewDrawer() {
  const closeDrawer = useUi((s) => s.closeDrawer)
  const toast = useUi((s) => s.toast)
  const open = usePlayerView((s) => s.open)
  const settings = usePlayerView((s) => s.settings)
  const { setSettings, showHandout } = usePlayerView.getState()
  const maps = useMaps((s) => s.maps)
  const handouts = useHandouts((s) => s.items)
  const [dragOver, setDragOver] = useState(false)

  const addFile = async (kind: 'image' | 'video') => {
    const h = await useHandouts.getState().create({ title: kind === 'video' ? 'New clip' : 'New handout', kind })
    if (!h) return
    try {
      const updated = await window.api.handouts.chooseImage(h.id)
      if (updated) useHandouts.getState().upsert(updated)
      else await useHandouts.getState().remove(h.id)
    } catch (err) {
      toast(errorMessage(err), 'error')
      await useHandouts.getState().remove(h.id)
    }
  }

  const addText = async () => {
    const h = await useHandouts.getState().create({ title: 'New letter', kind: 'text' })
    if (h) useHandouts.getState().select(h.id)
  }

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const paths = Array.from(e.dataTransfer.files)
      .map((f) => window.api.app.pathForFile(f))
      .filter(Boolean)
    if (paths.length === 0) return
    try {
      const created = await window.api.handouts.importPaths(paths)
      for (const h of created) useHandouts.getState().upsert(h)
      toast(`Added ${created.length} handout${created.length === 1 ? '' : 's'}`, 'success')
    } catch (err) {
      toast(errorMessage(err), 'error')
    }
  }

  return (
    <SlideOverDrawer title="Player View" icon={<MonitorPlay className="size-4 text-primary" />} onClose={closeDrawer}>
      <div className="flex flex-col gap-5" data-testid="player-view-drawer">
        <section className="flex items-center gap-2">
          <span className={cn('size-2 rounded-full', open ? 'bg-emerald-400' : 'bg-muted-foreground/50')} />
          <span className="flex-1 text-sm">{open ? 'Window open' : 'Window closed'}</span>
          {open ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => void window.api.playerView.toggleFullscreen()}>
                <Maximize /> Full screen
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void window.api.playerView.close()}>
                <MonitorX /> Close
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => void window.api.playerView.open()}>
              <MonitorPlay /> Open window
            </Button>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Showing</h3>
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-background/60 p-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => setSettings({ mode: m.id })}
                aria-pressed={settings.mode === m.id}
                className={cn(
                  'flex cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium',
                  settings.mode === m.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <m.icon className="size-3.5" /> {m.label}
              </button>
            ))}
          </div>

          {settings.mode === 'map' && (
            <>
              <NativeSelect
                aria-label="Map shown to players"
                value={settings.mapId ?? ''}
                onChange={(e) => setSettings({ mapId: e.target.value || null })}
              >
                <option value="">Follow my active map</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
              {settings.mapId && maps.some((m) => m.id === settings.mapId && m.floor != null) && (
                <p className="text-xs text-muted-foreground">A floor of a building: players see the floor the party is on.</p>
              )}
              <Toggle id="pv-follow" label="Match my zoom and pan" checked={settings.followView} onChange={(v) => setSettings({ followView: v })} />
              <Toggle
                id="pv-floor-name"
                label="Show the floor's name"
                checked={!!settings.showFloorName}
                onChange={(v) => setSettings({ showFloorName: v })}
              />
              <Toggle id="pv-labels" label="Show pin names" checked={settings.showPinLabels} onChange={(v) => setSettings({ showPinLabels: v })} />
              <Toggle
                id="pv-animate"
                label="Animate maps"
                checked={settings.animateMaps !== false}
                onChange={(v) => setSettings({ animateMaps: v })}
              />
              <p className="text-xs text-muted-foreground">
                Players see pins marked visible that are outside the fog, the party token and revealed areas only.
              </p>
            </>
          )}
          {settings.mode === 'board' && <BoardControls />}
          {settings.mode === 'blank' && (
            <Input
              placeholder="Title card, e.g. “Session 12 — The Sunless Citadel”"
              aria-label="Title card"
              value={settings.blankMessage}
              onChange={(e) => setSettings({ blankMessage: e.target.value })}
            />
          )}
          <PartyBarToggle />
          <Toggle id="pv-init" label="Show initiative during combat" checked={settings.showInitiative} onChange={(v) => setSettings({ showInitiative: v })} />
          <Toggle id="pv-clock" label="Show date and time" checked={settings.showClock} onChange={(v) => setSettings({ showClock: v })} />
        </section>

        <BattleMapSettings />

        <section
          className={cn('flex flex-col gap-2 rounded-lg', dragOver && 'outline-2 outline-dashed outline-primary')}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => void onDrop(e)}
        >
          <div className="flex items-center gap-1">
            <h3 className="flex-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Handouts</h3>
            <Button size="sm" variant="ghost" onClick={() => void addFile('image')}>
              <Upload /> Image
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void addFile('video')} title="A short MP4 or WebM clip (up to 60 MB)">
              <Film /> Clip
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void addText()}>
              <Plus /> Text
            </Button>
          </div>
          {handouts.length === 0 && (
            <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Drop images or short clips (MP4, WebM) here, or add a letter, riddle or rumour as text.
            </p>
          )}
          {handouts.map((h) => (
            <HandoutRow
              key={h.id}
              handout={h}
              showing={settings.mode === 'handout' && settings.handoutId === h.id}
              onShow={() => showHandout(h.id)}
            />
          ))}
        </section>
      </div>
    </SlideOverDrawer>
  )
}

const VISION_FT = [30, 60, 90, 120]
const FOLLOW_SQUARES = [8, 12, 16, 24, 32]

/** How a fight looks on the table screen: tokens, the initiative strip, following the turn and the party's vision. */
function BattleMapSettings() {
  const settings = usePlayerView((s) => s.settings)
  const setSettings = usePlayerView((s) => s.setSettings)
  const visionMode = settings.visionFt === null ? 'off' : settings.visionMode === 'sight' ? 'sight' : 'radius'
  return (
    <section className="flex flex-col gap-3" data-testid="pv-battle">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Battle map</h3>
      <Toggle id="pv-tokens" label="Show combat tokens" checked={settings.showTokens} onChange={(v) => setSettings({ showTokens: v })} />
      <Toggle id="pv-follow-turn" label="Pan to whoever’s turn it is" checked={settings.followTurn} onChange={(v) => setSettings({ followTurn: v })} />
      {settings.followTurn && !settings.followView && (
        <label className="flex items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">Squares across the screen</span>
          <NativeSelect className="h-8 w-24" value={String(settings.followSquares)} onChange={(e) => setSettings({ followSquares: Number(e.target.value) })} aria-label="Squares across the screen">
            {FOLLOW_SQUARES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </NativeSelect>
        </label>
      )}
      <label className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Party vision through fog</span>
        <NativeSelect
          className="h-8 w-40"
          value={visionMode}
          onChange={(e) => {
            const mode = e.target.value
            if (mode === 'off') setSettings({ visionFt: null })
            else setSettings({ visionMode: mode === 'sight' ? 'sight' : 'radius', visionFt: settings.visionFt ?? 60 })
          }}
          aria-label="Party vision through fog"
          data-testid="pv-vision-mode"
        >
          <option value="off">Off</option>
          <option value="radius">Within a distance</option>
          <option value="sight">What they can see</option>
        </NativeSelect>
      </label>
      {visionMode !== 'off' && (
        <>
          <label className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">{visionMode === 'sight' ? 'Distance on maps without walls' : 'How far they see'}</span>
            <NativeSelect
              className="h-8 w-24"
              value={String(settings.visionFt)}
              onChange={(e) => setSettings({ visionFt: Number(e.target.value) })}
              aria-label="How far the party sees"
            >
              {VISION_FT.map((n) => (
                <option key={n} value={n}>
                  {n} ft
                </option>
              ))}
            </NativeSelect>
          </label>
          {visionMode === 'sight' && (
            <>
              <label className="flex items-center justify-between gap-2 text-sm">
                <span className="text-muted-foreground">The party carries</span>
                <NativeSelect
                  className="h-8 w-40"
                  value={String(settings.partyLightFt ?? 0)}
                  onChange={(e) => setSettings({ partyLightFt: Number(e.target.value) })}
                  aria-label="The party carries"
                >
                  {PARTY_LIGHTS.map((l) => (
                    <option key={l.id} value={l.ft}>
                      {l.label}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Walls and closed doors stop sight; in the dark the party sees as far as their light or darkvision, and into lit places.
              </p>
              <Toggle id="pv-vision-dim" label="Dim what they can’t see now" checked={!!settings.dimUnseen} onChange={(v) => setSettings({ dimUnseen: v })} />
            </>
          )}
          <Toggle id="pv-vision-keep" label="Keep what they saw revealed" checked={settings.visionKeep} onChange={(v) => setSettings({ visionKeep: v })} />
          <Toggle
            id="pv-vision-hide"
            label="Hide creatures out of sight"
            checked={settings.hideUnseen !== false}
            onChange={(v) => setSettings({ hideUnseen: v })}
          />
        </>
      )}
      {settings.showInitiative && (
        <>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">Initiative strip</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-background/60 p-1">
              {(['side', 'bottom'] as const).map((at) => (
                <button
                  key={at}
                  onClick={() => setSettings({ initiativeAt: at })}
                  aria-pressed={settings.initiativeAt === at}
                  className={cn(
                    'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium',
                    settings.initiativeAt === at ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {at === 'side' ? 'Side' : 'Bottom'}
                </button>
              ))}
            </div>
          </div>
          <Toggle id="pv-init-large" label="Large text (TV across the room)" checked={settings.initiativeLarge} onChange={(v) => setSettings({ initiativeLarge: v })} />
        </>
      )}
      <p className="text-xs text-muted-foreground">
        Set a fight out from the combat tracker. Players see tokens outside the fog (their own always) with the names you give them and health words, never HP.
        Vision reveals fog around the party token and the PCs’ tokens.
      </p>
    </section>
  )
}

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

function HandoutRow({ handout: h, showing, onShow }: { handout: HandoutRecord; showing: boolean; onShow(): void }) {
  const selectedId = useHandouts((s) => s.selectedId)
  const { update, remove, select } = useHandouts.getState()
  const campaign = useActiveCampaign()
  const expanded = selectedId === h.id
  return (
    <div className={cn('rounded-lg border bg-background/40', showing ? 'border-primary' : 'border-border')} data-testid="handout-row">
      <div className="flex items-center gap-2 p-2">
        <button
          className="grid size-10 shrink-0 cursor-pointer place-items-center overflow-hidden rounded bg-card"
          onClick={() => select(expanded ? null : h.id)}
          aria-label={`Edit ${h.title}`}
        >
          {h.kind === 'image' && h.imagePath ? (
            <img src={assetUrl(h.imagePath)} alt="" className="size-full object-cover" />
          ) : h.kind === 'image' ? (
            <Image className="size-4 text-muted-foreground" />
          ) : h.kind === 'video' ? (
            <Film className="size-4 text-muted-foreground" />
          ) : (
            <FileText className="size-4 text-muted-foreground" />
          )}
        </button>
        <button className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => select(expanded ? null : h.id)}>
          <span className="block truncate text-sm">{h.title}</span>
          <span className="block text-[11px] text-muted-foreground">
            {h.kind === 'image' ? 'Image' : h.kind === 'video' ? 'Clip' : 'Text'} · {h.campaignId ? 'This campaign' : 'Whole world'}
          </span>
        </button>
        {campaign && (h.kind === 'text' || h.imagePath) && <ShareWithPlayers kind="handout" refId={h.id} size="icon-sm" />}
        <Button size="sm" variant={showing ? 'default' : 'secondary'} onClick={onShow} disabled={h.kind !== 'text' && !h.imagePath}>
          {showing ? 'Showing' : 'Show'}
        </Button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 border-t border-border p-2">
          <Input aria-label="Handout title" value={h.title} onChange={(e) => update(h.id, { title: e.target.value })} />
          {h.kind === 'text' ? (
            <Textarea
              aria-label="Handout text"
              rows={6}
              value={h.text}
              placeholder="What the players read…"
              onChange={(e) => update(h.id, { text: e.target.value })}
            />
          ) : (
            <Textarea
              aria-label="Caption"
              rows={2}
              value={h.text}
              placeholder={h.kind === 'video' ? 'Caption under the clip (optional)' : 'Caption under the image (optional)'}
              onChange={(e) => update(h.id, { text: e.target.value })}
            />
          )}
          {h.entityKind && h.entityId && <HandoutSource kind={h.entityKind} id={h.entityId} />}
          <Textarea
            aria-label="DM notes"
            rows={2}
            value={h.notes}
            placeholder="DM notes (never shown to players)"
            onChange={(e) => update(h.id, { notes: e.target.value })}
          />
          <div className="flex items-center gap-2">
            <Label htmlFor={`scope-${h.id}`} className="flex-1">
              Only in this campaign
            </Label>
            <Switch
              id={`scope-${h.id}`}
              checked={h.campaignId !== null}
              onCheckedChange={(v) => update(h.id, { campaignId: v ? (campaign?.id ?? null) : null }, true)}
            />
          </div>
          <div className="flex justify-end gap-1">
            {h.kind === 'video' && h.imagePath && (
              <video src={assetUrl(h.imagePath)} controls muted className="mr-auto max-h-28 rounded" aria-label="Clip preview" />
            )}
            {h.kind !== 'text' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void window.api.handouts.chooseImage(h.id).then((u) => u && useHandouts.getState().upsert(u))
                }
              >
                <Upload /> {h.kind === 'video' ? 'Replace clip' : 'Replace image'}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(h.id)}>
              <Trash2 /> Delete
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** The wiki page or NPC a handout was made from. */
function HandoutSource({ kind, id }: { kind: HandoutSourceKind; id: string }) {
  const title = useEntityTitle({ kind, id })
  if (!title) return null
  return (
    <button
      className="flex cursor-pointer items-center gap-1 self-start text-[11px] text-muted-foreground hover:text-foreground"
      onClick={() => openEntity({ kind, id })}
    >
      <Link2 className="size-3" /> From {title}
    </button>
  )
}
