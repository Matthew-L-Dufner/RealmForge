import { Archive, ArchiveRestore, FolderOpen, FolderSync, History, Loader2, ShieldAlert, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BACKUP_INTERVALS, BACKUP_KEEP_CHOICES, type BackupInfo } from '@shared/domain'
import { BACKUP_KIND_LABELS, formatBytes, formatStamp, INTERVAL_LABELS, timeAgo, timeUntil } from '../../lib/backups'
import { cn } from '../../lib/utils'
import { useWorldBackups } from '../../stores/worldBackups'
import { useWorld } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

/**
 * The open world's backups: back up now (with a note), automatic schedule and how many to keep,
 * the backup folder, and the list with restore, show in folder and delete.
 */
export function WorldBackups() {
  const { overview, busy, load } = useWorldBackups()
  const worldName = useWorld((s) => s.session?.world.name ?? 'this world')
  const [note, setNote] = useState('')
  const [restoring, setRestoring] = useState<BackupInfo | null>(null)
  const [deleting, setDeleting] = useState<BackupInfo | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    void load()
    // Keep "2 minutes ago" fresh and pick up scheduled backups made while the panel is open.
    const t = setInterval(() => {
      setNow(Date.now())
      void load()
    }, 60_000)
    return () => clearInterval(t)
  }, [load])

  if (!overview) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading backups…
      </div>
    )
  }

  const { settings } = overview
  const custom = overview.dir !== overview.defaultDir

  return (
    <div className="flex flex-col gap-4" data-testid="world-backups">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="backup-note">Back up now</Label>
          <Input
            id="backup-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional), e.g. Before the finale"
            maxLength={200}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) void useWorldBackups.getState().backupNow(note).then((ok) => ok && setNote(''))
            }}
          />
        </div>
        <Button disabled={!!busy || !overview.dirAvailable} onClick={() => void useWorldBackups.getState().backupNow(note).then((ok) => ok && setNote(''))}>
          {busy === 'backup' ? <Loader2 className="animate-spin" /> : <Archive />} Back up now
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="backup-interval">Automatic backups</Label>
          <NativeSelect
            id="backup-interval"
            value={settings.intervalHours}
            disabled={!!busy}
            onChange={(e) => void useWorldBackups.getState().setSchedule({ intervalHours: Number(e.target.value) })}
          >
            {BACKUP_INTERVALS.map((h) => (
              <option key={h} value={h}>
                {INTERVAL_LABELS[h]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="backup-keep">Keep</Label>
          <NativeSelect
            id="backup-keep"
            value={settings.keep}
            disabled={!!busy || settings.intervalHours === 0}
            onChange={(e) => void useWorldBackups.getState().setSchedule({ keep: Number(e.target.value) })}
          >
            {[...new Set<number>([...BACKUP_KEEP_CHOICES, settings.keep])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                The newest {n} automatic backups
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="backup-videos" className="flex flex-col items-start gap-0.5">
          <span>Map videos in automatic backups</span>
          <span className="text-xs font-normal text-muted-foreground">
            Off: automatic backups keep their still frames only, to save space. Manual backups and exports always include videos.
          </span>
        </Label>
        <Switch
          id="backup-videos"
          checked={settings.videos}
          disabled={!!busy}
          onCheckedChange={(v) => void useWorldBackups.getState().setSchedule({ videos: v })}
        />
      </div>
      <p className="text-xs text-muted-foreground" data-testid="backup-status">
        {settings.intervalHours === 0
          ? 'Automatic backups are off.'
          : `While ${worldName} is open it is backed up ${INTERVAL_LABELS[settings.intervalHours]!.toLowerCase()}, unless nothing changed since the last backup.`}{' '}
        {overview.lastBackupAt ? `Last backup ${timeAgo(overview.lastBackupAt, now)}.` : 'No backups yet.'}{' '}
        {overview.nextDueAt !== null && `Next ${timeUntil(overview.nextDueAt, now)}.`} Manual backups are kept until you delete them.
      </p>
      {overview.lastError && (
        <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" /> The last automatic backup failed: {overview.lastError}
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <Label>Backup folder</Label>
        <div className="flex flex-wrap items-center gap-2">
          <p className={cn('min-w-0 flex-1 break-all font-mono text-xs', overview.dirAvailable ? 'text-muted-foreground' : 'text-destructive')} data-testid="backup-dir">
            {overview.dir}
            {!overview.dirAvailable && ' (can’t be reached)'}
          </p>
          <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => void useWorldBackups.getState().chooseDir()}>
            <FolderSync /> Change…
          </Button>
          {custom && (
            <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void useWorldBackups.getState().chooseDir(true)}>
              Use the world folder
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => void useWorldBackups.getState().reveal()}>
            <FolderOpen /> Show
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {custom
            ? 'Backups go to this folder on this computer.'
            : 'Backups go into the world folder. For safety against losing the disk, choose a folder on another drive or a synced folder.'}
        </p>
      </div>

      <section className="flex flex-col gap-1.5">
        <div className="flex items-baseline gap-2">
          <h3 className="flex-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Backups ({overview.backups.length})
          </h3>
          {overview.backups.length > 0 && <span className="text-[11px] text-muted-foreground">{formatBytes(overview.totalBytes)} in all</span>}
        </div>
        {overview.backups.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            No backups of {worldName} in this folder yet.
          </p>
        ) : (
          <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto pr-1">
            {overview.backups.map((b) => (
              <li key={b.file} className="group flex items-center gap-3 rounded-lg border border-border bg-background/40 px-3 py-2" data-testid="backup-row">
                <History className={cn('size-4 shrink-0', b.kind === 'manual' ? 'text-primary' : 'text-muted-foreground')} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">
                    {formatStamp(b.createdAt)}
                    {b.label && <span className="text-muted-foreground"> · {b.label}</span>}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {BACKUP_KIND_LABELS[b.kind]} · {timeAgo(b.createdAt, now)} · {b.campaigns.length} {b.campaigns.length === 1 ? 'campaign' : 'campaigns'}
                    {b.kind === 'legacy' ? ' · database only, no images' : ` · ${b.fileCount} ${b.fileCount === 1 ? 'file' : 'files'}`}
                    {b.stillsOnly && <span data-testid="backup-stills"> · map videos as still frames</span>} · {formatBytes(b.bytes)}
                  </span>
                </div>
                <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => setRestoring(b)} aria-label={`Restore the backup of ${formatStamp(b.createdAt)}`}>
                  <ArchiveRestore /> Restore
                </Button>
                <Button size="icon-sm" variant="ghost" onClick={() => void useWorldBackups.getState().reveal(b.file)} aria-label="Show in folder" title="Show in folder">
                  <FolderOpen />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() => setDeleting(b)}
                  aria-label={`Delete the backup of ${formatStamp(b.createdAt)}`}
                  title="Delete"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RestoreDialog backup={restoring} worldName={worldName} onClose={() => setRestoring(null)} />

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this backup?</DialogTitle>
            <DialogDescription>
              The backup of {deleting ? formatStamp(deleting.createdAt) : ''} is deleted from the backup folder. This can’t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting) void useWorldBackups.getState().remove(deleting.file)
                setDeleting(null)
              }}
            >
              <Trash2 /> Delete backup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function RestoreDialog({ backup, worldName, onClose }: { backup: BackupInfo | null; worldName: string; onClose(): void }) {
  const [backupFirst, setBackupFirst] = useState(true)
  const busy = useWorldBackups((s) => s.busy === 'restore')
  useEffect(() => {
    if (backup) setBackupFirst(true)
  }, [backup])

  return (
    <Dialog open={!!backup} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md" data-testid="restore-dialog">
        <DialogHeader>
          <DialogTitle>Restore {worldName}?</DialogTitle>
          <DialogDescription>
            The whole world goes back to {backup ? formatStamp(backup.createdAt) : ''}: every campaign, map, wiki page and NPC, with
            their saves and history. You’ll be taken to the World Hub.
            {backup?.kind === 'legacy' && ' This older backup has no images, so map and portrait files stay as they are now.'}
          </DialogDescription>
        </DialogHeader>
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 accent-primary" checked={backupFirst} onChange={(e) => setBackupFirst(e.target.checked)} />
          <span>
            Back up the world as it is now first
            <span className="block text-xs text-muted-foreground">Recommended: then you can undo the restore by restoring that backup.</span>
          </span>
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              if (!backup) return
              if (await useWorldBackups.getState().restore(backup.file, backupFirst)) onClose()
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} Restore world
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The backups panel in a dialog (World Hub). */
export function WorldBackupsDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="backups-dialog">
        <DialogHeader>
          <DialogTitle>World backups</DialogTitle>
          <DialogDescription>Copies of the whole world (every campaign, with the maps and images), to go back to if something goes wrong.</DialogDescription>
        </DialogHeader>
        <WorldBackups />
      </DialogContent>
    </Dialog>
  )
}
