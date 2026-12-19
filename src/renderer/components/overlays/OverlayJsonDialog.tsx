import { useState } from 'react'
import { validateOverlay, type SpeciesOverlayRecord } from '@shared/speciesOverlay'
import { errorMessage } from '../../lib/utils'
import { useOverlays } from '../../stores/overlayStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Textarea } from '../ui/input'

/** Edits an overlay's definition as JSON; saving checks it against the format first. */
export function OverlayJsonDialog({ overlay, onClose }: { overlay: SpeciesOverlayRecord; onClose(): void }) {
  const [text, setText] = useState(() => JSON.stringify(overlay.definition, null, 2))
  const [problems, setProblems] = useState<{ errors: string[]; warnings: string[] }>({ errors: [], warnings: [] })
  const [busy, setBusy] = useState(false)

  const save = async () => {
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (err) {
      setProblems({ errors: [`Not valid JSON: ${errorMessage(err)}`], warnings: [] })
      return
    }
    const r = validateOverlay(raw)
    setProblems({ errors: r.errors, warnings: r.warnings })
    if (!r.overlay) return
    setBusy(true)
    try {
      await useOverlays.getState().update(overlay.id, r.overlay)
      useUi.getState().toast(`Saved ${r.overlay.name}${r.warnings.length ? ` (${r.warnings.length} warning${r.warnings.length === 1 ? '' : 's'})` : ''}`, 'success')
      onClose()
    } catch (err) {
      setProblems({ errors: [errorMessage(err)], warnings: r.warnings })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Edit {overlay.name}</DialogTitle>
          <DialogDescription>The overlay as realmforge.species_overlay/1 JSON. Characters keep it when its id changes.</DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="Overlay JSON"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          className="h-[55vh] resize-none font-mono text-xs"
        />
        {(problems.errors.length > 0 || problems.warnings.length > 0) && (
          <div className="max-h-32 overflow-y-auto rounded-md border border-border p-2 text-xs" data-testid="overlay-json-problems">
            {problems.errors.map((e) => (
              <p key={e} className="text-red-300">
                {e}
              </p>
            ))}
            {problems.warnings.map((w) => (
              <p key={w} className="text-amber-300">
                {w}
              </p>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
