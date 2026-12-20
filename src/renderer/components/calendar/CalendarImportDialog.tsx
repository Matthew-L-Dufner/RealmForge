import { CalendarRange, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type { ImportFile } from '@preload/types'
import { minutesToDate, monthLength, type CalendarConfig } from '@shared/calendar'
import type { CalendarRead } from '@shared/calendarImport'
import { emptyBundle } from '@shared/importBundle'
import { calendarFromBlocks } from '../../lib/calendarText'
import { useCalendarEvents } from '../../stores/codexStores'
import { applyImportedCalendar } from '../../stores/importStore'
import { blockedInPast } from '../../stores/pastLock'
import { flushCampaignData } from '../../stores/trackerStore'
import { useUi } from '../../stores/uiStore'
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
}

/**
 * "Import calendar…": picks a file, shows the calendar it holds and asks what today's date is in
 * it. Importing replaces the campaign's calendar and renames today (no time passes), through the
 * same import as everything else (an autosave first, the holidays as calendar events).
 */
export function useCalendarImport(minutes: number) {
  const toast = useUi((s) => s.toast)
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
      const now = read.today ?? minutesToDate({ ...read.calendar, dayOffset: 0 }, minutes)
      setError(null)
      setDraft({ read, fileName: file.fileName, name: read.calendar.name, year: String(now.year), month: now.monthIndex, day: String(now.day), events: read.events.length > 0 })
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
      bundle.calendar = { calendar: { ...cal, name: draft.name.trim() || cal.name }, today: { year, monthIndex: draft.month, day, minuteOfDay: draft.read.today?.minuteOfDay ?? null } }
      if (draft.events) bundle.events = draft.read.events
      const result = await window.api.importer.apply(bundle)
      applyImportedCalendar(result)
      await useCalendarEvents.getState().load()
      setDraft(null)
      const skipped = result.warnings.length ? ` (${result.warnings.length} note${result.warnings.length === 1 ? '' : 's'}: ${result.warnings.join(' ')})` : ''
      toast(`Calendar imported${result.counts.events ? ` with ${result.counts.events} event${result.counts.events === 1 ? '' : 's'}` : ''}${skipped}`, 'success')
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
            From <span className="font-mono">{draft.fileName}</span>. It replaces this campaign’s calendar; no time passes, today just gets its date in the new calendar.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-import-name">Name</Label>
          <Input id="cal-import-name" className="h-8" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        <CalendarPreview calendar={draft.read.calendar} today={draft.read.today} />
        <TodayPicker cal={draft.read.calendar} draft={draft} onChange={(p) => setDraft({ ...draft, ...p })} />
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

function TodayPicker({ cal, draft, onChange }: { cal: CalendarConfig; draft: Draft; onChange(p: Partial<Draft>): void }) {
  const year = Math.max(0, Math.floor(Number(draft.year) || 0))
  const len = monthLength({ ...cal, dayOffset: 0 }, draft.month, year)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">Today in this calendar</span>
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
        {draft.read.today ? 'The date the file says it is now.' : 'The file doesn’t say what today is: set it here (you can change it later with “Set date…”).'}
      </span>
    </div>
  )
}
