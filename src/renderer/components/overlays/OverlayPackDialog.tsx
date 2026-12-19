import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import { useState } from 'react'
import type { OverlayPackResult } from '@shared/speciesOverlay'
import { useOverlays } from '../../stores/overlayStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'

/** What a `.overlay.json` file holds: the overlays that passed, problems and warnings. */
export function OverlayPackDialog({ pack, onClose }: { pack: OverlayPackResult & { fileName: string }; onClose(): void }) {
  const items = useOverlays((s) => s.items)
  const [busy, setBusy] = useState(false)
  const importAll = async () => {
    setBusy(true)
    const res = await useOverlays.getState().importDefinitions(pack.overlays)
    setBusy(false)
    if (!res) return
    const first = res.saved[0]
    if (first) useOverlays.getState().select(first.id)
    useUi.getState().toast(`Imported ${res.saved.length} overlay${res.saved.length === 1 ? '' : 's'}${res.replaced.length ? ` (replaced ${res.replaced.join(', ')})` : ''}`, 'success')
    onClose()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import {pack.fileName}</DialogTitle>
          <DialogDescription>
            Checked against realmforge.species_overlay/1. {pack.overlays.length ? 'Overlays with problems are left out.' : 'Nothing in this file can be imported.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto text-sm" data-testid="overlay-pack-report">
          {pack.overlays.map((o) => {
            const existing = items.find((x) => x.key === o.id)
            return (
              <div key={o.id} className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-400" />
                <span className="font-medium">{o.name}</span>
                <span className="text-xs text-muted-foreground">{o.id}</span>
                {existing && <span className="rounded bg-amber-500/15 px-1.5 text-xs text-amber-300">replaces “{existing.name}”</span>}
              </div>
            )
          })}
          {pack.errors.map((e) => (
            <div key={e} className="flex items-start gap-2 text-xs text-red-300">
              <XCircle className="mt-0.5 size-3.5 shrink-0" /> {e}
            </div>
          ))}
          {pack.warnings.map((w) => (
            <div key={w} className="flex items-start gap-2 text-xs text-amber-300">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {w}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void importAll()} disabled={busy || !pack.overlays.length}>
            Import {pack.overlays.length} overlay{pack.overlays.length === 1 ? '' : 's'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
