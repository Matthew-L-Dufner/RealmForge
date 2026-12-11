import { Save, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label } from '../ui/input'

/**
 * Asks whether to keep the campaign's current state as a named save before it is replaced
 * (reverting to an earlier time or restoring a saved state). `onConfirm(null)` = don't save.
 */
export function SaveFirstDialog({
  open,
  onOpenChange,
  title,
  description,
  defaultName,
  actionLabel,
  busy,
  onConfirm
}: {
  open: boolean
  onOpenChange(open: boolean): void
  title: string
  description: string
  defaultName: string
  actionLabel: string
  busy?: boolean
  onConfirm(saveAs: string | null): void | Promise<void>
}) {
  const [name, setName] = useState(defaultName)
  useEffect(() => {
    if (open) setName(defaultName)
  }, [open, defaultName])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="save-first-name">Save the current state as</Label>
          <Input id="save-first-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} autoFocus />
          <p className="text-xs text-muted-foreground">Saved states are listed on the Calendar page and can be restored later.</p>
        </div>
        <DialogFooter className="flex-wrap">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="outline" onClick={() => void onConfirm(null)} disabled={busy}>
            <Undo2 /> {actionLabel} without saving
          </Button>
          <Button onClick={() => void onConfirm(name.trim() || defaultName)} disabled={busy}>
            <Save /> Save, then {actionLabel.toLowerCase()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
