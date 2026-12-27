import { ChevronDown, ChevronUp, Users } from 'lucide-react'
import type { MapRecord } from '@shared/domain'
import { floorLabel, floorShort } from '@shared/floors'
import { cn } from '../../lib/utils'
import { Tooltip } from '../ui/tooltip'

/**
 * Phase 24: a building's floors beside the map, highest at the top. A click shows that floor
 * with the same part of the building in view; Shift+click takes the party there too.
 * PageUp / PageDown step a floor (Shift moves the party with it).
 */
export function FloorStrip({
  floors,
  current,
  partyFloorId,
  canMoveParty,
  onGo,
  onMoveParty
}: {
  /** The building's floors, lowest first. */
  floors: MapRecord[]
  current: MapRecord
  partyFloorId: string | null
  canMoveParty: boolean
  onGo(floor: MapRecord, takeParty: boolean): void
  onMoveParty(): void
}) {
  const i = floors.findIndex((f) => f.id === current.id)
  const up = floors[i + 1]
  const down = i > 0 ? floors[i - 1] : undefined
  const top = [...floors].reverse()
  const partyElsewhere = canMoveParty && partyFloorId !== null && partyFloorId !== current.id
  const btn = 'grid h-7 w-9 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent'

  return (
    <div
      className="absolute right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-xl border border-border bg-card/90 p-1 shadow-xl backdrop-blur"
      data-testid="floor-strip"
      role="toolbar"
      aria-label="Floors"
    >
      <Tooltip content={up ? `Up to ${floorLabel(up)} (PageUp)` : 'Top floor'} side="left">
        <button className={btn} disabled={!up} aria-label="Go up a floor" onClick={(e) => up && onGo(up, e.shiftKey)}>
          <ChevronUp className="size-4" />
        </button>
      </Tooltip>
      {top.map((f) => {
        const active = f.id === current.id
        const party = f.id === partyFloorId
        return (
          <Tooltip key={f.id} content={`${floorLabel(f)} · ${f.name}${party ? ' · the party is here' : ''}${canMoveParty && !active ? ' (Shift+click takes the party)' : ''}`} side="left">
            <button
              className={cn(
                'relative grid h-7 w-9 cursor-pointer place-items-center rounded-md font-mono text-xs font-semibold',
                active ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
              aria-pressed={active}
              aria-label={`${floorLabel(f)}${party ? ', the party is here' : ''}`}
              data-testid={`floor-${f.floor}`}
              onClick={(e) => !active && onGo(f, e.shiftKey)}
            >
              {floorShort(f.floor ?? 0)}
              {party && <Users className="absolute -right-0.5 -top-0.5 size-3 text-primary" aria-hidden />}
            </button>
          </Tooltip>
        )
      })}
      <Tooltip content={down ? `Down to ${floorLabel(down)} (PageDown)` : 'Lowest floor'} side="left">
        <button className={btn} disabled={!down} aria-label="Go down a floor" onClick={(e) => down && onGo(down, e.shiftKey)}>
          <ChevronDown className="size-4" />
        </button>
      </Tooltip>
      {partyElsewhere && (
        <Tooltip content="Bring the party to this floor, at the same spot" side="left">
          <button className={cn(btn, 'text-primary')} aria-label="Bring the party to this floor" data-testid="floor-bring-party" onClick={onMoveParty}>
            <Users className="size-4" />
          </button>
        </Tooltip>
      )}
    </div>
  )
}
