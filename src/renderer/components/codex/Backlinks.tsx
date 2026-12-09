import { Link2, MapPin } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { PinLocation } from '@shared/domain'
import type { EntityRef } from '@shared/richtext'
import { PIN_META } from '../../lib/pins'
import { findEntity, openEntity, useEntities } from '../../stores/entityIndex'
import { useMaps } from '../../stores/mapStore'
import { useUi } from '../../stores/uiStore'

/** Jumps to the map page, opens the pin's map and its drawer. */
export async function goToPin(loc: PinLocation): Promise<void> {
  const ui = useUi.getState()
  ui.setPage('maps')
  await useMaps.getState().selectMap(loc.pin.mapId)
  ui.openDrawer({ kind: 'pin', pinId: loc.pin.id })
}

/** "Linked from" (backlinks) and "On the map" (pins) for an entity. */
export function Backlinks({ entity, refreshKey }: { entity: EntityRef; refreshKey?: unknown }) {
  const entities = useEntities()
  const [refs, setRefs] = useState<EntityRef[]>([])
  const [pins, setPins] = useState<PinLocation[]>([])

  useEffect(() => {
    let alive = true
    void Promise.all([window.api.links.backlinks(entity), window.api.links.pinsFor(entity)]).then(([b, p]) => {
      if (!alive) return
      setRefs(b)
      setPins(p)
    })
    return () => {
      alive = false
    }
  }, [entity.kind, entity.id, refreshKey])

  const linked = refs.map((r) => findEntity(entities, r)).filter((e) => e !== undefined)

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <section>
        <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <Link2 className="size-3.5" /> Linked from
        </h3>
        {linked.length === 0 ? (
          <p className="text-xs text-muted-foreground/70">Nothing links here yet. Type [[ in any notes to link this.</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {linked.map((e) => (
              <li key={`${e.kind}:${e.id}`}>
                <button
                  onClick={() => openEntity(e)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent"
                >
                  <e.icon className="size-3.5 shrink-0" style={{ color: e.color }} />
                  <span className="min-w-0 flex-1 truncate">{e.title}</span>
                  <span className="text-[11px] text-muted-foreground">{e.typeLabel}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <MapPin className="size-3.5" /> On the map
        </h3>
        {pins.length === 0 ? (
          <p className="text-xs text-muted-foreground/70">No pins yet. Link a map pin to this entry from the pin's drawer.</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {pins.map((loc) => {
              const meta = PIN_META[loc.pin.category]
              return (
                <li key={loc.pin.id}>
                  <button
                    onClick={() => void goToPin(loc)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent"
                  >
                    <meta.icon className="size-3.5 shrink-0" style={{ color: meta.color }} />
                    <span className="min-w-0 flex-1 truncate">{loc.pin.title || 'Untitled pin'}</span>
                    <span className="truncate text-[11px] text-muted-foreground">{loc.mapName}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
