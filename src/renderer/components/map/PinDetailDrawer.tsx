import { Eye, EyeOff, Globe2, Map as MapIcon, Swords, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { PIN_CATEGORIES } from '@shared/domain'
import { PIN_META } from '../../lib/pins'
import { cn } from '../../lib/utils'
import { useMaps } from '../../stores/mapStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect, Textarea } from '../ui/input'
import { Switch } from '../ui/switch'

export function PinDetailDrawer({ pinId }: { pinId: string }) {
  const pin = useMaps((s) => s.pins.find((p) => p.id === pinId))
  const maps = useMaps((s) => s.maps)
  const updatePin = useMaps((s) => s.updatePin)
  const deletePin = useMaps((s) => s.deletePin)
  const selectMap = useMaps((s) => s.selectMap)
  const importDialog = useMaps((s) => s.importDialog)
  const closeDrawer = useUi((s) => s.closeDrawer)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const campaign = useActiveCampaign()
  const worldName = useWorld((s) => s.session?.world.name)

  if (!pin) return null
  const meta = PIN_META[pin.category]
  const set = (patch: Parameters<typeof updatePin>[1]) => updatePin(pin.id, patch)
  const linkable = maps.filter((m) => m.id !== pin.mapId)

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
                Delete pin
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 /> Delete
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
            onCheckedChange={(shared) => set({ campaignId: shared ? null : (campaign?.id ?? null) })}
            aria-label="Shared with all campaigns"
          />
        </div>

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
          <div className="flex gap-2">
            {pin.linkedMapId && (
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
          <p className="text-[11px] text-muted-foreground">Double-click a pin with a sub-map to drill into it.</p>
        </div>

        <p className="text-[11px] text-muted-foreground">
          Position {Math.round(pin.x)}, {Math.round(pin.y)} px
        </p>
      </div>
    </SlideOverDrawer>
  )
}
