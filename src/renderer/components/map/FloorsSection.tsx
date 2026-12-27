import { Building2, Crosshair, Crown, ImagePlus, LogOut } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { MapRecord } from '@shared/domain'
import { buildingFloors, buildingIdOf, defaultFloorName, floorShort, FLOOR_MAX, FLOOR_MIN, isMainFloor, normalizeFloor } from '@shared/floors'
import { cn } from '../../lib/utils'
import { useMaps } from '../../stores/mapStore'
import { usePastLock } from '../../stores/pastLock'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'
import { Tooltip } from '../ui/tooltip'

/** Maps that may join `main`'s building as a floor (Main refuses the rest anyway). */
function joinable(maps: MapRecord[], main: MapRecord): MapRecord[] {
  const building = buildingIdOf(main)
  const above = new Set<string>()
  for (let p = main.parentMapId; p && !above.has(p); p = maps.find((m) => m.id === p)?.parentMapId ?? null) above.add(p)
  return maps.filter(
    (m) =>
      m.id !== main.id &&
      !above.has(m.id) &&
      (building === null || buildingIdOf(m) !== building) &&
      !(isMainFloor(m) && maps.some((x) => x.floorOf === m.id))
  )
}

/**
 * Phase 24, in the Layers panel: the building's floors (names, numbers, the main floor,
 * lining a floor up, taking one out) and adding floors from new images or maps in the world.
 */
export function FloorsSection({ map }: { map: MapRecord }) {
  const { maps, updateMap, changeFloor, importFloors, startAligning, selectMap, floorBelow, setFloorBelow } = useMaps()
  const viewingPast = usePastLock((s) => !!s.view)
  const floors = buildingFloors(maps, map.id)
  const main = floors.find((f) => !f.floorOf) ?? map
  const numbers = floors.map((f) => f.floor ?? 0)
  const topFloor = numbers.length ? Math.max(...numbers) : 0
  const lowFloor = numbers.length ? Math.min(...numbers) : 0
  const candidates = useMemo(() => joinable(maps, main), [maps, main])
  const buildings = useMemo(() => maps.filter((m) => m.id !== map.id && (isMainFloor(m) || m.floor == null) && joinable(maps, m).some((x) => x.id === map.id)), [maps, map.id])
  const [pick, setPick] = useState('')
  const [joinTo, setJoinTo] = useState('')
  const below = floors.length > 0 && floors[0]!.id !== map.id

  if (floors.length === 0) {
    return (
      <div className="flex flex-col gap-1.5 border-t border-border pt-3" data-testid="floors-section">
        <Label>Floors</Label>
        <p className="text-[11px] text-muted-foreground">
          A building or dungeon with more than one level? Add the floor above or below: each floor is a map of its own, and this one becomes the
          ground floor.
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" className="flex-1" disabled={viewingPast} onClick={() => void importFloors(map.id, 1, 1)}>
            <ImagePlus /> Floor above…
          </Button>
          <Button size="sm" variant="secondary" className="flex-1" disabled={viewingPast} onClick={() => void importFloors(map.id, -1, -1)}>
            <ImagePlus /> Floor below…
          </Button>
        </div>
        {buildings.length > 0 && (
          <div className="flex gap-2">
            <NativeSelect aria-label="Building to join" value={joinTo} onChange={(e) => setJoinTo(e.target.value)} className="h-8 min-w-0 flex-1">
              <option value="">Make this a floor of…</option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
            <Button
              size="sm"
              variant="outline"
              disabled={!joinTo || viewingPast}
              onClick={() => {
                const others = buildingFloors(maps, joinTo).map((f) => f.floor ?? 0)
                void changeFloor(map.id, { op: 'join', mainId: joinTo, floor: others.length ? Math.max(...others) + 1 : 1 })
                setJoinTo('')
              }}
            >
              Join
            </Button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5 border-t border-border pt-3" data-testid="floors-section">
      <Label className="flex items-center gap-1.5">
        <Building2 className="size-3.5 text-primary" /> Floors of {main.name}
      </Label>
      <ul className="flex flex-col gap-1" data-testid="floor-list">
        {[...floors].reverse().map((f) => (
          <li key={f.id} className={cn('flex flex-col gap-0.5 rounded-md px-1 py-1', f.id === map.id && 'bg-primary/10')}>
            <div className="flex items-center gap-1">
              <Input
                key={`n-${f.id}-${f.floor}`}
                aria-label={`Floor number of ${f.name}`}
                title="Floor number: 0 is the ground floor, -1 the first basement"
                type="number"
                min={FLOOR_MIN}
                max={FLOOR_MAX}
                defaultValue={f.floor ?? 0}
                disabled={viewingPast}
                className="h-7 w-12 shrink-0 px-1 text-center font-mono text-xs"
                onBlur={(e) => {
                  const n = normalizeFloor(e.target.value)
                  if (n !== null && n !== f.floor) void changeFloor(f.id, { op: 'edit', floor: n })
                  else e.target.value = String(f.floor ?? 0)
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <Input
                key={`name-${f.id}`}
                aria-label={`Floor name of ${f.name}`}
                defaultValue={f.floorName}
                placeholder={defaultFloorName(f.floor ?? 0)}
                disabled={viewingPast}
                className="h-7 min-w-0 flex-1 px-1.5 text-xs"
                onBlur={(e) => e.target.value.trim() !== f.floorName && updateMap(f.id, { floorName: e.target.value.trim() })}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </div>
            <div className="flex items-center gap-1">
              <Tooltip content={f.id === map.id ? 'Showing' : `Open ${f.name}`}>
                <button
                  className="min-w-0 flex-1 cursor-pointer truncate text-left text-[11px] text-muted-foreground hover:text-primary"
                  onClick={() => f.id !== map.id && void selectMap(f.id)}
                >
                  {floorShort(f.floor ?? 0)} · {f.name}
                </button>
              </Tooltip>
              {f.floorOf ? (
                <>
                  <Tooltip content="Line this floor's image up on the main floor">
                    <button
                      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground disabled:opacity-40"
                      aria-label={`Line up ${f.name}`}
                      disabled={viewingPast}
                      onClick={() => void startAligning(f.id)}
                    >
                      <Crosshair className="size-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Make this the main floor: its box on the map above and the others line up on it">
                    <button
                      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground disabled:opacity-40"
                      aria-label={`Make ${f.name} the main floor`}
                      disabled={viewingPast}
                      onClick={() => void changeFloor(f.id, { op: 'main' })}
                    >
                      <Crown className="size-3.5" />
                    </button>
                  </Tooltip>
                </>
              ) : (
                <Tooltip content="The main floor: its box on the map above stands for the building">
                  <span className="grid size-6 shrink-0 place-items-center text-primary">
                    <Crown className="size-3.5" />
                  </span>
                </Tooltip>
              )}
              <Tooltip content="Take this map out of the building (it stays in the world)">
                <button
                  className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:text-destructive disabled:opacity-40"
                  aria-label={`Take ${f.name} out of the building`}
                  disabled={viewingPast}
                  onClick={() => void changeFloor(f.id, { op: 'leave' })}
                >
                  <LogOut className="size-3.5" />
                </button>
              </Tooltip>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" className="flex-1" disabled={viewingPast} onClick={() => void importFloors(main.id, topFloor + 1, 1)}>
          <ImagePlus /> Floor above…
        </Button>
        <Button size="sm" variant="secondary" className="flex-1" disabled={viewingPast} onClick={() => void importFloors(main.id, lowFloor - 1, -1)}>
          <ImagePlus /> Floor below…
        </Button>
      </div>
      {candidates.length > 0 && (
        <div className="flex gap-2">
          <NativeSelect aria-label="Map to add as a floor" value={pick} onChange={(e) => setPick(e.target.value)} className="h-8 min-w-0 flex-1">
            <option value="">Add a map in the world as a floor…</option>
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <Button
            size="sm"
            variant="outline"
            disabled={!pick || viewingPast}
            onClick={() => {
              void changeFloor(pick, { op: 'join', mainId: main.id, floor: topFloor + 1 })
              setPick('')
            }}
          >
            Add
          </Button>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="floor-below">Show the floor below</Label>
        <Switch id="floor-below" checked={floorBelow} onCheckedChange={setFloorBelow} disabled={!below} />
      </div>
      <p className="-mt-1 text-[11px] text-muted-foreground">
        PageUp / PageDown change floors with the same part of the building in view; Shift takes the party along. A pin that opens another floor works as
        stairs.
      </p>
    </div>
  )
}
