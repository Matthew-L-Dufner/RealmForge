import { CalendarClock, Globe2, Plus, Swords, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { formatYear, type CalendarConfig } from '@shared/calendar'
import type { MarkerKind, PinRecord, ZoneRecord } from '@shared/domain'
import {
  campaignVersionOf,
  erasFrom,
  formatMarkerDate,
  markerDateOf,
  markersAt,
  normalizeMarkerDate,
  seriesOf,
  seriesVersions,
  splitWindow,
  windowLabel,
  windowOf,
  type EraSpan,
  type MarkerDate
} from '@shared/markerVersions'
import { cn } from '../../lib/utils'
import { useHistory } from '../../stores/codexStores'
import { useMaps } from '../../stores/mapStore'
import { useMarkerCalendar, useMarkerDay } from '../../stores/markerTime'
import { usePastLock } from '../../stores/pastLock'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect } from '../ui/input'

export type MarkerRow = PinRecord | ZoneRecord

export const markerName = (r: MarkerRow) => ('title' in r ? r.title : r.name) || ('title' in r ? 'Untitled pin' : 'Untitled zone')

/** Opens the drawer of a pin or zone row. */
export function openMarker(kind: MarkerKind, id: string) {
  useUi.getState().openDrawer(kind === 'pin' ? { kind: 'pin', pinId: id } : { kind: 'zone', zoneId: id })
}

export function useEras(): EraSpan[] {
  const history = useHistory((s) => s.items)
  return useMemo(() => erasFrom(history), [history])
}

/** The day markers are shown for, in words ("the beginning" before the World pages pick one). */
export function useDayLabel(): string {
  const day = useMarkerDay()
  const cal = useMarkerCalendar()
  return day ? formatMarkerDate(markerDateOf(day), cal) : 'the beginning'
}

/**
 * A date in the calendar: a year, then optionally a month, then optionally a day. Empty year = no date.
 * Typed values are taken when the field is left (or Enter), so a half-typed year never moves anything.
 */
export function MarkerDateInput({
  id,
  value,
  calendar,
  onChange,
  disabled,
  placeholder = 'Year'
}: {
  id?: string
  value: MarkerDate | null
  calendar: CalendarConfig
  onChange(d: MarkerDate | null): void
  disabled?: boolean
  placeholder?: string
}) {
  const [year, setYear] = useState(value ? String(value.year) : '')
  const [day, setDay] = useState(value?.day ? String(value.day) : '')
  useEffect(() => {
    setYear(value ? String(value.year) : '')
    setDay(value?.day ? String(value.day) : '')
  }, [value?.year, value?.month, value?.day])
  const month = value?.month ?? null
  const days = month !== null ? (calendar.months[month]?.days ?? 30) : 0
  const commit = (y: string, m: number | null, d: string) => {
    const next = y.trim() === '' ? null : normalizeMarkerDate({ year: Number(y), month: m, day: d.trim() === '' ? null : Number(d) })
    const same = JSON.stringify(next) === JSON.stringify(value)
    if (!same) onChange(next)
    else {
      setYear(value ? String(value.year) : '')
      setDay(value?.day ? String(value.day) : '')
    }
  }
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
  }
  return (
    <div className="flex items-center gap-1.5">
      <Input
        id={id}
        inputMode="numeric"
        className="h-8 w-16 text-xs"
        value={year}
        placeholder={placeholder}
        disabled={disabled}
        aria-label="Year"
        onChange={(e) => setYear(e.target.value.replace(/[^0-9-]/g, ''))}
        onBlur={() => commit(year, month, day)}
        onKeyDown={onKey}
      />
      <NativeSelect
        className="h-8 min-w-0 flex-1 text-xs"
        value={month === null ? '' : String(month)}
        disabled={disabled || year.trim() === ''}
        aria-label="Month"
        onChange={(e) => commit(year, e.target.value === '' ? null : Number(e.target.value), e.target.value === '' ? '' : day)}
      >
        <option value="">Whole year</option>
        {calendar.months.map((m, i) => (
          <option key={i} value={i}>
            {m.name}
          </option>
        ))}
      </NativeSelect>
      <Input
        inputMode="numeric"
        className="h-8 w-14 text-xs"
        value={day}
        placeholder="Day"
        disabled={disabled || month === null}
        aria-label="Day"
        max={days || undefined}
        onChange={(e) => setDay(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={() => commit(year, month, day)}
        onKeyDown={onKey}
      />
    </div>
  )
}

/** "From 2 Hammer 1352 DR" → "from 2 Hammer 1352 DR": only the first letter, so month and era names keep theirs. */
const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1)

/**
 * *Over time* in the pin and zone drawers (Phase 23): when a world item is on the map (dates or an era),
 * its versions, adding a later one, and the open campaign's own version or removal.
 */
export function MarkerTimeSection({ kind, row }: { kind: MarkerKind; row: MarkerRow }) {
  const rows = useMaps((s) => (kind === 'pin' ? s.pinRows : s.zoneRows)) as MarkerRow[]
  const shown = useMaps((s) => (kind === 'pin' ? s.pins : s.zones)) as MarkerRow[]
  const updatePin = useMaps((s) => s.updatePin)
  const updateZone = useMaps((s) => s.updateZone)
  const addVersion = useMaps((s) => s.addVersion)
  const campaignVersion = useMaps((s) => s.campaignVersion)
  const backToWorld = useMaps((s) => s.backToWorld)
  const closeDrawer = useUi((s) => s.closeDrawer)
  const toast = useUi((s) => s.toast)
  const campaign = useActiveCampaign()
  const cal = useMarkerCalendar()
  const day = useMarkerDay()
  const today = useDayLabel()
  const eras = useEras()
  const past = usePastLock((s) => !!s.view)
  const [laterAt, setLaterAt] = useState<MarkerDate | null>(null)

  const noun = kind === 'pin' ? 'pin' : 'zone'
  const isShown = shown.some((r) => r.id === row.id)
  const key = seriesOf(row)
  const worldRows = rows.filter((r) => r.campaignId === null)
  const versions = seriesVersions(worldRows, key, eras)
  const set = (patch: Partial<Pick<MarkerRow, 'validFrom' | 'validUntil' | 'eraId'>>) =>
    kind === 'pin' ? updatePin(row.id, patch) : updateZone(row.id, patch)

  // A campaign's own item (not a version of a world one) has no dates: it is part of that campaign's story.
  if (row.campaignId !== null && !row.baseId) return null

  // The open campaign's own version of a world item.
  if (row.campaignId !== null) {
    const worldNow = markersAt(worldRows, null, day, eras).find((r) => seriesOf(r) === key)
    const name = campaign?.name ?? 'this campaign'
    return (
      <section className="flex flex-col gap-2 rounded-lg border border-border bg-background/40 px-3 py-2.5" data-testid="marker-time">
        <div className="flex items-center gap-2 text-sm">
          <Swords className="size-4 text-primary" />
          <span>{row.removed ? `Removed from ${name}` : `${name}’s own version`}</span>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {row.removed
            ? `The world’s ${noun} doesn’t show in this campaign, whatever the date.`
            : `This campaign shows this version whatever the date; other campaigns see the world’s${worldNow ? ` (“${markerName(worldNow)}”, ${lowerFirst(windowLabel(worldNow, cal, eras))})` : ''}.`}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            disabled={past}
            onClick={async () => {
              await backToWorld(kind, row.id)
              const now = useMaps.getState()[kind === 'pin' ? 'pins' : 'zones'].find((r) => seriesOf(r) === key)
              if (now) openMarker(kind, now.id)
              else closeDrawer()
            }}
          >
            <Undo2 /> {row.removed ? 'Bring it back' : 'Back to the world version'}
          </Button>
          {!row.removed && (
            <Button
              variant="ghost"
              size="sm"
              disabled={past}
              onClick={async () => {
                if (await campaignVersion(kind, row.id, true)) {
                  closeDrawer()
                  toast(`Removed from ${name}: Map over time (H) can bring it back`, 'success')
                }
              }}
            >
              Remove from this campaign
            </Button>
          )}
        </div>
      </section>
    )
  }

  // A world item.
  const w = windowOf(row, eras)
  const era = row.eraId ? eras.find((e) => e.id === row.eraId) : undefined
  const fromDay = day ? markerDateOf(day) : null
  const suggested = fromDay && splitWindow(row, fromDay, eras) ? fromDay : null
  const later = laterAt ?? suggested
  const canSplit = !!later && !!splitWindow(row, later, eras)
  const own = campaign ? campaignVersionOf(rows, key, campaign.id) : null

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-background/40 px-3 py-2.5" data-testid="marker-time">
      <div className="flex items-center gap-2 text-sm">
        <CalendarClock className="size-4 text-primary" />
        <span>Over time</span>
        <span className="ml-auto text-[11px] text-muted-foreground">{windowLabel(row, cal, eras)}</span>
      </div>
      {!isShown && (
        <p className="rounded-md bg-primary/10 px-2 py-1.5 text-[11px] text-primary" data-testid="marker-not-shown">
          Not on the map on {today}: this version is {lowerFirst(windowLabel(row, cal, eras))}.
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${row.id}-era`}>Lasts</Label>
        <NativeSelect
          id={`${row.id}-era`}
          className="h-8 text-xs"
          value={row.eraId ?? ''}
          disabled={past}
          onChange={(e) => set({ eraId: e.target.value || null })}
        >
          <option value="">Between dates</option>
          {eras.map((e) => (
            <option key={e.id} value={e.id}>
              During {e.title}
            </option>
          ))}
        </NativeSelect>
        {era ? (
          <p className="text-[11px] text-muted-foreground">
            Follows the era in World History
            {era.year !== null ? ` (${formatYear(cal, era.year)}${era.endYear !== null ? ` to ${formatYear(cal, era.endYear)}` : ' onwards'})` : ''}: change its years
            there and the {noun} moves with them.
          </p>
        ) : (
          <div className="grid grid-cols-[3.5rem_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
            <span className="text-muted-foreground">From</span>
            <MarkerDateInput value={row.validFrom} calendar={cal} disabled={past} placeholder="Always" onChange={(d) => set({ validFrom: d })} />
            <span className="text-muted-foreground">Until</span>
            <MarkerDateInput value={row.validUntil} calendar={cal} disabled={past} placeholder="Ever" onChange={(d) => set({ validUntil: d })} />
          </div>
        )}
        {!era && <p className="text-[11px] text-muted-foreground">“Until” is the first day it’s gone. Leave both empty for always.</p>}
      </div>

      {versions.length > 1 && (
        <div className="flex flex-col gap-1">
          <Label>Versions</Label>
          {versions.map((v) => {
            const on = shown.some((r) => r.id === v.id)
            return (
              <button
                key={v.id}
                onClick={() => openMarker(kind, v.id)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1 text-left text-xs',
                  v.id === row.id ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
                )}
              >
                <span className="min-w-0 flex-1 truncate">{markerName(v)}</span>
                <span className="shrink-0 text-muted-foreground">{windowLabel(v, cal, eras)}</span>
                {on && <span className="shrink-0 rounded bg-success/20 px-1 text-[10px] text-success">shown</span>}
              </button>
            )
          })}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label>Add a later version</Label>
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <MarkerDateInput value={later} calendar={cal} disabled={past} placeholder="From year" onChange={setLaterAt} />
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={past || !canSplit}
            title={canSplit ? undefined : `Pick a date inside this version (${lowerFirst(windowLabel(row, cal, eras))})`}
            onClick={async () => {
              if (!later) return
              const id = await addVersion(kind, row.id, later)
              setLaterAt(null)
              if (id) {
                openMarker(kind, id)
                toast(`The new version starts ${formatMarkerDate(later, cal)}: change it here`, 'success')
              }
            }}
          >
            <Plus /> Add
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          This version then ends that day, and a copy you can move, rename or reshape takes over{w.until ? ` until ${formatMarkerDate(w.until, cal)}` : ''}.
        </p>
      </div>

      {campaign && (
        <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
          <div className="flex items-center gap-2 text-xs">
            <Globe2 className="size-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">In {campaign.name}</span>
          </div>
          {!own && (
            <p className="text-[11px] text-muted-foreground" data-testid="marker-world-note">
              This is the world’s {noun}: what you change here, every campaign sees. To change it only in {campaign.name}, make its own version.
            </p>
          )}
          {own ? (
            <div className="flex flex-wrap gap-1.5">
              <span className="w-full text-[11px] text-muted-foreground">
                {own.removed ? 'This campaign has removed it.' : 'This campaign has its own version, shown instead of the world’s.'}
              </span>
              {!own.removed && (
                <Button variant="secondary" size="sm" onClick={() => openMarker(kind, own.id)}>
                  Open its version
                </Button>
              )}
              <Button variant="ghost" size="sm" disabled={past} onClick={() => void backToWorld(kind, own.id)}>
                <Undo2 /> {own.removed ? 'Bring it back' : 'Back to the world version'}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={past}
                onClick={async () => {
                  const id = await campaignVersion(kind, row.id, false)
                  if (id) openMarker(kind, id)
                }}
              >
                Change for this campaign
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={past}
                onClick={async () => {
                  if (await campaignVersion(kind, row.id, true)) {
                    closeDrawer()
                    toast(`Removed from ${campaign.name}: Map over time (H) can bring it back`, 'success')
                  }
                }}
              >
                Remove from this campaign
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
