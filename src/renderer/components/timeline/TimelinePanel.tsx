import { ArrowRight, GitBranch, History, Pencil, RotateCcw, Save, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatDate, formatTime, minutesToDate, type CalendarConfig } from '@shared/calendar'
import type { CampaignSaveInfo } from '@shared/domain'
import { usePastLock } from '../../stores/pastLock'
import { useTimeTravel } from '../../stores/timeTravel'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { SaveFirstDialog } from './SaveFirstDialog'

export const kb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** Calendar page: recorded history and named saves of the campaign. */
export function TimelinePanel({ cal, minutes }: { cal: CalendarConfig; minutes: number }) {
  const info = useTimeTravel((s) => s.info)
  const busy = useTimeTravel((s) => s.busy)
  const past = usePastLock((s) => s.view)
  const [name, setName] = useState('')
  const [restoring, setRestoring] = useState<CampaignSaveInfo | null>(null)
  const label = (m: number | null) => {
    if (m === null) return '—'
    const d = minutesToDate(cal, m)
    return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
  }

  useEffect(() => {
    void useTimeTravel.getState().loadInfo()
  }, [minutes, past])

  const first = info?.checkpoints[0]
  const saves = info?.saves.filter((s) => s.kind === 'manual') ?? []
  const autosaves = (info?.saves.length ?? 0) - saves.length
  return (
    <section className="rounded-xl border border-border bg-card/60 p-5" data-testid="timeline-panel">
      <div className="mb-1 flex items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-display text-base font-semibold">
          <History className="size-4 text-primary" /> Timeline & saved states
        </h2>
        <Button size="sm" variant="ghost" onClick={() => useUi.getState().setPage('saves')}>
          All saves{autosaves > 0 ? ` & ${autosaves} autosave${autosaves === 1 ? '' : 's'}` : ''} <ArrowRight />
        </Button>
      </div>
      <p className="mb-3 text-sm text-muted-foreground">
        Taking the clock back shows the campaign as it was then, without changing anything. From there you can return to
        the present or revert the campaign to that time.{' '}
        {info &&
          (first !== undefined
            ? `${info.checkpoints.length} moment${info.checkpoints.length === 1 ? '' : 's'} recorded since ${label(first)}.`
            : 'Nothing is recorded yet: moments are recorded each time the clock moves forward.')}
      </p>

      <form
        className="mb-3 flex flex-wrap items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await useTimeTravel.getState().save(name.trim() || `Saved ${label(minutes)}`)) setName('')
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (e.g. End of session 4)"
          aria-label="Save name"
          className="h-8 w-64"
          maxLength={200}
          disabled={!!past}
        />
        <Button size="sm" type="submit" disabled={busy || !!past} title={past ? 'Return to the present to save the current state' : undefined}>
          <Save /> Save current state
        </Button>
      </form>

      {saves.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border" data-testid="saves-list">
          {saves.map((s) => (
            <SaveRow key={s.id} save={s} when={label(s.gameTime)} busy={busy} onRestore={() => setRestoring(s)} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No saved states yet.</p>
      )}

      <SaveFirstDialog
        open={!!restoring}
        onOpenChange={(o) => !o && setRestoring(null)}
        title={`Restore “${restoring?.name ?? ''}”?`}
        description={`The campaign goes back to this saved state and the clock to ${label(restoring?.gameTime ?? null)}. The current state is replaced, unless you save it first.`}
        defaultName={`Before restoring ${restoring?.name ?? 'a save'}`}
        actionLabel="Restore"
        busy={busy}
        onConfirm={async (saveAs) => {
          if (restoring && (await useTimeTravel.getState().restoreSave(restoring.id, saveAs))) setRestoring(null)
        }}
      />
    </section>
  )
}

export function SaveRow({
  save,
  when,
  busy,
  onRestore,
  onBranch
}: {
  save: CampaignSaveInfo
  when: string
  busy: boolean
  onRestore(): void
  /** Starts a new campaign from this save (Saves page). */
  onBranch?(): void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(save.name)
  const [confirmDelete, setConfirmDelete] = useState(false)
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
      <div className="min-w-0 flex-1">
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.trim()) void useTimeTravel.getState().renameSave(save.id, draft)
              setEditing(false)
            }}
          >
            <Input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => setEditing(false)} className="h-7" autoFocus aria-label="Save name" />
          </form>
        ) : (
          <div className="truncate font-medium">{save.name}</div>
        )}
        <div className="text-xs text-muted-foreground">
          {save.gameTime !== null && `${when} · `}saved {new Date(save.createdAt).toLocaleString()} · {kb(save.size)}
        </div>
      </div>
      <Button size="icon-sm" variant="ghost" aria-label="Rename" onClick={() => setEditing(true)}>
        <Pencil />
      </Button>
      {onBranch && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={onBranch} title="Start a new campaign from this saved state">
          <GitBranch /> Branch…
        </Button>
      )}
      <Button size="sm" variant="secondary" disabled={busy} onClick={onRestore}>
        <RotateCcw /> Restore…
      </Button>
      {confirmDelete ? (
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => void useTimeTravel.getState().deleteSave(save.id)} onBlur={() => setConfirmDelete(false)} autoFocus>
          Delete
        </Button>
      ) : (
        <Button size="icon-sm" variant="ghost" aria-label="Delete save" onClick={() => setConfirmDelete(true)}>
          <Trash2 />
        </Button>
      )}
    </li>
  )
}
