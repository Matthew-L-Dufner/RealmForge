import { CalendarRange, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type { ImportFile } from '@preload/types'
import { minutesToDate, monthLength, type CalendarConfig } from '@shared/calendar'
import type { CalendarRead } from '@shared/calendarImport'
import { emptyBundle } from '@shared/importBundle'
import { calendarFromBlocks } from '../../lib/calendarText'
import { useCalendarEvents, useHistory } from '../../stores/codexStores'
import { applyImportedCalendar } from '../../stores/importStore'
import { blockedInPast } from '../../stores/pastLock'
import { flushCampaignData } from '../../stores/trackerStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Input, Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'
import { extractPdf } from '../import/pdfExtract'
import { CalendarPreview } from './CalendarPreview'

const errorText = (err: unknown) => (err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err))

/** A chosen file as a calendar, or why it isn't one. */
async function calendarOf(file: ImportFile): Promise<CalendarRead | string> {
  const name = file.fileName.replace(/\.(?:rforge\.json|json|docx|txt|md|markdown|pdf)$/i, '')
  const notFound = `No calendar was found in ${file.fileName}. RealmForge looks for a list or table of months with their days (“Frostmoon — 30 days”), or a Fantasy-Calendar or Simple Calendar export.`
  if (file.kind === 'bundle') {
    const cal = file.bundle.calendar
    return cal ? { source: 'realmforge', calendar: cal.calendar, today: cal.today, events: file.bundle.events, warnings: file.warnings } : notFound
  }
  if (file.kind === 'document') return calendarFromBlocks(file.blocks, { name }) ?? notFound
  if (file.kind === 'pdf') {
    const { blocks } = await extractPdf(file.data)
    return calendarFromBlocks(blocks, { name }) ?? notFound
  }
  return notFound
}

interface Draft {
  read: CalendarRead
  fileName: string
  name: string
  year: string
  month: number
  day: string
  events: boolean
  /** The world calendar (every campaign that follows it) or only the open campaign's. */
  scope: 'world' | 'campaign'
}

/**
 * "Import calendar…": picks a file, shows the calendar it holds and asks what today's date is in
 * it. It becomes the world calendar (its yearly events the world's holidays) or only the open
 * campaign's, and the campaign's today is renamed (no time passes), through the same import as
 * everything else (an autosave first). `minutes` is the open campaign's clock, null with none
 * (the date then is where new campaigns start).
 */
export function useCalendarImport(minutes: number | null) {
  const toast = useUi((s) => s.toast)
  const campaign = useActiveCampaign()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pick = async () => {
    if (blockedInPast()) return
    try {
      const file = await window.api.importer.openCalendar()
      if (!file) return
      const read = await calendarOf(file)
      if (typeof read === 'string') {
        toast(read, 'error')
        return
      }
      const now = read.today ?? minutesToDate({ ...read.calendar, dayOffset: 0 }, minutes ?? read.calendar.start)
      setError(null)
      setDraft({
        read,
        fileName: file.fileName,
        name: read.calendar.name,
        year: String(now.year),
        month: now.monthIndex,
        day: String(now.day),
        events: read.events.length > 0,
        scope: campaign?.ownCalendar ? 'campaign' : 'world'
      })
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const apply = async () => {
    if (!draft || blockedInPast()) return
    setBusy(true)
    setError(null)
    try {
      await flushCampaignData()
      const cal = draft.read.calendar
      const year = Math.max(0, Math.floor(Number(draft.year) || 0))
      const day = Math.min(Math.max(1, Math.floor(Number(draft.day) || 1)), Math.max(1, monthLength({ ...cal, dayOffset: 0 }, draft.month, year)))
      const bundle = emptyBundle(draft.name.trim() || cal.name)
      const scope = campaign ? draft.scope : 'world'
      bundle.calendar = {
        calendar: { ...cal, name: draft.name.trim() || cal.name },
        today: { year, monthIndex: draft.month, day, minuteOfDay: draft.read.today?.minuteOfDay ?? null },
        scope
      }
      if (draft.events) bundle.events = draft.read.events
      const result = await window.api.importer.apply(bundle)
      await applyImportedCalendar(result)
      await Promise.all([campaign ? useCalendarEvents.getState().load() : null, useHistory.getState().load()])
      setDraft(null)
      const skipped = result.warnings.length ? ` (${result.warnings.length} note${result.warnings.length === 1 ? '' : 's'}: ${result.warnings.join(' ')})` : ''
      const holidays = result.counts.history
      const parts = [
        result.counts.events ? `${result.counts.events} event${result.counts.events === 1 ? '' : 's'}` : '',
        holidays ? `${holidays} world holiday${holidays === 1 ? '' : 's'}` : ''
      ].filter(Boolean)
      toast(`Calendar imported${parts.length ? ` with ${parts.join(' and ')}` : ''}${skipped}`, 'success')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const dialog = draft && (
    <Dialog open onOpenChange={(open) => !open && !busy && setDraft(null)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="calendar-import">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarRange className="size-5 text-primary" /> Import a calendar
          </DialogTitle>
          <DialogDescription>
            From <span className="font-mono">{draft.fileName}</span>.{' '}
            {campaign
              ? 'No time passes: today just gets its date in the new calendar.'
              : 'It becomes the world calendar: every campaign that follows it reads its dates in it.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-import-name">Name</Label>
          <Input id="cal-import-name" className="h-8" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        {campaign && (
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Use the calendar for" data-testid="calendar-import-scope">
            <span className="text-sm font-medium">Use it for</span>
            {(
              [
                ['world', 'The world', 'The world calendar: this campaign and every other that follows it read their dates in it (each keeps its own today). Yearly events become world holidays.'],
                ['campaign', 'Only this campaign', 'This campaign keeps it as its own calendar; the world calendar and other campaigns stay as they are.']
              ] as const
            ).map(([id, label, hint]) => (
              <label key={id} className="flex cursor-pointer items-start gap-2 rounded-md border border-border px-3 py-2 text-sm has-[:checked]:border-primary/60 has-[:checked]:bg-primary/5">
                <input type="radio" name="cal-import-scope" className="mt-1 accent-primary" checked={draft.scope === id} onChange={() => setDraft({ ...draft, scope: id })} />
                <span>
                  {label}
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <CalendarPreview calendar={draft.read.calendar} today={draft.read.today} />
        <TodayPicker cal={draft.read.calendar} draft={draft} inCampaign={!!campaign} onChange={(p) => setDraft({ ...draft, ...p })} />
        {draft.read.events.length > 0 && (
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Add {draft.read.events.length} holiday{draft.read.events.length === 1 ? '' : 's'} and event{draft.read.events.length === 1 ? '' : 's'} from the file
              <span className="block text-xs text-muted-foreground">{draft.read.events.slice(0, 4).map((e) => e.title).join(', ')}{draft.read.events.length > 4 ? '…' : ''}</span>
            </span>
            <Switch checked={draft.events} onCheckedChange={(events) => setDraft({ ...draft, events })} aria-label="Add the file's events" />
          </label>
        )}
        {draft.read.warnings.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-amber-300" data-testid="calendar-import-warnings">
            {draft.read.warnings.map((w, i) => (
              <li key={i} className="flex gap-1.5">
                <TriangleAlert className="mt-0.5 size-3 shrink-0" /> {w}
              </li>
            ))}
          </ul>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void apply()} disabled={busy}>
            {busy ? 'Importing…' : 'Use this calendar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return { pick, dialog }
}

function TodayPicker({ cal, draft, inCampaign, onChange }: { cal: CalendarConfig; draft: Draft; inCampaign: boolean; onChange(p: Partial<Draft>): void }) {
  const year = Math.max(0, Math.floor(Number(draft.year) || 0))
  const len = monthLength({ ...cal, dayOffset: 0 }, draft.month, year)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{inCampaign ? 'Today in this calendar' : 'New campaigns start on'}</span>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-import-day">Day</Label>
          <Input id="cal-import-day" type="number" min={1} max={Math.max(1, len)} className="h-8 w-20" value={draft.day} onChange={(e) => onChange({ day: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-import-month">Month</Label>
          <NativeSelect id="cal-import-month" className="h-8 w-48" value={draft.month} onChange={(e) => onChange({ month: Number(e.target.value) })}>
            {cal.months.map((m, i) => (
              <option key={i} value={i} disabled={monthLength({ ...cal, dayOffset: 0 }, i, year) === 0}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-import-year">Year</Label>
          <Input id="cal-import-year" type="number" min={0} className="h-8 w-24" value={draft.year} onChange={(e) => onChange({ year: e.target.value })} />
        </div>
      </div>
      <span className="text-xs text-muted-foreground">
        {!inCampaign
          ? 'Campaigns already in the world keep their today.'
          : draft.read.today
            ? 'The date the file says it is now.'
            : 'The file doesn’t say what today is: set it here (you can change it later with “Set date…”).'}
      </span>
    </div>
  )
}
