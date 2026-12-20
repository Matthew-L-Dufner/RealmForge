import { CalendarClock, ExternalLink, Flag, Hourglass, PartyPopper } from 'lucide-react'
import { useEffect, useState } from 'react'
import { harptos, minutesToDate, monthLength, type CalendarConfig } from '@shared/calendar'
import {
  compareToDate,
  eraOf,
  formatHistoryDate,
  HISTORY_KIND_LABEL,
  HISTORY_KINDS,
  HISTORY_PRECISION_LABEL,
  HISTORY_PRECISIONS,
  normalizeHistoryDates,
  type HistoryEventPatch,
  type HistoryEventRecord,
  type HistoryKind,
  type HistoryPrecision
} from '@shared/history'
import { docToPlainText } from '@shared/richtext'
import { cn } from '../../lib/utils'
import { useHistory } from '../../stores/codexStores'
import { openEntityPage } from '../../stores/entityIndex'
import { useWorld } from '../../stores/worldStore'
import { Backlinks } from '../codex/Backlinks'
import { DeleteButton, Field, TitleInput } from '../codex/common'
import { RichEditor } from '../editor/RichEditor'
import { ShowToPlayers } from '../playerView/ShowToPlayers'
import { Button } from '../ui/button'
import { Input, NativeSelect } from '../ui/input'

export const HISTORY_ICON: Record<HistoryKind, typeof Hourglass> = { event: Flag, era: Hourglass, holiday: PartyPopper }

/** Each campaign's today in its calendar (World History is dated in the world calendar). */
export function useCampaignTodays(): { id: string; name: string; own: boolean; date: ReturnType<typeof minutesToDate> }[] {
  const campaigns = useWorld((s) => s.session?.campaigns ?? [])
  return campaigns.map((c) => ({ id: c.id, name: c.name, own: c.ownCalendar, date: minutesToDate(c.calendar, c.gameTime ?? c.calendar.start) }))
}

/**
 * A year typed by hand: keeps what is being typed (an empty box, a lone minus sign) and saves
 * whole numbers as they come. `allowEmpty` saves an empty box as null on blur.
 */
function YearInput({ id, value, onCommit, allowEmpty = false, placeholder, ariaLabel }: {
  id?: string
  value: number | null
  onCommit(v: number | null): void
  allowEmpty?: boolean
  placeholder?: string
  ariaLabel?: string
}) {
  const [draft, setDraft] = useState(value === null ? '' : String(value))
  useEffect(() => setDraft(value === null ? '' : String(value)), [value])
  return (
    <Input
      id={id}
      inputMode="numeric"
      className="h-8 w-28"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => {
        const text = e.target.value
        setDraft(text)
        if (/^-?\d{1,7}$/.test(text.trim())) onCommit(Number(text.trim()))
      }}
      onBlur={() => {
        if (!draft.trim() && allowEmpty) onCommit(null)
        else setDraft(value === null ? '' : String(value))
      }}
    />
  )
}

function MonthSelect({ id, cal, value, year, onChange }: { id: string; cal: CalendarConfig; value: number; year: number; onChange(m: number): void }) {
  return (
    <NativeSelect id={id} className="h-8 w-44" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {cal.months.map((m, i) => (
        <option key={i} value={i} disabled={monthLength({ ...cal, dayOffset: 0 }, i, year) === 0}>
          {m.name}
        </option>
      ))}
    </NativeSelect>
  )
}

/** Editor for a World History event, era or holiday (its page and the entity drawer). */
export function HistoryEditor({ entry, compact = false, onDeleted }: { entry: HistoryEventRecord; compact?: boolean; onDeleted?(): void }) {
  const all = useHistory((s) => s.items)
  const update = useHistory((s) => s.update)
  const remove = useHistory((s) => s.remove)
  const cal = useWorld((s) => s.session?.world.calendar) ?? harptos()
  const todays = useCampaignTodays()
  const eras = all.filter((e) => e.kind === 'era' && e.id !== entry.id)
  const era = eraOf(entry, all)

  /** Date edits go through the same clean-up Main does, so what shows is what is saved. */
  const setDates = (patch: HistoryEventPatch) => update(entry.id, normalizeHistoryDates({ ...entry, ...patch }))
  const defaultYear = era?.year ?? todays[0]?.date.year ?? minutesToDate(cal, cal.start).year

  const setKind = async (kind: HistoryKind) => {
    if (kind === entry.kind) return
    const wasEra = entry.kind === 'era'
    if (kind === 'holiday') setDates({ kind, month: entry.month ?? 0, day: entry.day ?? 1 })
    else if (kind === 'era') setDates({ kind, year: entry.year ?? defaultYear })
    else setDates({ kind, precision: entry.year === null ? 'era' : 'year', year: entry.year ?? (eras.length ? null : defaultYear), eraId: eras[0]?.id ?? null })
    if (wasEra) {
      // Events dated only to this era lose that date in Main: read them again.
      await useHistory.getState().flush()
      await useHistory.getState().load()
    }
  }

  const setPrecision = (precision: HistoryPrecision) => {
    if (precision === 'era') setDates({ precision, eraId: entry.eraId ?? era?.id ?? eras[0]?.id ?? null })
    else setDates({ precision, year: entry.year ?? defaultYear, month: entry.month ?? 0, day: entry.day ?? 1 })
  }

  const year = entry.year ?? defaultYear
  const dayMax = Math.max(1, monthLength({ ...cal, dayOffset: 0 }, entry.month ?? 0, entry.kind === 'holiday' ? 1 : year))

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-5', compact ? '' : 'max-w-3xl p-6')} data-testid="history-editor">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {HISTORY_KINDS.map((k) => {
            const Icon = HISTORY_ICON[k]
            return (
              <button
                key={k}
                onClick={() => void setKind(k)}
                aria-pressed={entry.kind === k}
                className={cn(
                  'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                  entry.kind === k ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-accent'
                )}
              >
                <Icon className="size-3" />
                {HISTORY_KIND_LABEL[k]}
              </button>
            )
          })}
          <span className="ml-auto">
            <ShowToPlayers
              target={{ kind: 'history', id: entry.id }}
              title={entry.title}
              defaultText={`${formatHistoryDate(entry, cal, all)}\n\n${docToPlainText(entry.content)}`.trim().slice(0, 4000)}
            />
          </span>
        </div>
        <TitleInput
          value={entry.title}
          onChange={(title) => update(entry.id, { title })}
          placeholder={entry.kind === 'era' ? 'Era name' : entry.kind === 'holiday' ? 'Holiday name' : 'What happened'}
          ariaLabel="History title"
        />
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="history-date">
          <CalendarClock className="size-3.5" />
          {formatHistoryDate(entry, cal, all)}
          {era && entry.precision !== 'era' && <span>· {era.title}</span>}
        </p>
      </div>

      {/* Date */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-background/30 p-3">
        {entry.kind === 'event' && (
          <Field label="Dated" htmlFor="hist-precision">
            <NativeSelect id="hist-precision" className="h-8 w-40" value={entry.precision} onChange={(e) => setPrecision(e.target.value as HistoryPrecision)}>
              {HISTORY_PRECISIONS.map((p) => (
                <option key={p} value={p} disabled={p === 'era' && eras.length === 0}>
                  {HISTORY_PRECISION_LABEL[p]}
                  {p === 'era' && eras.length === 0 ? ' (add an era first)' : ''}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {(entry.kind === 'holiday' || (entry.kind === 'event' && entry.precision === 'day')) && (
          <Field label="Day" htmlFor="hist-day">
            <Input
              id="hist-day"
              type="number"
              min={1}
              max={dayMax}
              className="h-8 w-20"
              value={entry.day ?? 1}
              onChange={(e) => setDates({ day: Math.min(dayMax, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
            />
          </Field>
        )}
        {(entry.kind === 'holiday' || (entry.kind === 'event' && (entry.precision === 'day' || entry.precision === 'month'))) && (
          <Field label="Month" htmlFor="hist-month">
            <MonthSelect id="hist-month" cal={cal} value={entry.month ?? 0} year={entry.kind === 'holiday' ? 1 : year} onChange={(month) => setDates({ month })} />
          </Field>
        )}
        {(entry.kind === 'era' || (entry.kind === 'event' && entry.precision !== 'era')) && (
          <Field label={entry.kind === 'era' ? 'From year' : 'Year'} htmlFor="hist-year">
            <YearInput id="hist-year" value={entry.year} onCommit={(y) => setDates({ year: y })} />
          </Field>
        )}
        {(entry.kind === 'era' || (entry.kind === 'event' && entry.precision === 'year')) && (
          <Field label={entry.kind === 'era' ? 'Until year' : 'Lasted until'} htmlFor="hist-end">
            <YearInput
              id="hist-end"
              value={entry.endYear}
              allowEmpty
              placeholder={entry.kind === 'era' ? 'Still going' : 'Same year'}
              onCommit={(y) => setDates({ endYear: y })}
            />
          </Field>
        )}
        {entry.kind === 'event' && entry.precision === 'era' && (
          <Field label="Era" htmlFor="hist-era">
            <NativeSelect id="hist-era" className="h-8 w-56" value={entry.eraId ?? ''} onChange={(e) => setDates({ eraId: e.target.value || null })}>
              {eras.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title || 'Untitled era'}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <span className="flex-1 basis-40 pb-1.5 text-xs text-muted-foreground">
          {entry.kind === 'holiday'
            ? `Comes every year in the ${cal.name} calendar; it shows on every campaign's calendar.`
            : entry.kind === 'era'
              ? 'Events in these years belong to the era.'
              : `Years in the ${cal.name} calendar (negative years are fine).`}
        </span>
      </div>

      {entry.kind !== 'holiday' && entry.year !== null && todays.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground" data-testid="history-relative">
          {todays.map((t) => {
            const where = compareToDate(entry, t.date)
            const years = t.date.year - (entry.endYear ?? entry.year ?? 0)
            const text =
              where === 0
                ? entry.kind === 'era'
                  ? 'now, in this era'
                  : 'now'
                : where === 1
                  ? years > 0
                    ? `${years} year${years === 1 ? '' : 's'} ago`
                    : 'earlier this year'
                  : years < 0
                    ? `in ${-years} year${years === -1 ? '' : 's'}`
                    : 'later this year'
            return (
              <li key={t.id}>
                In <span className="text-foreground">{t.name}</span>
                {t.own ? ' (own calendar)' : ''}: {text}
              </li>
            )
          })}
        </ul>
      )}

      <Field label="What happened">
        <RichEditor key={entry.id} value={entry.content} onChange={(content) => update(entry.id, { content })} minHeight={compact ? 160 : 260} />
      </Field>

      <Backlinks entity={{ kind: 'history', id: entry.id }} />

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Shared by every campaign in this world · saves automatically</span>
        {compact && (
          <Button size="sm" variant="ghost" onClick={() => openEntityPage({ kind: 'history', id: entry.id })}>
            <ExternalLink /> Open in World History
          </Button>
        )}
        <DeleteButton
          label={`Delete ${HISTORY_KIND_LABEL[entry.kind].toLowerCase()}`}
          onConfirm={() =>
            void remove(entry.id).then((ok) => {
              if (ok) onDeleted?.()
            })
          }
        />
      </div>
    </div>
  )
}
