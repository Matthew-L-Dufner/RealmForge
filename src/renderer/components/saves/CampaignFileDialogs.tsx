import { ArrowRightLeft, Copy, Download, FolderOpen, GitBranch, Globe2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CampaignInfo, CampaignSaveInfo, RecentWorld } from '@shared/domain'
import { errorMessage } from '../../lib/utils'
import { useCampaignFiles } from '../../stores/campaignFiles'
import { useUi } from '../../stores/uiStore'
import { useWorld } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label } from '../ui/input'
import { Switch } from '../ui/switch'

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border p-3">
      <Switch id={id} checked={checked} onCheckedChange={onChange} className="mt-0.5" />
      <div className="grid gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
    </div>
  )
}

const WHOLE_WORLD_HINT =
  'Off: only the maps, pages, NPCs, shops and tables the campaign uses (with their parents and links). On: everything in this world.'

/** Export a campaign to a `.rfcampaign` file. */
export function ExportCampaignDialog({ campaign, onClose }: { campaign: CampaignInfo | null; onClose(): void }) {
  const busy = useCampaignFiles((s) => s.busy)
  const [wholeWorld, setWholeWorld] = useState(false)
  useEffect(() => {
    if (campaign) setWholeWorld(false)
  }, [campaign])
  return (
    <Dialog open={!!campaign} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Export “{campaign?.name}”</DialogTitle>
          <DialogDescription>
            Writes one <code>.rfcampaign</code> file with the campaign, its sessions, saved states and recorded history, the world
            content it uses and their images. Import it in any world, on this or another computer.
          </DialogDescription>
        </DialogHeader>
        <Toggle id="export-whole-world" label="Include the whole world" hint={WHOLE_WORLD_HINT} checked={wholeWorld} onChange={setWholeWorld} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              if (campaign && (await useCampaignFiles.getState().exportCampaign(campaign.id, wholeWorld))) onClose()
            }}
          >
            <Download /> Export…
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Duplicate a campaign, or branch it from one of its saved states. */
export function DuplicateCampaignDialog({
  campaign,
  fromSave,
  onClose
}: {
  campaign: CampaignInfo | null
  /** Branch from this saved state instead of copying the campaign as it is now. */
  fromSave?: CampaignSaveInfo | null
  onClose(): void
}) {
  const busy = useCampaignFiles((s) => s.busy)
  const [name, setName] = useState('')
  const [open, setOpen] = useState(false)
  const branching = !!fromSave
  useEffect(() => {
    if (!campaign) return
    setName(branching ? `${campaign.name} — ${fromSave!.name}` : `${campaign.name} (copy)`)
    setOpen(false)
  }, [campaign, fromSave, branching])

  return (
    <Dialog open={!!campaign} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{branching ? `Branch from “${fromSave!.name}”` : `Duplicate “${campaign?.name}”`}</DialogTitle>
          <DialogDescription>
            {branching
              ? 'Starts a new campaign in this world from the saved state. The original campaign and its saves stay as they are.'
              : 'Makes a separate copy of the campaign in this world, with its sessions, saves and history. Both share the world’s maps, pages and NPCs.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!campaign || !name.trim()) return
            const created = await useCampaignFiles.getState().duplicate(campaign.id, name.trim(), fromSave?.id ?? null)
            if (!created) return
            onClose()
            if (open) await useWorld.getState().openCampaign(created.id)
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="dup-name">Name of the new campaign</Label>
            <Input id="dup-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} autoFocus />
          </div>
          <Toggle id="dup-open" label="Play it now" hint="Switch to the new campaign when it is created." checked={open} onChange={setOpen} />
          <DialogFooter>
            <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {branching ? <GitBranch /> : <Copy />} {branching ? 'Branch' : 'Duplicate'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Copy or move a campaign into another world folder. */
export function CopyToWorldDialog({ campaign, onClose }: { campaign: CampaignInfo | null; onClose(): void }) {
  const busy = useCampaignFiles((s) => s.busy)
  const currentDir = useWorld((s) => s.session?.world.dir)
  const recent = useWorld((s) => s.recent)
  const [target, setTarget] = useState<{ dir: string; name: string } | null>(null)
  const [move, setMove] = useState(false)
  const [wholeWorld, setWholeWorld] = useState(false)
  useEffect(() => {
    if (!campaign) return
    setTarget(null)
    setMove(false)
    setWholeWorld(false)
  }, [campaign])

  const others = recent.filter((r: RecentWorld) => r.dir !== currentDir)
  const browse = async () => {
    try {
      const dir = await window.api.campaign.chooseWorld()
      if (dir) setTarget({ dir, name: dir.split(/[\\/]/).filter(Boolean).pop() ?? dir })
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  }

  return (
    <Dialog open={!!campaign} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Copy “{campaign?.name}” to another world</DialogTitle>
          <DialogDescription>
            The campaign goes into the other world with the maps, pages, NPCs, shops and tables it uses. Content that world already
            has (from an earlier copy) is not added twice.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label>Target world</Label>
          <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border" data-testid="target-worlds">
            {others.map((r) => (
              <li key={r.dir}>
                <button
                  type="button"
                  onClick={() => setTarget({ dir: r.dir, name: r.name })}
                  className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent ${target?.dir === r.dir ? 'bg-primary/15 text-primary' : ''}`}
                >
                  <Globe2 className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{r.dir}</span>
                  </span>
                </button>
              </li>
            ))}
            {target && !others.some((r) => r.dir === target.dir) && (
              <li className="flex items-center gap-2 bg-primary/15 px-3 py-2 text-sm text-primary">
                <Globe2 className="size-4 shrink-0" />
                <span className="truncate">{target.dir}</span>
              </li>
            )}
            {others.length === 0 && !target && <li className="px-3 py-2 text-xs text-muted-foreground">No other recent worlds. Browse for a world folder.</li>}
          </ul>
          <div>
            <Button size="sm" variant="secondary" onClick={() => void browse()} disabled={busy}>
              <FolderOpen /> Browse for a world folder…
            </Button>
          </div>
        </div>
        <Toggle
          id="copy-move"
          label="Move instead of copy"
          hint="Deletes the campaign from this world once the copy is written. World content stays here."
          checked={move}
          onChange={setMove}
        />
        <Toggle id="copy-whole-world" label="Include the whole world" hint={WHOLE_WORLD_HINT} checked={wholeWorld} onChange={setWholeWorld} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            disabled={busy || !target}
            variant={move ? 'destructive' : 'default'}
            onClick={async () => {
              if (!campaign || !target) return
              if (await useCampaignFiles.getState().copyToWorld(campaign.id, { targetDir: target.dir, move, wholeWorld })) onClose()
            }}
          >
            <ArrowRightLeft /> {move ? `Move to ${target?.name ?? 'world'}` : `Copy to ${target?.name ?? 'world'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
