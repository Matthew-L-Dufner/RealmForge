import { formatYear, type CalendarConfig } from '@shared/calendar'
import { calendarSummary, type CalendarToday } from '@shared/calendarImport'

/** What a calendar holds: months with their days, the week, leap years and today's date. */
export function CalendarPreview({ calendar: cal, today }: { calendar: CalendarConfig; today?: CalendarToday | null }) {
  const month = today ? cal.months[today.monthIndex] : undefined
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-xs" data-testid="calendar-preview">
      <p className="text-muted-foreground">{calendarSummary(cal)}</p>
      <ol className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
        {cal.months.map((m, i) => (
          <li key={i} className="flex gap-2">
            <span className="w-5 shrink-0 text-right font-mono text-muted-foreground">{i + 1}</span>
            <span className="flex-1 truncate">{m.name}</span>
            <span className="shrink-0 text-muted-foreground">
              {m.days > 0 ? `${m.days} day${m.days === 1 ? '' : 's'}` : 'leap years only'}
              {m.days > 0 && m.leapDays ? ` (+${m.leapDays} leap)` : ''}
              {m.intercalary ? ' · festival' : ''}
            </span>
          </li>
        ))}
      </ol>
      <p>
        <span className="text-muted-foreground">Week: </span>
        {cal.weekdays.length ? cal.weekdays.join(', ') : 'none'}
        {cal.weekdays.length > 0 && cal.weekMode === 'perMonth' && <span className="text-muted-foreground"> · each month starts a new week</span>}
      </p>
      {(cal.yearSuffix || (today && month)) && (
        <p>
          {cal.yearSuffix && (
            <>
              <span className="text-muted-foreground">Years end in </span>
              {cal.yearSuffix}
            </>
          )}
          {cal.yearSuffix && today && month && ' · '}
          {today && month && (
            <>
              <span className="text-muted-foreground">Today in the file: </span>
              {today.day} {month.name} {formatYear(cal, today.year)}
            </>
          )}
        </p>
      )}
    </div>
  )
}
