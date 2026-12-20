import { CalendarDays, FileUp, Flag, Hourglass, MapPin, PartyPopper, Plus, Settings2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { compareToDate, eraOf, formatHistoryDate, sortHistory, type HistoryEventCreate, type HistoryEventRecord, type HistoryKind } from '@shared/history'
import { docToPlainText } from '@shared/richtext'
import { useCalendarImport } from '../components/calendar/CalendarImportDialog'
import { CalendarSettings } from '../components/calendar/CalendarSettings'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { HISTORY_ICON, HistoryEditor, useCampaignTodays } from '../components/history/HistoryEditor'
import { Button } from '../components/ui/button'
import { matchesQuery } from '../lib/entities'
import { useHistory } from '../stores/codexStores'
import { HISTORY_COLOR } from '../stores/entityIndex'
import { usePastLock } from '../stores/pastLock'
import { useGameClock } from '../stores/gameClock'
import { useWorld } from '../stores/worldStore'
import { harptos } from '@shared/calendar'

type Row = { type: 'entry'; entry: HistoryEventRecord; indent: number } | { type: 'today'; id: string; name: string; own: boolean; label: string }

/**
 * World History: the world's timeline (events dated to the day, month, year or only their era,
 * eras spanning years) and its yearly holidays, with where each campaign's today falls, plus
 * the world calendar they are dated in.
 */
export function HistoryPage() {
  const { items, selectedId, select, create } = useHistory()
  const cal = useWorld((s) => s.session?.world.calendar) ?? harptos()
  const updateWorld = useWorld((s) => s.updateWorld)
  const todays = useCampaignTodays()
  const clock = useGameClock()
  const inPast = usePastLock((s) => !!s.view)
  const calendarImport = useCalendarImport(clock?.minutes ?? null)
  const [query, setQuery] = useState('')
  const [calendarOpen, setCalendarOpen] = useState(false)
  const selected = items.find((e) => e.id === selectedId)

  const { timeline, holidays } = useMemo(() => {
    const q = query.trim()
    const sorted = sortHistory(items)
    const hit = (e: HistoryEventRecord) => !q || matchesQuery(`${e.title} ${formatHistoryDate(e, cal, items)} ${docToPlainText(e.content)}`, q)
    const dated = sorted.filter((e) => e.kind !== 'holiday' && hit(e))
    const rows: Row[] = []
    const markers = q ? [] : todays.map((t) => ({ ...t, placed: false }))
    for (const e of dated) {
      // A campaign's today goes before the first entry that is still ahead of it.
      for (const m of markers) {
        if (!m.placed && compareToDate(e, m.date) === -1) {
          rows.push({ type: 'today', id: m.id, name: m.name, own: m.own, label: formatHistoryDate({ ...e, kind: 'event', precision: 'day', year: m.date.year, month: m.date.monthIndex, day: m.date.day, endYear: null }, cal) })
          m.placed = true
        }
      }
      rows.push({ type: 'entry', entry: e, indent: e.kind === 'event' && eraOf(e, items) ? 1 : 0 })
    }
    for (const m of markers) {
      if (!m.placed && dated.length) {
        rows.push({ type: 'today', id: m.id, name: m.name, own: m.own, label: formatHistoryDate({ ...dated[0]!, kind: 'event', precision: 'day', year: m.date.year, month: m.date.monthIndex, day: m.date.day, endYear: null }, cal) })
      }
    }
    return { timeline: rows, holidays: sorted.filter((e) => e.kind === 'holiday' && hit(e)) }
  }, [items, query, cal, todays])

  const add = async (kind: HistoryKind) => {
    const year = todays[0]?.date.year ?? null
    const input: HistoryEventCreate =
      kind === 'holiday'
        ? { kind, title: 'New holiday', month: 0, day: 1 }
        : kind === 'era'
          ? { kind, title: 'New era', year: year ?? 0 }
          : { kind, title: 'New event', precision: 'year', year: year ?? 0 }
    const e = await create(input)
    if (e) {
      setCalendarOpen(false)
      select(e.id)
    }
  }

  const entryItem = (e: HistoryEventRecord, indent = 0): ReactNode => {
    const Icon = HISTORY_ICON[e.kind]
    return (
      <ListItem
        key={e.id}
        indent={indent}
        active={e.id === selectedId && !calendarOpen}
        onClick={() => {
          setCalendarOpen(false)
          select(e.id)
        }}
        icon={<Icon className="size-4 shrink-0" style={{ color: e.kind === 'era' ? 'var(--color-primary)' : HISTORY_COLOR }} />}
        title={<span className={e.kind === 'era' ? 'font-semibold' : undefined}>{e.title || 'Untitled'}</span>}
        subtitle={formatHistoryDate(e, cal, items)}
      />
    )
  }

  return (
    <>
      {calendarImport.dialog}
      <MasterDetail
        title="World History"
        icon={<Hourglass className="size-4 text-primary" />}
        query={query}
        onQuery={setQuery}
        searchPlaceholder="Search events, eras, holidays…"
        actions={
          <>
            <Button
              size="icon-sm"
              variant={calendarOpen ? 'secondary' : 'ghost'}
              aria-label="World calendar"
              title={`World calendar: ${cal.name}`}
              onClick={() => setCalendarOpen((v) => !v)}
            >
              <Settings2 />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="New event" title="New event" onClick={() => void add('event')}>
              <Plus />
            </Button>
          </>
        }
        filters={
          <div className="flex gap-1" data-testid="history-add">
            <Button size="sm" variant="ghost" className="h-7 flex-1 px-1 text-xs" onClick={() => void add('event')}>
              <Flag /> Event
            </Button>
            <Button size="sm" variant="ghost" className="h-7 flex-1 px-1 text-xs" onClick={() => void add('era')}>
              <Hourglass /> Era
            </Button>
            <Button size="sm" variant="ghost" className="h-7 flex-1 px-1 text-xs" onClick={() => void add('holiday')}>
              <PartyPopper /> Holiday
            </Button>
          </div>
        }
        list={
          items.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted-foreground">Nothing in this world’s history yet.</p>
          ) : (
            <div data-testid="history-list">
              {timeline.length > 0 && <ListGroupLabel count={timeline.filter((r) => r.type === 'entry').length}>Timeline</ListGroupLabel>}
              {timeline.map((r) =>
                r.type === 'entry' ? (
                  entryItem(r.entry, r.indent)
                ) : (
                  <div
                    key={`today-${r.id}`}
                    className="my-1 flex items-center gap-1.5 border-y border-primary/40 bg-primary/5 px-2 py-1 text-[11px] text-primary"
                    data-testid="history-today"
                    title={r.own ? 'This campaign keeps its own calendar: its year may not line up with the world calendar.' : undefined}
                  >
                    <MapPin className="size-3 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      Today in {r.name}
                      {r.own ? ' (own calendar)' : ''}
                    </span>
                    <span className="shrink-0 text-muted-foreground">{r.label}</span>
                  </div>
                )
              )}
              {holidays.length > 0 && <ListGroupLabel count={holidays.length}>Every year</ListGroupLabel>}
              {holidays.map((e) => entryItem(e))}
            </div>
          )
        }
        detail={
          calendarOpen ? (
            <div className="mx-auto flex max-w-4xl flex-col gap-3 p-6" data-testid="world-calendar">
              <div className="flex flex-wrap items-center gap-2">
                <CalendarDays className="size-4 text-primary" />
                <h2 className="font-display text-base font-semibold">World calendar</h2>
                <span className="text-xs text-muted-foreground">{cal.name}</span>
                <span className="flex-1" />
                <Button size="sm" variant="ghost" disabled={inPast} onClick={() => void calendarImport.pick()}>
                  <FileUp /> Import calendar…
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                World History is dated in this calendar, and every campaign that doesn’t keep its own calendar reads its dates in it (each with its own today).
              </p>
              <CalendarSettings cal={cal} minutes={null} onChange={(calendar) => void updateWorld({ calendar })} />
            </div>
          ) : selected ? (
            <HistoryEditor key={selected.id} entry={selected} />
          ) : (
            <EmptyDetail
              icon={<Hourglass />}
              title="World History"
              body="The world’s past: events dated to the day, the month, the year or only their era, eras that span years, and holidays that come every year. Link pages and NPCs with [[ ]]; they show what happened to them under “In world history”. Shared by every campaign in this world."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => void add('event')}>
                    <Flag /> New event
                  </Button>
                  <Button variant="outline" onClick={() => void add('era')}>
                    <Hourglass /> New era
                  </Button>
                  <Button variant="outline" onClick={() => void add('holiday')}>
                    <PartyPopper /> New holiday
                  </Button>
                </div>
              }
            />
          )
        }
      />
    </>
  )
}
