import { ExternalLink, Eye, EyeOff, Globe2, Map as MapIcon, Store, Swords, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MAP_LAYERS, PIN_CATEGORIES } from '@shared/domain'
import type { MapLayer, PinCategory, WikiType } from '@shared/domain'
import { layerIndex } from '@shared/mapLayers'
import { LAYER_LABEL } from '../../lib/mapLayers'
import type { EntityRef } from '@shared/richtext'
import { PIN_META } from '../../lib/pins'
import { useCreatures, useEncounters, useQuests, useWiki } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { EntityPicker } from '../codex/EntityPicker'
import { PartyKnows } from '../playerView/PartyKnows'
import { cn } from '../../lib/utils'
import { useMaps } from '../../stores/mapStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { MarkerTimeSection } from './MarkerTime'
import { floorDirection, floorLabel } from '@shared/floors'
import { isStairs, takeStairs } from '../../stores/floorActions'
import { usePastLock } from '../../stores/pastLock'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect, Textarea } from '../ui/input'
import { Switch } from '../ui/switch'

/** What "Create …" in the pin's link picker makes, based on the pin category. */
async function createForPin(category: PinCategory, name: string): Promise<EntityRef | null> {
  if (category === 'encounter') {
    const e = await useEncounters.getState().create({ name })
    return e ? { kind: 'encounter', id: e.id } : null
  }
  if (category === 'npc') {
    const c = await useCreatures.getState().create({ kind: 'npc', name })
    return c ? { kind: 'creature', id: c.id } : null
  }
  if (category === 'quest') {
    const q = await useQuests.getState().create({ title: name })
    return q ? { kind: 'quest', id: q.id } : null
  }
  const type: WikiType = category === 'shop' ? 'shop' : category === 'trap' ? 'lore' : 'location'
  const p = await useWiki.getState().create({ type, title: name })
  return p ? { kind: 'wiki', id: p.id } : null
}

const CREATE_LABEL: Record<PinCategory, string> = {
  location: 'location page',
  shop: 'shop page',
  npc: 'NPC',
  encounter: 'encounter',
  quest: 'quest',
  trap: 'lore page'
}

export function PinDetailDrawer({ pinId }: { pinId: string }) {
  // A version not in effect on the day isn't on the map, but its drawer still opens (from its versions list).
  const pin = useMaps((s) => s.pins.find((p) => p.id === pinId) ?? s.pinRows.find((p) => p.id === pinId))
  const inSeries = useMaps((s) => !!pin && (!!pin.baseId || s.pinRows.some((p) => p.baseId === pin.id)))
  const maps = useMaps((s) => s.maps)
  const updatePin = useMaps((s) => s.updatePin)
  const deletePin = useMaps((s) => s.deletePin)
  const selectMap = useMaps((s) => s.selectMap)
  const importDialog = useMaps((s) => s.importDialog)
  const closeDrawer = useUi((s) => s.closeDrawer)
  const openDrawer = useUi((s) => s.openDrawer)
  const wikiPages = useWiki((s) => s.items)
  const shopIds = useMemo(() => new Set(wikiPages.filter((p) => p.type === 'shop').map((p) => p.id)), [wikiPages])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const viewingPast = usePastLock((s) => !!s.view)
  const campaign = useActiveCampaign()
  const worldName = useWorld((s) => s.session?.world.name)

  if (!pin) return null
  const meta = PIN_META[pin.category]
  const set = (patch: Parameters<typeof updatePin>[1]) => updatePin(pin.id, patch)
  const linkable = maps.filter((m) => m.id !== pin.mapId)
  // A pin that opens another floor of its building is a stair, ladder or lift.
  const stairsTo = isStairs(maps, pin) ? maps.find((m) => m.id === pin.linkedMapId) : undefined
  const stairsFrom = stairsTo ? maps.find((m) => m.id === pin.mapId) : undefined
  const stairsWay = stairsTo && stairsFrom ? floorDirection(stairsFrom, stairsTo) : null
  const pinMap = maps.find((m) => m.id === pin.mapId)
  const layers = pinMap?.layer ? MAP_LAYERS.slice(layerIndex(pinMap.layer)) : []

  return (
    <SlideOverDrawer
      title={pin.title || 'Untitled pin'}
      icon={<meta.icon className="size-4" style={{ color: meta.color }} />}
      onClose={closeDrawer}
      footer={
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] text-muted-foreground">Changes save automatically</span>
          {confirmDelete ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button variant="destructive" size="sm" onClick={() => void deletePin(pin.id)}>
                {inSeries ? 'Delete this version' : 'Delete pin'}
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              title={inSeries ? 'Its neighbour’s dates close the gap; deleting the first version makes the next one first' : undefined}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 /> {inSeries ? 'Delete version' : 'Delete'}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pin-title">Title</Label>
          <Input id="pin-title" value={pin.title} onChange={(e) => set({ title: e.target.value })} autoFocus />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pin-entity">Linked entry</Label>
          <div className="flex gap-1.5">
            <div className="min-w-0 flex-1">
              <EntityPicker
                id="pin-entity"
                kinds={['wiki', 'creature', 'quest', 'encounter', 'table']}
                value={pin.entityKind && pin.entityId ? { kind: pin.entityKind, id: pin.entityId } : null}
                placeholder="Wiki page, NPC, quest, encounter or table…"
                onCreate={(name) => createForPin(pin.category, name)}
                createLabel={(n) => `New ${CREATE_LABEL[pin.category]} “${n}”`}
                onChange={(ref, entry) => {
                  const untitled = !pin.title.trim() || pin.title === 'New Pin'
                  set({
                    entityKind: ref?.kind ?? null,
                    entityId: ref?.id ?? null,
                    ...(ref && untitled && entry ? { title: entry.title } : {}),
                    // Quests and encounters are campaign content, so a pin marking one is too (unless it has versions).
                    ...((ref?.kind === 'quest' || ref?.kind === 'encounter') && !inSeries ? { campaignId: campaign?.id ?? null } : {})
                  })
                }}
              />
            </div>
            {pin.entityKind && pin.entityId && (
              <Button
                variant="secondary"
                size="icon"
                aria-label="Open linked entry"
                onClick={() => openEntity({ kind: pin.entityKind!, id: pin.entityId! })}
              >
                <ExternalLink />
              </Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">The entry lists this pin under “On the map”.</p>
          {pin.entityKind === 'wiki' && pin.entityId && shopIds.has(pin.entityId) && campaign && (
            <Button variant="secondary" size="sm" className="self-start" onClick={() => openDrawer({ kind: 'shop', shopId: pin.entityId! })}>
              <Store /> Open shop counter
            </Button>
          )}
          {(pin.entityKind === 'wiki' || pin.entityKind === 'creature') && pin.entityId && (
            <PartyKnows target={{ kind: pin.entityKind, id: pin.entityId }} person={pin.entityKind === 'creature'} />
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Category</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {PIN_CATEGORIES.map((c) => {
              const m = PIN_META[c]
              return (
                <button
                  key={c}
                  onClick={() => set({ category: c })}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs',
                    pin.category === c ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
                  )}
                >
                  <m.icon className="size-3.5 shrink-0" style={{ color: m.color }} />
                  <span className="truncate">{m.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-background/40 px-3 py-2.5">
          <div className="flex items-center gap-2 text-sm">
            {pin.playerVisible ? <Eye className="size-4 text-success" /> : <EyeOff className="size-4 text-muted-foreground" />}
            <div>
              <div>{pin.playerVisible ? 'Visible to players' : 'DM only'}</div>
              <div className="text-[11px] text-muted-foreground">Controls whether the pin shows in Player View</div>
            </div>
          </div>
          <Switch checked={pin.playerVisible} onCheckedChange={(v) => set({ playerVisible: v })} aria-label="Visible to players" />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-background/40 px-3 py-2.5">
          <div className="flex items-center gap-2 text-sm">
            {pin.campaignId === null ? <Globe2 className="size-4 text-primary" /> : <Swords className="size-4 text-muted-foreground" />}
            <div>
              <div>{pin.campaignId === null ? `Shared across ${worldName ?? 'the world'}` : `Only in ${campaign?.name ?? 'this campaign'}`}</div>
              <div className="text-[11px] text-muted-foreground">Shared pins appear in every campaign in this world</div>
            </div>
          </div>
          <Switch
            checked={pin.campaignId === null}
            disabled={!campaign || inSeries}
            title={inSeries ? 'This pin has versions over time, so it keeps its scope' : campaign ? undefined : 'Open a campaign to keep a pin to it'}
            onCheckedChange={(shared) => set({ campaignId: shared ? null : (campaign?.id ?? null) })}
            aria-label="Shared with all campaigns"
          />
        </div>

        <MarkerTimeSection kind="pin" row={pin} />

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pin-desc">Notes</Label>
          <Textarea
            id="pin-desc"
            value={pin.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="What's here? Read-aloud text, secrets, hooks…"
            className="min-h-40"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pin-link">Sub-map</Label>
          <NativeSelect
            id="pin-link"
            value={pin.linkedMapId ?? ''}
            onChange={(e) => set({ linkedMapId: e.target.value || null })}
          >
            <option value="">— None —</option>
            {linkable.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
          {stairsTo && stairsWay && (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background/40 p-2" data-testid="pin-stairs">
              <p className="text-[11px] text-muted-foreground">
                Stairs to {floorLabel(stairsTo)}: going {stairsWay} lands on a pin there that leads back here, else on the same spot.
              </p>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" className="flex-1" onClick={() => void takeStairs(pin, false)}>
                  Go {stairsWay} to {floorLabel(stairsTo)}
                </Button>
                {campaign && (
                  <Button size="sm" className="flex-1" disabled={viewingPast} onClick={() => void takeStairs(pin, true)}>
                    Take the party {stairsWay}
                  </Button>
                )}
              </div>
            </div>
          )}
          <div className="flex gap-2">
            {pin.linkedMapId && !stairsTo && (
              <Button variant="secondary" size="sm" className="flex-1" onClick={() => void selectMap(pin.linkedMapId!)}>
                <MapIcon /> Open sub-map
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={async () => {
                const before = new Set(useMaps.getState().maps.map((m) => m.id))
                // Import as a child of the current map, then link this pin to it.
                await importDialog(pin.mapId)
                const created = useMaps.getState().maps.find((m) => !before.has(m.id))
                if (created) {
                  // importDialog switched to the new map; link the pin back on its parent.
                  await window.api.pins.update(pin.id, { linkedMapId: created.id })
                }
              }}
            >
              Import new sub-map…
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">Double-click a pin with a sub-map to drill into it, or scroll in on it.</p>
        </div>

        {layers.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pin-layer">Shows at</Label>
            <NativeSelect
              id="pin-layer"
              value={pin.layer && layers.includes(pin.layer) ? pin.layer : (pin.layer ? layers[0] : '')}
              onChange={(e) => set({ layer: (e.target.value || null) as MapLayer | null })}
            >
              <option value="">Every zoom</option>
              {layers.map((l) => (
                <option key={l} value={l}>
                  {LAYER_LABEL[l]} zoom only
                </option>
              ))}
            </NativeSelect>
            <p className="text-[11px] text-muted-foreground">
              A marker on a layer shows only while the map is zoomed to that layer (Layers panel, L).
            </p>
          </div>
        )}

        <p className="text-[11px] text-muted-foreground">
          Position {Math.round(pin.x)}, {Math.round(pin.y)} px
        </p>
      </div>
    </SlideOverDrawer>
  )
}
