import { Dices, Eye, EyeOff, Globe2, Hexagon, Plus, Swords, Table2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { tableDice } from '../../lib/tables'
import { cn } from '../../lib/utils'
import { ZONE_COLORS } from '../../lib/zones'
import { useTables } from '../../stores/codexStores'
import { openEntityPage } from '../../stores/entityIndex'
import { useMaps } from '../../stores/mapStore'
import { useTableRolls } from '../../stores/tableRollStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect, Textarea } from '../ui/input'
import { Switch } from '../ui/switch'
import { MarkerTimeSection } from './MarkerTime'
import { ZoneResources } from './ZoneResources'

/** Details of a polygon encounter zone: name, color, linked random table, notes. */
export function ZoneDrawer({ zoneId }: { zoneId: string }) {
  // A version not in effect on the day isn't on the map, but its drawer still opens (from its versions list).
  const zone = useMaps((s) => s.zones.find((z) => z.id === zoneId) ?? s.zoneRows.find((z) => z.id === zoneId))
  const inSeries = useMaps((s) => !!zone && (!!zone.baseId || s.zoneRows.some((z) => z.baseId === zone.id)))
  const updateZone = useMaps((s) => s.updateZone)
  const deleteZone = useMaps((s) => s.deleteZone)
  const tables = useTables((s) => s.items)
  const createTable = useTables((s) => s.create)
  const roll = useTableRolls((s) => s.roll)
  const last = useTableRolls((s) => s.history.find((h) => h.tableId === zone?.randomTableId && h.source === zone?.name))
  const closeDrawer = useUi((s) => s.closeDrawer)
  const campaign = useActiveCampaign()
  const worldName = useWorld((s) => s.session?.world.name)
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (!zone) return null
  const set = (patch: Parameters<typeof updateZone>[1]) => updateZone(zone.id, patch)
  const table = tables.find((t) => t.id === zone.randomTableId)

  const newTable = async () => {
    const t = await createTable({ name: `${zone.name || 'Zone'} encounters`, folder: 'Encounters' })
    if (t) {
      updateZone(zone.id, { randomTableId: t.id }, true)
      openEntityPage({ kind: 'table', id: t.id })
    }
  }

  return (
    <SlideOverDrawer
      title={zone.name || 'Untitled zone'}
      icon={<Hexagon className="size-4" style={{ color: zone.color }} />}
      onClose={closeDrawer}
      footer={
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] text-muted-foreground">Changes save automatically</span>
          {confirmDelete ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button variant="destructive" size="sm" onClick={() => void deleteZone(zone.id)}>
                {inSeries ? 'Delete this version' : 'Delete zone'}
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
          <Label htmlFor="zone-name">Name</Label>
          <Input id="zone-name" value={zone.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Color</Label>
          <div className="flex gap-1.5">
            {ZONE_COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Color ${c}`}
                aria-pressed={zone.color === c}
                onClick={() => set({ color: c })}
                className={cn('size-7 cursor-pointer rounded-full border-2', zone.color === c ? 'border-foreground' : 'border-transparent')}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background/40 p-3">
          <Label htmlFor="zone-table" className="flex items-center gap-1.5">
            <Table2 className="size-3.5" /> Random encounter table
          </Label>
          <div className="flex gap-1.5">
            <NativeSelect id="zone-table" value={zone.randomTableId ?? ''} onChange={(e) => set({ randomTableId: e.target.value || null })} className="flex-1">
              <option value="">— None —</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.folder ? `${t.folder} / ` : ''}
                  {t.name}
                </option>
              ))}
            </NativeSelect>
            <Button variant="outline" size="icon" aria-label="New table for this zone" title="New table for this zone" onClick={() => void newTable()}>
              <Plus />
            </Button>
          </div>
          {table && (
            <>
              <div className="flex gap-1.5">
                <Button className="flex-1" onClick={() => roll(table.id, zone.name || 'Zone')} disabled={table.entries.length === 0}>
                  <Dices /> Roll {tableDice(table) || ''}
                </Button>
                <Button variant="secondary" onClick={() => openEntityPage({ kind: 'table', id: table.id })}>
                  Edit table
                </Button>
              </div>
              {last && (
                <p className="text-sm" aria-live="polite">
                  <span className="mr-1.5 rounded bg-card px-1.5 py-0.5 font-mono text-xs">{last.roll}</span>
                  {last.text}
                </p>
              )}
            </>
          )}
          <p className="text-[11px] text-muted-foreground">Roll when the party enters or travels through this area.</p>
        </div>

        <ZoneResources resources={zone.resources ?? []} onChange={(resources) => set({ resources })} />

        <div className="flex items-center justify-between rounded-lg border border-border bg-background/40 px-3 py-2.5">
          <div className="flex items-center gap-2 text-sm">
            {zone.playerVisible ? <Eye className="size-4 text-success" /> : <EyeOff className="size-4 text-muted-foreground" />}
            <div>
              <div>Visible to players</div>
              <div className="text-[11px] text-muted-foreground">
                {zone.playerVisible ? 'Shown in the Player View' : 'DM only: dashed outline, hidden from the Player View'}
              </div>
            </div>
          </div>
          <Switch checked={zone.playerVisible} onCheckedChange={(v) => set({ playerVisible: v })} aria-label="Visible to players" />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-background/40 px-3 py-2.5">
          <div className="flex items-center gap-2 text-sm">
            {zone.campaignId === null ? <Globe2 className="size-4 text-primary" /> : <Swords className="size-4 text-muted-foreground" />}
            <div>
              <div>Shared with every campaign</div>
              <div className="text-[11px] text-muted-foreground">
                {zone.campaignId === null ? `Part of ${worldName ?? 'the world'}` : `Only in ${campaign?.name ?? 'this campaign'} for now`}
              </div>
            </div>
          </div>
          <Switch
            checked={zone.campaignId === null}
            disabled={!campaign || inSeries}
            title={inSeries ? 'This zone has versions over time, so it keeps its scope' : campaign ? undefined : 'Open a campaign to keep a zone to it'}
            onCheckedChange={(shared) => set({ campaignId: shared ? null : (campaign?.id ?? null) })}
            aria-label="Shared with all campaigns"
          />
        </div>

        <MarkerTimeSection kind="zone" row={zone} />

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="zone-notes">Notes</Label>
          <Textarea id="zone-notes" value={zone.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Terrain, hazards, who patrols here…" className="min-h-32" />
        </div>

        <p className="text-[11px] text-muted-foreground">Drag the zone with the Select tool to move it. Redraw it with the Zone tool (Z) to change its shape.</p>
      </div>
    </SlideOverDrawer>
  )
}
