import { Clock, Crosshair, Footprints, MapPin, Plus, Route, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { TRACKER_MODES, type ScheduleStop, type TrackerMode, type TrackerRecord, type TrackerRoutine } from '@shared/domain'
import { clockTime, normalizeRoutine, PACES, parseClockTime, TRACKER_COLORS, TRACKER_MODE_META, trackerStatus } from '@shared/tracker'
import { cn } from '../../lib/utils'
import { useTrackers } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { advanceTime } from '../../stores/gameClock'
import { useMaps } from '../../stores/mapStore'
import { buildingFloors, floorLabel } from '@shared/floors'
import { trackerToFloor } from '../../stores/floorActions'
import { useNow, useTrackerRuntime } from '../../stores/trackerStore'
import { useUi } from '../../stores/uiStore'
import { DeleteButton, Field } from '../codex/common'
import { EntityPicker } from '../codex/EntityPicker'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'
import { Input, NativeSelect, Textarea } from '../ui/input'
import { Switch } from '../ui/switch'

/** Shows a tracker's map and opens its drawer there. */
export async function showTrackerOnMap(t: TrackerRecord) {
  const maps = useMaps.getState()
  if (maps.activeMapId !== t.mapId) await maps.selectMap(t.mapId)
  useUi.getState().setPage('maps')
  useUi.getState().openDrawer({ kind: 'tracker', trackerId: t.id })
}

function StopRow({ stop, onChange, onRemove, onHere }: { stop: ScheduleStop; onChange(s: ScheduleStop): void; onRemove(): void; onHere(): void }) {
  const [time, setTime] = useState(clockTime(stop.minute))
  return (
    <div className="flex items-center gap-1.5">
      <Input
        aria-label="Stop time"
        value={time}
        onChange={(e) => setTime(e.target.value)}
        onBlur={() => {
          const m = parseClockTime(time)
          if (m === null) setTime(clockTime(stop.minute))
          else {
            setTime(clockTime(m))
            onChange({ ...stop, minute: m })
          }
        }}
        className="w-16 tabular-nums"
      />
      <Input aria-label="Stop name" placeholder="Where (e.g. Tavern)" value={stop.label} onChange={(e) => onChange({ ...stop, label: e.target.value })} className="flex-1" />
      <Button size="icon-sm" variant="ghost" title="Move this stop to where the token is" aria-label="Move stop to the token" onClick={onHere}>
        <Crosshair />
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="Remove stop" onClick={onRemove}>
        <Trash2 />
      </Button>
    </div>
  )
}

export function TrackerDrawer({ trackerId }: { trackerId: string }) {
  const t = useTrackers((s) => s.items.find((x) => x.id === trackerId))
  const update = useTrackers((s) => s.update)
  const remove = useTrackers((s) => s.remove)
  const closeDrawer = useUi((s) => s.closeDrawer)
  const maps = useMaps((s) => s.maps)
  const activeMapId = useMaps((s) => s.activeMapId)
  const zones = useMaps((s) => s.zones)
  const zoneRows = useMaps((s) => s.zoneRows)
  const pins = useMaps((s) => s.pins)
  const fleeing = useTrackerRuntime((s) => s.fleeing)
  const now = useNow()

  if (!t) {
    return (
      <SlideOverDrawer title="Token" onClose={closeDrawer}>
        <p className="text-sm text-muted-foreground">This token no longer exists.</p>
      </SlideOverDrawer>
    )
  }
  const r = normalizeRoutine(t.routine)
  const set = (patch: Parameters<typeof update>[1]) => update(t.id, patch)
  const setRoutine = (patch: Partial<TrackerRoutine>) => set({ routine: { ...r, ...patch } })
  const onThisMap = activeMapId === t.mapId
  const mapName = maps.find((m) => m.id === t.mapId)?.name ?? 'Unknown map'
  const floors = buildingFloors(maps, t.mapId)
  const here = { x: t.x, y: t.y }

  return (
    <SlideOverDrawer
      title={t.name}
      icon={<Footprints className="size-4" style={{ color: t.color }} />}
      onClose={closeDrawer}
      footer={
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] text-muted-foreground">Changes save automatically</span>
          <DeleteButton
            label="Delete token"
            onConfirm={async () => {
              if (await remove(t.id)) closeDrawer()
            }}
          />
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className={cn('rounded-lg border px-3 py-2 text-xs', fleeing.includes(t.id) ? 'border-destructive/60 text-destructive' : 'border-border text-muted-foreground')}>
          {fleeing.includes(t.id) ? 'Bloodied: running from the party' : trackerStatus(t, now)}
          <span className="ml-1 text-muted-foreground">· {mapName}</span>
          {!onThisMap && (
            <button className="ml-2 cursor-pointer text-primary hover:underline" onClick={() => void showTrackerOnMap(t)}>
              Show on map
            </button>
          )}
        </div>

        {floors.length > 1 && (
          <Field label="Floor" htmlFor="tracker-floor">
            <NativeSelect id="tracker-floor" value={t.mapId} onChange={(e) => trackerToFloor(t.id, e.target.value)}>
              {[...floors].reverse().map((f) => (
                <option key={f.id} value={f.id}>
                  {floorLabel(f)} · {f.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}

        <Field label="Name (DM only)" htmlFor="tracker-name">
          <Input id="tracker-name" value={t.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>

        <div className="flex flex-col gap-2 rounded-lg border border-border bg-background/40 p-2.5">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={t.playerVisible} onCheckedChange={(v) => set({ playerVisible: v })} aria-label="Visible to players" />
            Visible to players
          </label>
          {t.playerVisible && (
            <Input
              aria-label="Label players see"
              placeholder="Label players see (empty = no label)"
              value={t.playerLabel}
              onChange={(e) => set({ playerLabel: e.target.value })}
            />
          )}
          <p className="text-[11px] text-muted-foreground">Players only see it outside the fog.</p>
        </div>

        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Token colour">
          {TRACKER_COLORS.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={t.color === c}
              aria-label={`Colour ${c}`}
              onClick={() => set({ color: c })}
              className={cn('size-6 cursor-pointer rounded-full border-2', t.color === c ? 'border-foreground' : 'border-transparent')}
              style={{ background: c }}
            />
          ))}
        </div>

        <Field label="NPC or monster entry">
          <EntityPicker
            kinds={['creature']}
            value={t.creatureId ? { kind: 'creature', id: t.creatureId } : null}
            onChange={(ref, entry) => set({ creatureId: ref?.id ?? null, ...(ref && entry && /^Token \d+$/.test(t.name) ? { name: entry.title } : {}) })}
            placeholder="Link an NPC or monster…"
          />
          {t.creatureId && (
            <button className="self-start text-xs text-primary hover:underline" onClick={() => openEntity({ kind: 'creature', id: t.creatureId! })}>
              Open stat block
            </button>
          )}
        </Field>

        <Field label="Routine" htmlFor="tracker-mode">
          <NativeSelect id="tracker-mode" value={t.mode} onChange={(e) => set({ mode: e.target.value as TrackerMode })}>
            {TRACKER_MODES.map((m) => (
              <option key={m} value={m}>
                {TRACKER_MODE_META[m].label}
              </option>
            ))}
          </NativeSelect>
          <p className="text-[11px] text-muted-foreground">{TRACKER_MODE_META[t.mode].hint}</p>
        </Field>

        {t.mode === 'patrol' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={!onThisMap}
                title={onThisMap ? undefined : 'Open this token’s map first'}
                onClick={() => {
                  useUi.getState().setPage('maps')
                  useMaps.getState().editPath(t.id)
                }}
              >
                <Route /> {r.path.length ? 'Add waypoints' : 'Draw path'}
              </Button>
              {r.path.length > 0 && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => setRoutine({ path: r.path.slice(0, -1) })}>
                    <Undo2 /> Last point
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => set({ routine: { ...r, path: [] }, progress: 0 })}>
                    Clear
                  </Button>
                </>
              )}
            </div>
            <NativeSelect aria-label="Patrol style" value={r.loop ? 'loop' : 'pingpong'} onChange={(e) => setRoutine({ loop: e.target.value === 'loop' })}>
              <option value="loop">Loop (back to the first waypoint)</option>
              <option value="pingpong">Back and forth</option>
            </NativeSelect>
            <p className="text-[11px] text-muted-foreground">{r.path.length} waypoints</p>
          </div>
        )}

        {t.mode === 'schedule' && (
          <div className="flex flex-col gap-2">
            {r.schedule.length === 0 && <p className="text-xs text-muted-foreground">Drag the token where it spends part of the day, then add a stop.</p>}
            {[...r.schedule]
              .sort((a, b) => a.minute - b.minute)
              .map((s) => (
                <StopRow
                  key={s.id}
                  stop={s}
                  onChange={(next) => setRoutine({ schedule: r.schedule.map((x) => (x.id === s.id ? next : x)) })}
                  onRemove={() => setRoutine({ schedule: r.schedule.filter((x) => x.id !== s.id) })}
                  onHere={() => setRoutine({ schedule: r.schedule.map((x) => (x.id === s.id ? { ...x, ...here } : x)) })}
                />
              ))}
            <Button
              size="sm"
              variant="secondary"
              className="self-start"
              onClick={() =>
                setRoutine({
                  schedule: [...r.schedule, { id: crypto.randomUUID(), minute: now === null ? 480 : Math.floor((now % 1440) / 60) * 60, ...here, label: '' }]
                })
              }
            >
              <Plus /> Add stop at the token
            </Button>
          </div>
        )}

        {(t.mode === 'guard' || t.mode === 'wander') && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => setRoutine({ anchor: here })}>
                <Crosshair /> {t.mode === 'guard' ? 'Guard this spot' : 'Wander around this spot'}
              </Button>
              {onThisMap && pins.length > 0 && (
                <NativeSelect
                  aria-label="Use a pin as the post"
                  value=""
                  onChange={(e) => {
                    const p = pins.find((x) => x.id === e.target.value)
                    if (p) setRoutine({ anchor: { x: p.x, y: p.y } })
                  }}
                  className="flex-1"
                >
                  <option value="">At a pin…</option>
                  {pins.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title || 'Untitled pin'}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </div>
            {r.anchor ? (
              <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <MapPin className="size-3" /> Post set
                <button className="ml-1 cursor-pointer text-primary hover:underline" onClick={() => setRoutine({ anchor: null })}>
                  clear
                </button>
              </p>
            ) : (
              t.mode === 'guard' && <p className="text-[11px] text-muted-foreground">No post yet: it stays where it is.</p>
            )}
            {t.mode === 'wander' && (
              <>
                {onThisMap && zones.length > 0 && (
                  // A routine names a zone's series: it follows whichever version is on the map (Phase 23).
                  <NativeSelect
                    aria-label="Wander inside a zone"
                    value={r.zoneId ? (zoneRows.find((z) => z.id === r.zoneId)?.baseId ?? r.zoneId) : ''}
                    onChange={(e) => setRoutine({ zoneId: e.target.value || null })}
                  >
                    <option value="">Around its post (radius)</option>
                    {zones.map((z) => (
                      <option key={z.id} value={z.baseId ?? z.id}>
                        Inside {z.name || 'zone'}
                      </option>
                    ))}
                  </NativeSelect>
                )}
                {!r.zoneId && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Radius
                    <Input type="number" min={0} aria-label="Wander radius in feet" value={r.wanderRadius} onChange={(e) => setRoutine({ wanderRadius: Math.max(0, Number(e.target.value) || 0) })} className="w-20" />
                    ft
                  </label>
                )}
              </>
            )}
          </div>
        )}

        {t.mode === 'follow' && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Stay within
            <Input type="number" min={0} aria-label="Follow distance in feet" value={r.followDistance} onChange={(e) => setRoutine({ followDistance: Math.max(0, Number(e.target.value) || 0) })} className="w-20" />
            ft of the party token
          </label>
        )}

        {t.mode !== 'idle' && (
          <Field label="Speed">
            <div className="flex flex-wrap items-center gap-1.5">
              {PACES.map((p) => (
                <Button key={p.id} size="sm" variant={t.speed === p.speed ? 'secondary' : 'ghost'} onClick={() => set({ speed: p.speed })}>
                  {p.label}
                </Button>
              ))}
              <Input type="number" min={0} aria-label="Speed in feet per minute" value={t.speed} onChange={(e) => set({ speed: Math.max(0, Number(e.target.value) || 0) })} className="w-20" />
              <span className="text-xs text-muted-foreground">ft/min</span>
            </div>
          </Field>
        )}

        <label className="flex items-center gap-2 text-sm">
          <Switch checked={r.fleeBloodied} onCheckedChange={(v) => setRoutine({ fleeBloodied: v })} aria-label="Flee when Bloodied" />
          Flee when Bloodied in combat
        </label>
        {r.fleeBloodied && !t.creatureId && <p className="-mt-2 text-[11px] text-muted-foreground">Link its NPC or monster entry so combat can tell when it’s Bloodied.</p>}

        <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background/40 p-2.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock className="size-3.5" /> Tokens move when the in-game clock advances.
          </div>
          <div className="flex gap-1.5">
            {[
              [10, '+10 min'],
              [60, '+1 hour'],
              [480, '+8 hours']
            ].map(([m, label]) => (
              <Button key={label} size="sm" variant="ghost" onClick={() => advanceTime(m as number)}>
                {label}
              </Button>
            ))}
          </div>
        </div>

        <Field label="Notes (DM only)" htmlFor="tracker-notes">
          <Textarea id="tracker-notes" value={t.notes} onChange={(e) => set({ notes: e.target.value })} rows={3} />
        </Field>
      </div>
    </SlideOverDrawer>
  )
}
