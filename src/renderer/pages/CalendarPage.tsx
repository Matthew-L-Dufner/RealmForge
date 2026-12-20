import { CalendarDays, ChevronLeft, ChevronRight, Clock, FileUp, Moon, Plus, Repeat, Settings2, Sun, Sunrise, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  CALENDAR_PRESETS,
  dateToMinutes,
  dayToDate,
  formatDate,
  formatTime,
  formatYear,
  LEAP_RULES,
  MINUTES_PER_DAY,
  monthLength,
  partOfDay,
  redateCalendar,
  withWeekdayAt,
  type CalendarConfig
} from '@shared/calendar'
import { useCalendarImport } from '../components/calendar/CalendarImportDialog'
import { blockedInPast, usePastLock } from '../stores/pastLock'
import { TimelinePanel } from '../components/timeline/TimelinePanel'
import { Button } from '../components/ui/button'
import { Input, Label, NativeSelect, Textarea } from '../components/ui/input'
import { Switch } from '../components/ui/switch'
import { eventsOn, monthGrid, parseDuration, stepMonth, upcomingEvents } from '../lib/gameTime'
import { cn } from '../lib/utils'
import { useCalendarEvents } from '../stores/codexStores'
import { advanceTime, setCalendar, setGameTime, useGameClock } from '../stores/gameClock'
import { useUi } from '../stores/uiStore'

/** Going back opens the past view (read-only) instead of changing the campaign. */
const BACK: { label: string; minutes: number }[] = [
  { label: '−1 hour', minutes: -60 },
  { label: '−1 day', minutes: -MINUTES_PER_DAY }
]

const QUICK: { label: string; minutes: number; reason?: string }[] = [
  { label: '+10 min', minutes: 10 },
  { label: '+1 hour', minutes: 60 },
  { label: 'Short rest', minutes: 60, reason: 'short rest' },
  { label: 'Long rest', minutes: 8 * 60, reason: 'long rest' },
  { label: '+1 day', minutes: MINUTES_PER_DAY }
]

const LIGHT_ICON = { bright: Sun, dim: Sunrise, dark: Moon }

export function CalendarPage() {
  const clock = useGameClock()
  const events = useCalendarEvents((s) => s.items)
  const [custom, setCustom] = useState('')
  const [cursor, setCursor] = useState<{ year: number; monthIndex: number } | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const toast = useUi((s) => s.toast)
  const calendarImport = useCalendarImport(clock?.minutes ?? 0)
  const inPast = usePastLock((s) => !!s.view)

  if (!clock) return null
  const { calendar: cal, date, minutes } = clock
  const today = Math.floor(minutes / MINUTES_PER_DAY)
  const view = cursor ?? { year: date.year, monthIndex: date.monthIndex }
  const selectedDay = selected ?? today
  const LightIcon = LIGHT_ICON[partOfDay(date.minuteOfDay).light]

  const runCustom = () => {
    const m = parseDuration(custom)
    if (m === null) {
      toast('Try something like “45m”, “3h”, “1d 6h” or “2 tendays”.', 'error')
      return
    }
    advanceTime(m)
    setCustom('')
  }

  return (
    <div className="h-full overflow-y-auto" data-testid="calendar-page">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-background/90 px-6 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <CalendarDays className="size-4 text-primary" />
          <h1 className="font-display text-base font-semibold">Calendar</h1>
          <span className="text-xs text-muted-foreground">{cal.name}</span>
        </div>
        <span className="flex-1" />
        <Button size="sm" variant="ghost" disabled={inPast} title="A Fantasy-Calendar or Simple Calendar export, a RealmForge calendar, or a document that lists the months" onClick={() => void calendarImport.pick()}>
          <FileUp /> Import calendar…
        </Button>
        <Button size="sm" variant={settingsOpen ? 'secondary' : 'ghost'} onClick={() => setSettingsOpen((v) => !v)}>
          <Settings2 /> Calendar settings
        </Button>
      </div>
      {calendarImport.dialog}

      <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
        {/* Clock */}
        <section className="flex flex-wrap items-center gap-6 rounded-xl border border-border bg-card/60 p-5">
          <div className="flex items-center gap-4">
            <LightIcon className="size-10 text-primary" />
            <div>
              <div className="font-display text-2xl font-semibold" data-testid="calendar-today">
                {formatDate(cal, date, { weekday: true })}
              </div>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Clock className="size-3.5" />
                <span data-testid="calendar-time">{formatTime(date.minuteOfDay)}</span>
                <span>· {partOfDay(date.minuteOfDay).label}</span>
              </div>
            </div>
          </div>
          <span className="flex-1" />
          <div className="flex flex-wrap items-center gap-1.5">
            {BACK.map((q) => (
              <Button key={q.label} size="sm" variant="ghost" title="Show the campaign as it was then" onClick={() => advanceTime(q.minutes)}>
                {q.label}
              </Button>
            ))}
            {QUICK.map((q) => (
              <Button key={q.label} size="sm" variant="secondary" onClick={() => advanceTime(q.minutes, q.reason)}>
                {q.label}
              </Button>
            ))}
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault()
                runCustom()
              }}
            >
              <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 3h 20m" aria-label="Advance by" className="h-8 w-28" />
              <Button size="sm" type="submit" disabled={!custom.trim()}>
                Advance
              </Button>
            </form>
          </div>
          <SetDateForm cal={cal} minutes={minutes} />
        </section>

        {settingsOpen && <CalendarSettings cal={cal} minutes={minutes} />}

        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          {/* Month */}
          <MonthView
            cal={cal}
            year={view.year}
            monthIndex={view.monthIndex}
            today={today}
            selected={selectedDay}
            events={events}
            onSelect={setSelected}
            onStep={(dir) => setCursor(stepMonth(cal, view.year, view.monthIndex, dir))}
            onToday={() => {
              setCursor(null)
              setSelected(null)
            }}
          />
          {/* Day panel */}
          <DayPanel cal={cal} day={selectedDay} today={today} minuteOfDay={date.minuteOfDay} />
        </div>

        <TimelinePanel cal={cal} minutes={minutes} />
      </div>
    </div>
  )
}

function SetDateForm({ cal, minutes }: { cal: CalendarConfig; minutes: number }) {
  const d = dayToDate(cal, Math.floor(minutes / MINUTES_PER_DAY), minutes % MINUTES_PER_DAY)
  const [draft, setDraft] = useState<{ year: string; month: number; day: string; time: string; rename: boolean } | null>(null)
  if (!draft) {
    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setDraft({ year: String(d.year), month: d.monthIndex, day: String(d.day), time: formatTime(d.minuteOfDay), rename: false })}
      >
        Set date…
      </Button>
    )
  }
  const year = Math.max(0, Math.floor(Number(draft.year) || 0))
  const len = monthLength(cal, draft.month, year)
  const apply = () => {
    const [h = 0, m = 0] = draft.time.split(':').map((x) => Number(x) || 0)
    const day = Math.min(Math.max(1, Math.floor(Number(draft.day) || 1)), Math.max(1, len))
    if (draft.rename) {
      // Today gets another date: nothing moves, so the past view and the trackers aren't involved.
      if (blockedInPast()) return
      setCalendar(redateCalendar(cal, minutes, year, draft.month, day))
    } else setGameTime(dateToMinutes(cal, year, draft.month, day, Math.min(1439, Math.max(0, h * 60 + m))))
    setDraft(null)
  }
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault()
        apply()
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="set-day">Day</Label>
        <Input id="set-day" type="number" min={1} max={len} className="h-8 w-20" value={draft.day} onChange={(e) => setDraft({ ...draft, day: e.target.value })} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="set-month">Month</Label>
        <NativeSelect id="set-month" className="h-8 w-44" value={draft.month} onChange={(e) => setDraft({ ...draft, month: Number(e.target.value) })}>
          {cal.months.map((m, i) => (
            <option key={i} value={i} disabled={monthLength(cal, i, year) === 0}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="set-year">Year</Label>
        <Input id="set-year" type="number" min={0} className="h-8 w-24" value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value })} />
      </div>
      {!draft.rename && (
        <div className="flex flex-col gap-1">
          <Label htmlFor="set-time">Time</Label>
          <Input id="set-time" type="time" className="h-8 w-28" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} />
        </div>
      )}
      <label className="flex items-center gap-2 pb-1.5 text-xs" title="For a calendar you just set up or imported: today keeps its place, it only gets another date. Events keep their distance from today.">
        <Switch checked={draft.rename} onCheckedChange={(rename) => setDraft({ ...draft, rename })} aria-label="Rename today (no time passes)" />
        Rename today (no time passes)
      </label>
      <Button size="sm" type="submit">
        Set
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
        Cancel
      </Button>
    </form>
  )
}

function MonthView(props: {
  cal: CalendarConfig
  year: number
  monthIndex: number
  today: number
  selected: number
  events: ReturnType<typeof useCalendarEvents.getState>['items']
  onSelect(day: number): void
  onStep(dir: 1 | -1): void
  onToday(): void
}) {
  const { cal, year, monthIndex, today, selected, events } = props
  const grid = useMemo(() => monthGrid(cal, year, monthIndex), [cal, year, monthIndex])
  const month = cal.months[monthIndex]
  const continuousWeeks = cal.weekMode === 'continuous'
  const headers = cal.weekdays.length > 0 ? cal.weekdays : []

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4">
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="ghost" onClick={() => props.onStep(-1)} aria-label="Previous month">
          <ChevronLeft />
        </Button>
        <h2 className="flex-1 text-center font-display text-lg font-semibold" data-testid="calendar-month">
          {month?.name} {formatYear(cal, year)}
        </h2>
        <Button size="icon-sm" variant="ghost" onClick={() => props.onStep(1)} aria-label="Next month">
          <ChevronRight />
        </Button>
        <Button size="sm" variant="secondary" onClick={props.onToday}>
          Today
        </Button>
      </div>
      {grid.intercalary ? (
        <div className="flex flex-wrap justify-center gap-2 py-6">
          {grid.cells.map((c) => (
            <DayCell key={c.day} label={month?.name ?? String(c.date)} wide day={c.day} {...{ today, selected, events, cal }} onSelect={props.onSelect} />
          ))}
          <p className="w-full text-center text-xs text-muted-foreground">A festival day outside the {cal.weekMode === 'perMonth' ? 'tendays' : 'weeks'}.</p>
        </div>
      ) : (
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))` }}>
          {headers.map((w, i) => (
            <div key={i} className="truncate pb-1 text-center text-[11px] text-muted-foreground" title={w}>
              {continuousWeeks ? w.slice(0, 3) : i + 1}
            </div>
          ))}
          {Array.from({ length: grid.lead }, (_, i) => (
            <div key={`lead-${i}`} />
          ))}
          {grid.cells.map((c) => (
            <DayCell key={c.day} label={String(c.date)} day={c.day} {...{ today, selected, events, cal }} onSelect={props.onSelect} />
          ))}
        </div>
      )}
    </section>
  )
}

function DayCell({
  label,
  day,
  today,
  selected,
  events,
  cal,
  wide,
  onSelect
}: {
  label: string
  day: number
  today: number
  selected: number
  events: ReturnType<typeof useCalendarEvents.getState>['items']
  cal: CalendarConfig
  wide?: boolean
  onSelect(day: number): void
}) {
  const here = eventsOn(cal, events, day)
  return (
    <button
      onClick={() => onSelect(day)}
      aria-pressed={selected === day}
      aria-label={formatDate(cal, dayToDate(cal, day))}
      className={cn(
        'flex min-h-16 cursor-pointer flex-col items-start gap-0.5 rounded-md border p-1.5 text-left text-xs transition-colors',
        wide && 'min-w-40',
        day === today ? 'border-primary bg-primary/10' : 'border-border/60 bg-background/40 hover:border-input',
        selected === day && 'ring-2 ring-primary/60',
        day < today && 'opacity-70'
      )}
    >
      <span className={cn('font-medium', day === today && 'text-primary')}>{label}</span>
      {here.slice(0, 2).map((e) => (
        <span key={e.id} className="w-full truncate rounded bg-secondary px-1 text-[10px]">
          {e.title}
        </span>
      ))}
      {here.length > 2 && <span className="text-[10px] text-muted-foreground">+{here.length - 2} more</span>}
    </button>
  )
}

function DayPanel({ cal, day, today, minuteOfDay }: { cal: CalendarConfig; day: number; today: number; minuteOfDay: number }) {
  const events = useCalendarEvents((s) => s.items)
  const { create, update, remove } = useCalendarEvents.getState()
  const [title, setTitle] = useState('')
  const here = eventsOn(cal, events, day)
  const upcoming = upcomingEvents(cal, events, today + 1, 30)
  const date = dayToDate(cal, day)
  const diff = day - today

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4" data-testid="calendar-day">
      <div>
        <h2 className="font-display text-base font-semibold">{formatDate(cal, date, { weekday: true })}</h2>
        <p className="text-xs text-muted-foreground">
          {diff === 0 ? 'Today' : diff > 0 ? `In ${diff} day${diff === 1 ? '' : 's'}` : `${-diff} day${diff === -1 ? '' : 's'} ago`}
        </p>
      </div>
      {diff !== 0 && (
        <Button size="sm" variant="secondary" onClick={() => setGameTime(day * MINUTES_PER_DAY + minuteOfDay)}>
          Jump to this day
        </Button>
      )}
      <div className="flex flex-col gap-2">
        {here.length === 0 && <p className="text-xs text-muted-foreground">Nothing noted on this day.</p>}
        {here.map((e) => (
          <div key={e.id} className="flex flex-col gap-1.5 rounded-lg border border-border bg-background/40 p-2">
            <div className="flex items-center gap-1">
              <Input aria-label="Event title" value={e.title} onChange={(ev) => update(e.id, { title: ev.target.value })} className="h-7 flex-1" />
              <Button
                size="icon-sm"
                variant={e.yearly ? 'secondary' : 'ghost'}
                title={e.yearly ? 'Repeats every year' : 'One-off (click to repeat yearly)'}
                aria-label="Repeat yearly"
                onClick={() => update(e.id, { yearly: !e.yearly }, true)}
              >
                <Repeat />
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Delete event" onClick={() => void remove(e.id)}>
                <Trash2 />
              </Button>
            </div>
            <Textarea aria-label="Event notes" rows={2} value={e.notes} placeholder="Notes" onChange={(ev) => update(e.id, { notes: ev.target.value })} />
          </div>
        ))}
        <form
          className="flex gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            if (!title.trim()) return
            void create({ title: title.trim(), day })
            setTitle('')
          }}
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add an event, deadline, festival…" aria-label="New event" className="h-8" />
          <Button size="icon-sm" type="submit" aria-label="Add event" disabled={!title.trim()}>
            <Plus />
          </Button>
        </form>
      </div>
      <div className="border-t border-border pt-3">
        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Next 30 days</h3>
        {upcoming.length === 0 && <p className="text-xs text-muted-foreground">Nothing coming up.</p>}
        <ul className="flex flex-col gap-1 text-sm">
          {upcoming.slice(0, 12).map(({ day: d, event }) => (
            <li key={`${d}-${event.id}`} className="flex gap-2">
              <span className="w-14 shrink-0 text-xs text-muted-foreground">in {d - today}d</span>
              <span className="truncate">{event.title}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function CalendarSettings({ cal, minutes }: { cal: CalendarConfig; minutes: number }) {
  const todayWeekday = dayToDate(cal, Math.floor(minutes / MINUTES_PER_DAY)).weekday
  const patch = (p: Partial<CalendarConfig>) => setCalendar({ ...cal, ...p, preset: p.preset ?? 'custom' })
  const [weekdays, setWeekdays] = useState(cal.weekdays.join(', '))

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card/60 p-4" data-testid="calendar-settings">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-preset">Preset</Label>
          <NativeSelect
            id="cal-preset"
            className="h-8 w-56"
            value={cal.preset}
            onChange={(e) => {
              const id = e.target.value as keyof typeof CALENDAR_PRESETS
              if (id === 'custom') {
                patch({ preset: 'custom' })
                return
              }
              // The clock keeps its minute count, so the date reads differently afterwards: set it if needed.
              const next = CALENDAR_PRESETS[id]()
              setCalendar(next)
              setWeekdays(next.weekdays.join(', '))
            }}
          >
            <option value="harptos">Calendar of Harptos (Forgotten Realms)</option>
            <option value="gregorian">Gregorian (real world)</option>
            <option value="custom">Custom</option>
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-name">Name</Label>
          <Input id="cal-name" className="h-8 w-48" value={cal.name} onChange={(e) => patch({ name: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-suffix">Year suffix</Label>
          <Input id="cal-suffix" className="h-8 w-20" value={cal.yearSuffix} onChange={(e) => patch({ yearSuffix: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="cal-leap">Leap years</Label>
          <NativeSelect id="cal-leap" className="h-8 w-40" value={cal.leapRule} onChange={(e) => patch({ leapRule: e.target.value as CalendarConfig['leapRule'] })}>
            {LEAP_RULES.map((r) => (
              <option key={r} value={r}>
                {r === 'none' ? 'None' : r === 'every4' ? 'Every 4 years' : 'Gregorian rule'}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex items-center gap-2 pb-1.5">
          <Switch
            id="cal-week"
            checked={cal.weekMode === 'perMonth'}
            onCheckedChange={(v) => patch({ weekMode: v ? 'perMonth' : 'continuous' })}
          />
          <Label htmlFor="cal-week">Each month starts a new week</Label>
        </div>
      </div>
      {cal.weekMode === 'continuous' && cal.weekdays.length > 0 && todayWeekday !== null && (
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="cal-today-weekday">Today is a</Label>
            <NativeSelect
              id="cal-today-weekday"
              className="h-8 w-44"
              value={todayWeekday}
              onChange={(e) => setCalendar(withWeekdayAt(cal, minutes, Number(e.target.value)))}
            >
              {cal.weekdays.map((w, i) => (
                <option key={i} value={i}>
                  {w}
                </option>
              ))}
            </NativeSelect>
          </div>
          <span className="pb-2 text-xs text-muted-foreground">Shifts the weeks so today falls on that day.</span>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor="cal-weekdays">Weekdays (comma-separated)</Label>
        <Input
          id="cal-weekdays"
          value={weekdays}
          onChange={(e) => setWeekdays(e.target.value)}
          onBlur={() => patch({ weekdays: weekdays.split(',').map((w) => w.trim()).filter(Boolean) })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Months</Label>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {cal.months.map((m, i) => (
            <div key={i} className="flex items-center gap-1">
              <Input
                aria-label={`Month ${i + 1} name`}
                className="h-8 flex-1"
                value={m.name}
                onChange={(e) => patch({ months: cal.months.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
              />
              <Input
                aria-label={`Month ${i + 1} days`}
                type="number"
                min={0}
                max={400}
                className="h-8 w-16"
                value={m.days}
                onChange={(e) =>
                  patch({ months: cal.months.map((x, j) => (j === i ? { ...x, days: Math.max(0, Math.min(400, Math.floor(Number(e.target.value) || 0))) } : x)) })
                }
              />
              <Button
                size="icon-sm"
                variant={m.intercalary ? 'secondary' : 'ghost'}
                title="Festival day outside the weeks"
                aria-label="Festival"
                onClick={() => patch({ months: cal.months.map((x, j) => (j === i ? { ...x, intercalary: !x.intercalary } : x)) })}
              >
                <Sun />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Remove month"
                disabled={cal.months.length <= 1}
                onClick={() => patch({ months: cal.months.filter((_, j) => j !== i) })}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
        <Button size="sm" variant="ghost" className="self-start" onClick={() => patch({ months: [...cal.months, { name: `Month ${cal.months.length + 1}`, days: 30 }] })}>
          <Plus /> Add month
        </Button>
        <p className="text-xs text-muted-foreground">
          Changing months or leap years re-reads the current time with the new calendar; check the date afterwards.
        </p>
      </div>
    </section>
  )
}
