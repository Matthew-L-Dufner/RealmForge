import { useEffect, useState } from 'react'
import type { MapRecord } from '@shared/domain'
import { moveTargets } from '../../lib/mapLayers'
import { useMaps } from '../../stores/mapStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Label, NativeSelect } from '../ui/input'

/** Puts a map under another one (or at the top level). */
export function MoveMapDialog({ map, onClose }: { map: MapRecord | null; onClose(): void }) {
  const maps = useMaps((s) => s.maps)
  const moveMap = useMaps((s) => s.moveMap)
  const [parent, setParent] = useState('')
  useEffect(() => setParent(map?.parentMapId ?? ''), [map])
  const targets = map ? moveTargets(maps, map.id) : []
  const changed = !!map && parent !== (map.parentMapId ?? '')

  return (
    <Dialog open={!!map} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move “{map?.name}” under…</DialogTitle>
          <DialogDescription>
            The map it sits inside: scrolling out of it leads there, and its breadcrumb follows. Its own sub-maps move with
            it. Where it sat on its old parent is forgotten.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="move-map-parent">Inside</Label>
          <NativeSelect id="move-map-parent" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">— Top level —</option>
            {targets.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!changed}
            onClick={async () => {
              if (map && (await moveMap(map.id, parent || null))) onClose()
            }}
          >
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
