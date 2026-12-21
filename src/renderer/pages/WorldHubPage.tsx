import { ArrowLeft, ArrowRightLeft, ArchiveRestore, Copy, Download, FolderOpen, Globe2, MoreHorizontal, Pencil, Play, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { GAME_RULES, GAME_RULES_META, type CampaignInfo, type GameRules } from '@shared/domain'
import { NAV_ITEMS } from '../components/layout/NavRail'
import { WorldBackupsDialog } from '../components/backups/WorldBackups'
import { CopyToWorldDialog, DuplicateCampaignDialog, ExportCampaignDialog } from '../components/saves/CampaignFileDialogs'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { Input, Label, NativeSelect, Textarea } from '../components/ui/input'
import { createDebouncedSaver } from '../lib/debounce'
import { useCampaignFiles } from '../stores/campaignFiles'
import { useWorldBackups } from '../stores/worldBackups'
import { useWorld } from '../stores/worldStore'

function relativeTime(ts: number | null): string {
  if (!ts) return 'Not played yet'
  const mins = Math.round((Date.now() - ts) / 60000)
  if (mins < 1) return 'Played just now'
  if (mins < 60) return `Played ${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `Played ${hours} h ago`
  return `Played ${new Date(ts).toLocaleDateString()}`
}

function CampaignDialog({
  open,
  initial,
  title,
  action,
  onClose,
  onSubmit
}: {
  open: boolean
  initial?: CampaignInfo
  title: string
  action: string
  onClose(): void
  onSubmit(name: string, description: string): void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  useEffect(() => {
    if (open) {
      setName(initial?.name ?? '')
      setDescription(initial?.description ?? '')
    }
  }, [open, initial])

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Campaigns share this world's maps and world pins. Quests and encounters stay with each campaign.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) onSubmit(name.trim(), description)
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cd-name">Name</Label>
            <Input id="cd-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Dragon Heist" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cd-desc">Pitch / notes</Label>
            <Textarea id="cd-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Levels 1–5, urban intrigue in Waterdeep…" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Working on the world without a campaign: its pages, its calendar and its default game rules. */
function WorldSection() {
  const world = useWorld((s) => s.session!.world)
  const { enterWorld, updateWorld } = useWorld()
  const pages = NAV_ITEMS.filter((n) => n.group === 'world')
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card/60 p-5" data-testid="hub-world">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-sm font-semibold">Build the world</h2>
          <p className="text-xs text-muted-foreground">Maps, wiki, NPCs, history, homebrew and rules belong to the world: every campaign in it shares them. No campaign needs to be open.</p>
        </div>
        <Button size="sm" onClick={() => void enterWorld('wiki')} data-testid="enter-world">
          <Globe2 /> Work on the world
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {pages.map((n) => (
          <Button key={n.id} size="sm" variant="ghost" className="h-7 text-xs" onClick={() => void enterWorld(n.id)}>
            <n.icon /> {n.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-4 border-t border-border pt-3 text-xs">
        <div className="flex flex-col gap-1">
          <Label htmlFor="world-rules">Default game rules</Label>
          <NativeSelect id="world-rules" className="h-8 w-48" value={world.rules} onChange={(e) => void updateWorld({ rules: e.target.value as GameRules })}>
            {GAME_RULES.map((r) => (
              <option key={r} value={r}>
                {GAME_RULES_META[r].label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <p className="max-w-md pb-1.5 text-muted-foreground">
          New campaigns start with these rules, and the World pages use them when no campaign is open. World calendar: <span className="text-foreground">{world.calendar.name}</span> (set it on World History).
        </p>
      </div>
    </section>
  )
}

export function WorldHubPage() {
  const session = useWorld((s) => s.session)!
  const { updateWorld, createCampaign, openCampaign, updateCampaign, deleteCampaign, closeWorld } = useWorld()
  const { world, campaigns } = session
  const [name, setName] = useState(world.name)
  const [description, setDescription] = useState(world.description)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<CampaignInfo | null>(null)
  const [deleting, setDeleting] = useState<CampaignInfo | null>(null)
  const [fileAction, setFileAction] = useState<{ kind: 'export' | 'duplicate' | 'copy'; campaign: CampaignInfo } | null>(null)
  const filesBusy = useCampaignFiles((s) => s.busy)
  const backupBusy = useWorldBackups((s) => s.busy)
  const [backupsOpen, setBackupsOpen] = useState(false)
  const forAction = (kind: 'export' | 'duplicate' | 'copy') => (fileAction?.kind === kind ? fileAction.campaign : null)

  const saver = useMemo(
    () => createDebouncedSaver<{ name?: string; description?: string }>((_k, patch) => updateWorld(patch), 400),
    [updateWorld]
  )
  useEffect(() => () => void saver.flush(), [saver])

  return (
    <div className="h-full overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(245,181,68,0.06),transparent_55%)]">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 p-10">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void closeWorld()}>
            <ArrowLeft /> All worlds
          </Button>
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={() => setBackupsOpen(true)}>
            <ArchiveRestore /> Backups
          </Button>
          <Button variant="ghost" size="sm" disabled={!!backupBusy} onClick={() => void useWorldBackups.getState().exportWorld()}>
            <Download /> Export world…
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void window.api.world.revealFolder()}>
            <FolderOpen /> Open folder
          </Button>
        </div>

        <header className="flex items-start gap-4">
          <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Globe2 className="size-7" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">World</span>
            <input
              aria-label="World name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (e.target.value.trim()) saver.schedule('w', { name: e.target.value.trim() })
              }}
              className="w-full rounded-md bg-transparent font-display text-3xl font-semibold outline-none focus:bg-card/60"
            />
            <textarea
              aria-label="World description"
              value={description}
              rows={2}
              onChange={(e) => {
                setDescription(e.target.value)
                saver.schedule('w', { description: e.target.value })
              }}
              placeholder="Describe your setting: tone, themes, the big conflicts…"
              className="w-full resize-none rounded-md bg-transparent text-sm text-muted-foreground outline-none placeholder:text-muted-foreground/60 focus:bg-card/60"
            />
          </div>
        </header>

        <WorldSection />

        <section className="flex flex-col gap-3">
          <div className="flex items-center">
            <h2 className="flex-1 text-sm font-semibold text-muted-foreground">
              Campaigns in this world <span className="text-muted-foreground/60">({campaigns.length})</span>
            </h2>
            <Button size="sm" variant="ghost" disabled={filesBusy} onClick={() => void useCampaignFiles.getState().importFile()}>
              <Upload /> Import campaign…
            </Button>
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus /> New campaign
            </Button>
          </div>

          {campaigns.length === 0 ? (
            <button
              onClick={() => setCreating(true)}
              className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground hover:border-primary/50 hover:text-foreground"
            >
              <Plus className="size-6" />
              <span className="font-medium">Start your first campaign in {world.name}</span>
              <span className="text-xs">Maps you add belong to the world, so every campaign in it can use them.</span>
            </button>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {campaigns.map((c) => (
                <li key={c.id} className="group relative flex flex-col rounded-2xl border border-border bg-card p-5 hover:border-primary/40">
                  <h3 className="pr-8 font-display text-base font-semibold">{c.name}</h3>
                  <p className="mt-1 line-clamp-3 min-h-10 text-sm text-muted-foreground">{c.description || 'No description yet.'}</p>
                  <div className="mt-4 flex items-center gap-2">
                    <span className="flex-1 text-[11px] text-muted-foreground">{relativeTime(c.lastOpenedAt)}</span>
                    <Button size="sm" onClick={() => void openCampaign(c.id)}>
                      <Play /> Play
                    </Button>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button className="absolute right-3 top-3 cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`${c.name} options`}>
                        <MoreHorizontal className="size-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-52">
                      <DropdownMenuItem onSelect={() => setEditing(c)}>
                        <Pencil /> Rename / edit
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setFileAction({ kind: 'duplicate', campaign: c })}>
                        <Copy /> Duplicate…
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setFileAction({ kind: 'export', campaign: c })}>
                        <Download /> Export to file…
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setFileAction({ kind: 'copy', campaign: c })}>
                        <ArrowRightLeft /> Copy or move to world…
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setDeleting(c)} className="text-destructive">
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <CampaignDialog
        open={creating}
        title={`New campaign in ${world.name}`}
        action="Create & play"
        onClose={() => setCreating(false)}
        onSubmit={async (n, d) => {
          setCreating(false)
          const c = await createCampaign(n, d)
          if (c) await openCampaign(c.id)
        }}
      />
      <CampaignDialog
        open={!!editing}
        initial={editing ?? undefined}
        title="Edit campaign"
        action="Save"
        onClose={() => setEditing(null)}
        onSubmit={(n, d) => {
          if (editing) void updateCampaign(editing.id, { name: n, description: d })
          setEditing(null)
        }}
      />
      <WorldBackupsDialog open={backupsOpen} onOpenChange={setBackupsOpen} />
      <ExportCampaignDialog campaign={forAction('export')} onClose={() => setFileAction(null)} />
      <DuplicateCampaignDialog campaign={forAction('duplicate')} onClose={() => setFileAction(null)} />
      <CopyToWorldDialog campaign={forAction('copy')} onClose={() => setFileAction(null)} />
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>
              Pins that belong only to this campaign are deleted. The world's maps and shared pins are kept. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting) void deleteCampaign(deleting.id)
                setDeleting(null)
              }}
            >
              Delete campaign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
