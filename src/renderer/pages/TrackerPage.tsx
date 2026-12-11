import { AlarmClock, Check, Footprints, ListChecks, Plus, Target, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { formatDate, formatTime, harptos, minutesToDate, normalizeCalendar } from '@shared/calendar'
import { OPERATION_STATUSES, type OperationRecord, type OperationStatus, type OperationStep } from '@shared/domain'
import { trackerStatus } from '@shared/tracker'
import { DeleteButton } from '../components/codex/common'
import { EntityPicker } from '../components/codex/EntityPicker'
import { showTrackerOnMap } from '../components/tracker/TrackerDrawer'
import { Button } from '../components/ui/button'
import { Input, NativeSelect, Textarea } from '../components/ui/input'
import { parseDuration } from '../lib/gameTime'
import { cn } from '../lib/utils'
import { useOperations, useTrackers } from '../stores/codexStores'
import { openEntity } from '../stores/entityIndex'
import { useMaps } from '../stores/mapStore'
import { useNow, useTrackerRuntime } from '../stores/trackerStore'
import { useUi } from '../stores/uiStore'
import { useActiveCampaign } from '../stores/worldStore'

const STATUS_LABEL: Record<OperationStatus, string> = { planned: 'Planned', active: 'Under way', done: 'Succeeded', failed: 'Stopped' }

function useDateLabel() {
  const campaign = useActiveCampaign()
  const cal = useMemo(() => normalizeCalendar(campaign?.calendar ?? harptos()), [campaign?.calendar])
  return (m: number) => {
    const d = minutesToDate(cal, m)
    return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
  }
}

function StepRow({ step, now, onChange, onRemove }: { step: OperationStep; now: number; onChange(s: OperationStep): void; onRemove(): void }) {
  const dateLabel = useDateLabel()
  const [inText, setInText] = useState('')
  const toast = useUi((s) => s.toast)
  const overdue = !step.done && step.dueAt !== null && step.dueAt <= now
  const setIn = () => {
    const m = parseDuration(inText)
    if (m === null) {
      toast('Try “3d”, “12h” or “2 tendays”.', 'error')
      return
    }
    onChange({ ...step, dueAt: now + m, firedAt: null })
    setInText('')
  }
  return (
    <div className={cn('flex flex-col gap-1.5 rounded-lg border p-2', overdue ? 'border-destructive/50 bg-destructive/5' : 'border-border')}>
      <div className="flex items-center gap-2">
        <button
          role="checkbox"
          aria-checked={step.done}
          aria-label={`Done: ${step.title || 'step'}`}
          onClick={() => onChange({ ...step, done: !step.done })}
          className={cn('grid size-5 shrink-0 cursor-pointer place-items-center rounded border', step.done ? 'border-success bg-success text-background' : 'border-input')}
        >
          {step.done && <Check className="size-3.5" />}
        </button>
        <Input
          aria-label="Step"
          placeholder="What happens (e.g. The cult kidnaps the priest)"
          value={step.title}
          onChange={(e) => onChange({ ...step, title: e.target.value })}
          className={cn('flex-1', step.done && 'line-through opacity-60')}
        />
        <Button size="icon-sm" variant="ghost" aria-label="Remove step" onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-7 text-[11px] text-muted-foreground">
        <AlarmClock className="size-3.5" />
        <span className={cn(overdue && 'font-medium text-destructive')}>
          {step.dueAt === null ? 'No deadline' : `${overdue ? 'Due since' : 'Due'} ${dateLabel(step.dueAt)}`}
        </span>
        <span className="ml-auto flex items-center gap-1">
          in
          <Input
            aria-label="Deadline from now"
            placeholder="3d"
            value={inText}
            onChange={(e) => setInText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setIn()}
            className="h-7 w-16"
          />
          <Button size="sm" variant="ghost" onClick={setIn} disabled={!inText.trim()}>
            Set
          </Button>
          {step.dueAt !== null && (
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...step, dueAt: null, firedAt: null })}>
              Clear
            </Button>
          )}
        </span>
      </div>
    </div>
  )
}

function OperationCard({ op, now }: { op: OperationRecord; now: number }) {
  const update = useOperations((s) => s.update)
  const remove = useOperations((s) => s.remove)
  const set = (patch: Parameters<typeof update>[1]) => update(op.id, patch)
  const setStep = (id: string, next: OperationStep) => set({ steps: op.steps.map((s) => (s.id === id ? next : s)) })
  const done = op.steps.filter((s) => s.done).length
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4" aria-label={`Operation ${op.name}`}>
      <div className="flex items-center gap-2">
        <Target className="size-4 text-primary" />
        <Input aria-label="Operation name" value={op.name} onChange={(e) => set({ name: e.target.value })} className="flex-1 font-display font-semibold" />
        <NativeSelect aria-label="Operation status" value={op.status} onChange={(e) => set({ status: e.target.value as OperationStatus })} className="w-32">
          {OPERATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">Run by</span>
        <div className="flex-1">
          <EntityPicker
            kinds={['creature', 'wiki']}
            value={op.ownerKind && op.ownerId ? { kind: op.ownerKind, id: op.ownerId } : null}
            onChange={(ref) => set({ ownerKind: ref?.kind ?? null, ownerId: ref?.id ?? null })}
            placeholder="An NPC, monster or faction…"
          />
        </div>
        {op.ownerKind && op.ownerId && (
          <Button size="sm" variant="ghost" onClick={() => openEntity({ kind: op.ownerKind!, id: op.ownerId! })}>
            Open
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-2">
        {op.steps.map((s) => (
          <StepRow key={s.id} step={s} now={now} onChange={(next) => setStep(s.id, next)} onRemove={() => set({ steps: op.steps.filter((x) => x.id !== s.id) })} />
        ))}
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() => set({ steps: [...op.steps, { id: crypto.randomUUID(), title: '', dueAt: null, done: false, firedAt: null, notes: '' }] })}
        >
          <Plus /> Add step
        </Button>
      </div>
      <Textarea aria-label="Operation notes" placeholder="Notes: what the party could do to stop it…" rows={2} value={op.notes} onChange={(e) => set({ notes: e.target.value })} />
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="flex-1">
          {done}/{op.steps.length} steps done
        </span>
        <DeleteButton label="Delete operation" onConfirm={() => void remove(op.id)} />
      </div>
    </section>
  )
}

export function TrackerPage() {
  const trackers = useTrackers((s) => s.items)
  const operations = useOperations((s) => s.items)
  const createOp = useOperations((s) => s.create)
  const maps = useMaps((s) => s.maps)
  const fleeing = useTrackerRuntime((s) => s.fleeing)
  const now = useNow()
  const dateLabel = useDateLabel()

  const byMap = useMemo(() => {
    const groups = new Map<string, typeof trackers>()
    for (const t of trackers) groups.set(t.mapId, [...(groups.get(t.mapId) ?? []), t])
    return [...groups.entries()]
  }, [trackers])

  const deadlines = useMemo(() => {
    const out: { op: OperationRecord; step: OperationStep }[] = []
    for (const op of operations) {
      if (op.status === 'done' || op.status === 'failed') continue
      for (const s of op.steps) if (!s.done && s.dueAt !== null) out.push({ op, step: s })
    }
    return out.sort((a, b) => a.step.dueAt! - b.step.dueAt!)
  }, [operations])

  if (now === null) return null

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-6xl gap-6 p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4">
            <div className="flex items-center gap-2">
              <Footprints className="size-4 text-primary" />
              <h2 className="flex-1 font-display text-base font-semibold">Tokens</h2>
            </div>
            {trackers.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Place NPC and monster tokens on a map with the footprints tool (<kbd>A</kbd>), then give them a patrol, a daily schedule or a behaviour. They move
                when you advance the in-game clock.
              </p>
            )}
            {byMap.map(([mapId, list]) => (
              <div key={mapId} className="flex flex-col gap-0.5">
                <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{maps.find((m) => m.id === mapId)?.name ?? 'Map'}</div>
                {list.map((t) => (
                  <button key={t.id} onClick={() => void showTrackerOnMap(t)} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent">
                    <span className="size-3 shrink-0 rounded-full" style={{ background: t.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{t.name}</span>
                      <span className={cn('block truncate text-[11px]', fleeing.includes(t.id) ? 'text-destructive' : 'text-muted-foreground')}>
                        {fleeing.includes(t.id) ? 'Fleeing' : trackerStatus(t, now)}
                        {t.playerVisible ? '' : ' · hidden from players'}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </section>

          <section className="flex flex-col gap-2 rounded-xl border border-border bg-card/60 p-4">
            <div className="flex items-center gap-2">
              <AlarmClock className="size-4 text-primary" />
              <h2 className="flex-1 font-display text-base font-semibold">Deadlines</h2>
            </div>
            {deadlines.length === 0 && <p className="text-sm text-muted-foreground">No open steps with a deadline.</p>}
            {deadlines.map(({ op, step }) => (
              <div key={step.id} className="flex items-baseline gap-2 text-sm">
                <span className={cn('w-40 shrink-0 text-xs tabular-nums', step.dueAt! <= now ? 'font-medium text-destructive' : 'text-muted-foreground')}>{dateLabel(step.dueAt!)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {step.title || 'Untitled step'} <span className="text-muted-foreground">· {op.name}</span>
                </span>
              </div>
            ))}
          </section>
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <ListChecks className="size-5 text-primary" />
            <h1 className="flex-1 font-display text-lg font-semibold">Operations</h1>
            <Button size="sm" onClick={() => void createOp({ name: 'New operation' })}>
              <Plus /> New operation
            </Button>
          </div>
          {operations.length === 0 && (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Plans your villains carry out while the party is busy: steps with deadlines on the calendar. When the clock passes a deadline you get a notice and it
              goes into the live session log.
            </p>
          )}
          {operations.map((op) => (
            <OperationCard key={op.id} op={op} now={now} />
          ))}
        </div>
      </div>
    </div>
  )
}
