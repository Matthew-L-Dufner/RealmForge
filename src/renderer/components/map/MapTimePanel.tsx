import { CalendarClock, Hexagon, MapPin, Undo2 } from 'lucide-react'
import { useMemo } from 'react'
import { minutesToDate, normalizeCalendar } from '@shared/calendar'
import type { MarkerKind } from '@shared/domain'
import { formatMarkerDate, mapTimeline, windowLabel, type MarkerDate } from '@shared/markerVersions'
import { useMaps } from '../../stores/mapStore'
import { useMarkerCalendar, useMarkerDates, useMarkerDay } from '../../stores/markerTime'
import { usePastLock } from '../../stores/pastLock'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Label } from '../ui/input'
import { FloatingPanel } from './FloatingPanel'
import { MarkerDateInput, markerName, openMarker, useDayLabel, useEras, type MarkerRow } from './MarkerTime'

const KIND_ICON = { pin: MapPin, zone: Hexagon } as const

function Item({ kind, name, detail, onOpen }: { kind: MarkerKind; name: string; detail: string; onOpen(): void }) {
  const Icon = KIND_ICON[kind]
  return (
    <button
      onClick={onOpen}
      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-accent"
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground">{detail}</span>
    </button>
  )
}

/**
 * *Map over time* (H): the day the map shows (the campaign's clock, or a date picked on the World pages),
 * the pins and zones that change over time, and what the open campaign changed or removed (Phase 23).
 */
export function MapTimePanel({ onClose }: { onClose(): void }) {
  const pinRows = useMaps((s) => s.pinRows)
  const zoneRows = useMaps((s) => s.zoneRows)
  const backToWorld = useMaps((s) => s.backToWorld)
  const campaign = useActiveCampaign()
  const campaigns = useWorld((s) => s.session?.campaigns ?? [])
  const worldDate = useMarkerDates((s) => s.worldDate)
  const setWorldDate = useMarkerDates((s) => s.setWorldDate)
  const past = usePastLock((s) => !!s.view)
  const cal = useMarkerCalendar()
  const day = useMarkerDay()
  const today = useDayLabel()
  const eras = useEras()

  const lists = useMemo(
    () =>
      (['pin', 'zone'] as const).map((kind) => ({
        kind,
        ...mapTimeline<MarkerRow>(kind === 'pin' ? pinRows : zoneRows, campaign?.id ?? null, day, eras)
      })),
    [pinRows, zoneRows, campaign?.id, day, eras]
  )
  const changing = lists.flatMap((l) => l.changing.map((s) => ({ kind: l.kind, s })))
  const absent = lists.flatMap((l) => l.absent.map((s) => ({ kind: l.kind, s })))
  const own = lists.flatMap((l) => l.own.map((r) => ({ kind: l.kind, r })))
  const removed = lists.flatMap((l) => l.removed.map((r) => ({ kind: l.kind, r })))

  // On the World pages, each campaign's today is one click away.
  const todays = campaigns.map((c) => {
    const ccal = normalizeCalendar(c.calendar)
    const d = minutesToDate(ccal, c.gameTime ?? ccal.start)
    return { id: c.id, name: c.name, date: { year: d.year, month: d.monthIndex, day: d.day } satisfies MarkerDate }
  })

  return (
    <FloatingPanel id="time" title="Map over time" icon={<CalendarClock className="size-4 shrink-0 text-primary" />} onClose={onClose} closeLabel="Close map over time" testId="time-panel">
      <div className="-mr-2 flex max-h-[65vh] flex-col gap-3 overflow-y-auto pr-2 text-sm">
        {campaign ? (
          <div className="flex flex-col gap-1">
            <Label>Showing</Label>
            <div className="text-sm" data-testid="time-today">
              {today}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {past
                ? 'The past view shows the map as it was then.'
                : `${campaign.name}’s clock: pins and zones change as it passes their dates.`}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label>Show the map on</Label>
            <MarkerDateInput value={worldDate} calendar={cal} placeholder="Year" onChange={setWorldDate} />
            <div className="flex flex-wrap gap-1">
              {worldDate && (
                <Button variant="ghost" size="sm" onClick={() => setWorldDate(null)}>
                  The beginning
                </Button>
              )}
              {todays.map((t) => (
                <Button key={t.id} variant="secondary" size="sm" title={formatMarkerDate(t.date, cal)} onClick={() => setWorldDate(t.date)}>
                  {t.name}’s today
                </Button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground" data-testid="time-today">
              Showing {today}. {worldDate ? '' : 'Items with a start date show once you pick a date.'}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-0.5">
          <Label>Changes over time</Label>
          {changing.length === 0 ? (
            own.length + removed.length > 0 ? (
              <p className="text-[11px] text-muted-foreground">Nothing else on this map changes over time.</p>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Nothing on this map changes yet. Open a pin or zone and use <em>Over time</em> to give it dates or a later version.
              </p>
            )
          ) : (
            changing.map(({ kind, s }) => (
              <Item
                key={s.key}
                kind={kind}
                name={markerName(s.shown!)}
                detail={s.next ? `changes ${formatMarkerDate(s.next, cal)}` : windowLabel(s.shown!, cal, eras)}
                onOpen={() => openMarker(kind, s.shown!.id)}
              />
            ))
          )}
        </div>

        {absent.length > 0 && (
          <div className="flex flex-col gap-0.5">
            <Label>Not on the map on {today}</Label>
            {absent.map(({ kind, s }) => {
              const first = s.versions[0]!
              return (
                <Item
                  key={s.key}
                  kind={kind}
                  name={markerName(first)}
                  detail={s.next ? `from ${formatMarkerDate(s.next, cal)}` : windowLabel(s.versions[s.versions.length - 1]!, cal, eras)}
                  onOpen={() => openMarker(kind, first.id)}
                />
              )
            })}
          </div>
        )}

        {campaign && (own.length > 0 || removed.length > 0) && (
          <div className="flex flex-col gap-0.5 border-t border-border pt-2.5">
            {own.length > 0 && <Label>Changed for {campaign.name}</Label>}
            {own.map(({ kind, r }) => (
              <Item key={r.id} kind={kind} name={markerName(r)} detail="own version" onOpen={() => openMarker(kind, r.id)} />
            ))}
            {removed.length > 0 && <Label className="mt-1.5">Removed from {campaign.name}</Label>}
            {removed.map(({ kind, r }) => (
              <div key={r.id} className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <Item kind={kind} name={markerName(r)} detail="" onOpen={() => openMarker(kind, r.id)} />
                </div>
                <Button variant="ghost" size="sm" className="shrink-0 px-2" disabled={past} onClick={() => void backToWorld(kind, r.id)} aria-label={`Bring back ${markerName(r)}`}>
                  <Undo2 /> Bring back
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </FloatingPanel>
  )
}
