import { Plus, Sun, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { CALENDAR_PRESETS, dayToDate, LEAP_RULES, MINUTES_PER_DAY, withWeekdayAt, type CalendarConfig } from '@shared/calendar'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

/**
 * Editor for a calendar's months, weeks, leap years and year suffix. Edits the open campaign's
 * calendar (which may be the world's) or, with no campaign, the world calendar (`onChange`).
 * `minutes` is the campaign's clock; without one the "Today is a …" control is hidden.
 */
export function CalendarSettings({ cal, minutes, onChange }: { cal: CalendarConfig; minutes: number | null; onChange(cal: CalendarConfig): void }) {
  const todayWeekday = minutes === null ? null : dayToDate(cal, Math.floor(minutes / MINUTES_PER_DAY)).weekday
  const setCalendar = onChange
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
      {minutes !== null && cal.weekMode === 'continuous' && cal.weekdays.length > 0 && todayWeekday !== null && (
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
          Changing months or leap years re-reads the current time with the new calendar (in every campaign that uses it); check the date afterwards.
        </p>
      </div>
    </section>
  )
}
