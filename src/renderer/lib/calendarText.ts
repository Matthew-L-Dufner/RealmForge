/**
 * Calendars written in documents and notes (offline, pure): a list or table of months with their
 * days ("1. Frostmoon (30 days)", "| Frostmoon | 30 |", "twelve months of thirty days" + names),
 * the days of the week, leap years, festival days, holidays with dates, and today's date
 * ("The current date is the 3rd of Frostmoon, 1024 AC"). Used by the document analyzer (a calendar
 * document, or a Calendar section in another document), the notes importer and the Calendar page.
 */
import { calendarSummary, leapRuleFrom, monthIndexOf, type CalendarRead, type CalendarToday } from '@shared/calendarImport'
import { dateToMinutes, normalizeCalendar, type CalendarConfig, type CalendarMonth, type LeapRule } from '@shared/calendar'
import type { BundleEvent, DocBlock } from '@shared/importBundle'

export { calendarSummary }

/** A heading that starts a calendar part of a document. */
export const CALENDAR_HEADING = /\b(calendars?|reckonings?|months(?: of the year)?|days of the week|week ?days|the week|holidays?|festivals?|feast days?|leap years?)\b/i
const CALENDAR_TITLE = /\b(calendars?|reckonings?)\b/i
const MONTHS_CONTEXT = /\b(calendars?|reckonings?|months?|the year)\b/i
const WEEK_CONTEXT = /\b(days of the week|week ?days|the week|weeks?)\b/i
const HOLIDAY_CONTEXT = /\b(holidays?|festivals?|feasts?|celebrations?|observances?|holy days|events)\b/i
const FESTIVAL = /\b(festival|holiday|feast|intercalary|celebration|holy day|not (?:part of|in) (?:any|a) month|outside (?:the|any) months?|between months)\b/i
const NOT_A_NAME = /^(?:total|totals?|months?|names?|month names?|days?|length|season|seasons?|notes?|description|order|no\.?|#|the year|year|week|weekdays?)$/i

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90
}
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 }

/** "30", "thirty", "twenty-eight", "thirty one" → number (or NaN). */
export function numberWord(s: string): number {
  const t = s.trim().toLowerCase()
  if (/^\d+$/.test(t)) return Number(t)
  let total = 0
  for (const part of t.split(/[\s-]+/)) {
    const n = NUMBER_WORDS[part]
    if (n === undefined) return NaN
    total += n
  }
  return total || NaN
}

interface Line {
  text: string
  /** Heading level (0 = body). */
  level: number
  /** The nearest headings above, lowercased (innermost first). */
  context: string
}

function linesOf(blocks: DocBlock[]): Line[] {
  const out: Line[] = []
  const stack: { level: number; text: string }[] = []
  for (const b of blocks) {
    if (b.level > 0) {
      while (stack.length && stack[stack.length - 1]!.level >= b.level) stack.pop()
      stack.push({ level: b.level, text: b.text })
      out.push({ text: b.text.trim(), level: b.level, context: stack.map((s) => s.text).reverse().join(' / ').toLowerCase() })
      continue
    }
    const context = stack.map((s) => s.text).reverse().join(' / ').toLowerCase()
    for (const l of b.text.split('\n')) if (l.trim()) out.push({ text: l.trim(), level: 0, context })
  }
  return out
}

const LIST_MARK = /^\s*(?:[-–•▪◦*]|\(?\d{1,3}[.)]|[ivxlc]{1,5}[.)])\s+/i
const MONTH_PREFIX =
  /^(?:the\s+)?(?:(?:\d{1,2}(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth)\s+month|month\s+\d{1,2})\s*(?:[:.–—-]\s*|\s+is\s+)/i
const NAME = String.raw`[\p{L}][\p{L}'’ .-]{0,40}?`
const MONTH_LINE = new RegExp(String.raw`^(?<name>${NAME})\s*(?:[:,–—-]\s*|\(\s*|\s+)(?<days>\d{1,3}|[a-z]+(?:[\s-][a-z]+)?)\s*(?:days?\b|\))`, 'iu')
const MONTH_LINE_LATE = new RegExp(String.raw`^(?<name>${NAME})\s*[,:–—-]\s*.{0,100}?\(\s*(?<days>\d{1,3})\s*days?\b`, 'iu')
const NAME_ONLY = new RegExp(String.raw`^(?<name>[\p{L}][\p{L}'’ -]{1,40}?)\s*(?:$|[:–—-]\s+\S|\(\s*[^)]*\)\s*$)`, 'iu')
const LEAP_IN_LINE = /(\d{1,3})\s*(?:days?)?\s*[(,;]?\s*(?:or\s+)?(\d{1,3})\s+(?:days?\s+)?in\s+(?:a\s+)?leap\s+years?/i

const strip = (s: string) => s.replace(LIST_MARK, '').replace(MONTH_PREFIX, '').replace(/^\*+|\*+$/g, '').trim()
const words = (s: string) => s.trim().split(/\s+/).length
const goodName = (s: string) => {
  const n = s.replace(/[.\s]+$/, '').trim()
  return n.length >= 2 && words(n) <= 5 && !NOT_A_NAME.test(n) && /^\p{L}/u.test(n)
}
const cleanName = (s: string) => s.replace(/[.\s,:;–—-]+$/, '').replace(/^the\s+month\s+of\s+/i, '').trim()

/** A month from one line, or null. */
function monthFromLine(text: string, defaultDays: number | null, nameOnly: boolean): CalendarMonth | null {
  const body = strip(text)
  const m = MONTH_LINE.exec(body) ?? MONTH_LINE_LATE.exec(body)
  let name = ''
  let days = NaN
  if (m?.groups) {
    name = cleanName(m.groups.name!)
    days = numberWord(m.groups.days!)
  } else if (nameOnly && defaultDays !== null) {
    const n = NAME_ONLY.exec(body)
    if (n?.groups) {
      name = cleanName(n.groups.name!)
      days = defaultDays
    }
  }
  if (!goodName(name) || !(days >= 0 && days <= 400)) return null
  const month: CalendarMonth = { name, days }
  const leap = LEAP_IN_LINE.exec(body)
  if (leap && Number(leap[2]) > Number(leap[1])) month.leapDays = Number(leap[2]) - Number(leap[1])
  if (/\bleap\b/i.test(body) && /\bonly\b|\bleap day\b/i.test(body) && !month.leapDays) {
    month.leapDays = Math.max(1, days)
    month.days = 0
    month.intercalary = true
  }
  if ((days <= 7 && FESTIVAL.test(body)) || days === 1) month.intercalary = true
  return month
}

/** Cells of a table row read as "cell | cell". */
const cellsOf = (text: string) => (text.includes('|') ? text.split('|').map((c) => c.trim()).filter(Boolean) : null)

interface TableHead {
  name: number
  days: number
  skip: Set<number>
}

function tableHead(cells: string[]): TableHead | null {
  const low = cells.map((c) => c.toLowerCase())
  const days = low.findIndex((c) => /^(?:days?|length|number of days|no\.? of days|# of days|duration)$/.test(c))
  const name = low.findIndex((c) => /^(?:months?|names?|month names?|weekdays?|days? of the week|day names?|holidays?|festivals?|events?)$/.test(c))
  if (name < 0 && days < 0) return null
  const skip = new Set(low.map((c, i) => (/^(?:#|no\.?|order|number|nr\.?)$/.test(c) ? i : -1)).filter((i) => i >= 0))
  return { name: name >= 0 ? name : low.findIndex((_, i) => i !== days && !skip.has(i)), days, skip }
}

/** A date written in the calendar: "3rd of Frostmoon, 1024 AC", "Frostmoon 3, 1024", "3 Frostmoon 1024". */
function readDate(text: string, months: CalendarMonth[]): (CalendarToday & { suffix: string }) | null {
  const cal = { months } as unknown as CalendarConfig
  const tries: [RegExp, (m: RegExpExecArray) => [string, string, string, string]][] = [
    [/(\d{1,3})(?:st|nd|rd|th)?\s+(?:day\s+)?(?:of\s+)?([\p{L}][\p{L}'’ -]{1,40}?),?\s+(\d{1,6})\b\s*([A-Z][A-Za-z.]{0,5})?/u, (m) => [m[1]!, m[2]!, m[3]!, m[4] ?? '']],
    [/([\p{L}][\p{L}'’ -]{1,40}?)\s+(\d{1,3})(?:st|nd|rd|th)?,?\s+(\d{1,6})\b\s*([A-Z][A-Za-z.]{0,5})?/u, (m) => [m[2]!, m[1]!, m[3]!, m[4] ?? '']]
  ]
  for (const [re, parts] of tries) {
    const m = re.exec(text)
    if (!m) continue
    const [day, month, year, suffix] = parts(m)
    // The month may carry words before it ("the month of Frostmoon"): try shorter tails too.
    const ws = month.trim().split(/\s+/)
    for (let i = 0; i < ws.length; i++) {
      const idx = monthIndexOf(cal, ws.slice(i).join(' '))
      if (idx === null) continue
      const d = Number(day)
      const mo = months[idx]!
      if (d >= 1 && d <= Math.max(1, mo.days + (mo.leapDays ?? 0))) return { year: Number(year), monthIndex: idx, day: d, minuteOfDay: null, suffix: /^(?:and|in|on|at|of|the)$/i.test(suffix) ? '' : suffix.replace(/\.$/, '') }
    }
  }
  return null
}

/** A holiday line: "Midwinter Feast (Frostmoon 1): …", "Founding Day — 12th of Highsun", "| Harvest Home | 20 Goldleaf |". */
function eventFromText(name: string, rest: string, months: CalendarMonth[]): BundleEvent | null {
  const cal = { months } as unknown as CalendarConfig
  const forms: [RegExp, (m: RegExpExecArray) => [string, string]][] = [
    [/(\d{1,3})(?:st|nd|rd|th)?\s+(?:day\s+)?(?:of\s+)?([\p{L}][\p{L}'’ -]{1,40})/u, (m) => [m[1]!, m[2]!]],
    [/([\p{L}][\p{L}'’ -]{1,40}?)\s+(\d{1,3})(?:st|nd|rd|th)?\b/u, (m) => [m[2]!, m[1]!]]
  ]
  for (const [re, parts] of forms) {
    const m = re.exec(rest)
    if (!m) continue
    const [day, month] = parts(m)
    const ws = month.trim().split(/\s+/)
    for (let i = 0; i < ws.length; i++) {
      for (let j = ws.length; j > i; j--) {
        const idx = monthIndexOf(cal, ws.slice(i, j).join(' '))
        if (idx === null || months[idx]!.name.toLowerCase() !== ws.slice(i, j).join(' ').toLowerCase()) continue
        const d = Number(day)
        const notes = rest.replace(m[0], '').replace(/^[\s:;,.)–—-]+|[\s(]+$/g, '').trim()
        if (d >= 1 && d <= Math.max(1, months[idx]!.days + (months[idx]!.leapDays ?? 0))) return { title: name, year: null, month: months[idx]!.name, day: d, yearly: true, notes }
      }
    }
  }
  return null
}

export interface CalendarTextOptions {
  /** Used for the calendar's name when no heading names it. */
  name?: string
}

/**
 * Reads a calendar from document blocks: months (needs at least two), weekdays, leap years,
 * festival days, holidays and today's date. Null when the text holds no calendar.
 */
export function calendarFromBlocks(blocks: DocBlock[], opts: CalendarTextOptions = {}): CalendarRead | null {
  const lines = linesOf(blocks)
  const warnings: string[] = []
  const all = lines.map((l) => l.text).join('\n')

  // "Twelve months of thirty days", "each month has 30 days": the days for a list of names.
  const uniform = /\b(\d{1,2}|[a-z]+(?:[\s-][a-z]+)?)\s+months?\s+(?:of|with|each\s+(?:of|with|having))\s+(\d{1,3}|[a-z]+(?:[\s-][a-z]+)?)\s+days\b/i.exec(all) ??
    /\b(?:each|every)\s+month\s+(?:has|is|lasts|contains)\s+(\d{1,3}|[a-z]+(?:[\s-][a-z]+)?)\s+days\b/i.exec(all)
  const defaultDays = uniform ? numberWord(uniform[uniform.length - 1]!) : NaN

  const months: CalendarMonth[] = []
  const weekdays: string[] = []
  let head: TableHead | null = null
  let lastWasTable = false
  for (const l of lines) {
    if (l.level > 0) {
      head = null
      lastWasTable = false
      continue
    }
    const inWeek = WEEK_CONTEXT.test(l.context) && !/\bmonths?\b/.test(l.context.split(' / ')[0] ?? '')
    const inHoliday = HOLIDAY_CONTEXT.test(l.context.split(' / ')[0] ?? '')
    const inMonths = MONTHS_CONTEXT.test(l.context) && !inWeek && !inHoliday
    const cells = cellsOf(l.text)
    if (cells) {
      if (!lastWasTable) head = null
      lastWasTable = true
      const h: TableHead | null = head ? null : tableHead(cells)
      if (h) {
        head = h
        continue
      }
      if (inHoliday) continue
      const nameCell = head ? cells[head.name] : cells.find((c, i) => !head?.skip.has(i) && !/^\d/.test(c))
      if (!nameCell || !goodName(cleanName(nameCell))) continue
      if (inWeek || (head && head.days < 0 && /week/i.test(l.context))) {
        weekdays.push(cleanName(nameCell))
        continue
      }
      const dayCell = head && head.days >= 0 ? cells[head.days] : cells.find((c, i) => i !== cells.indexOf(nameCell) && !head?.skip.has(i) && /^\d{1,3}\b/.test(c))
      const days = dayCell ? Number(/^\d{1,3}/.exec(dayCell)?.[0]) : Number.isFinite(defaultDays) ? defaultDays : NaN
      if (!(days >= 0 && days <= 400) || !(inMonths || head)) continue
      const month: CalendarMonth = { name: cleanName(nameCell), days }
      const row = cells.join(' ')
      const leap = LEAP_IN_LINE.exec(row)
      if (leap && Number(leap[2]) > Number(leap[1])) month.leapDays = Number(leap[2]) - Number(leap[1])
      if ((days <= 7 && FESTIVAL.test(row)) || days === 1) month.intercalary = true
      months.push(month)
      continue
    }
    lastWasTable = false
    // "Days of the week: Moonday, Tirsday, …" / "The week has seven days: …"
    const wd = /^(?:the\s+)?(?:days of the week|week ?days|the week(?: has \w+ days)?|a week (?:has|is) \w+ days(?: long)?)\s*(?:are|is)?\s*[:—–-]\s*(.+)$/i.exec(strip(l.text))
    if (wd) {
      const names = wd[1]!.split(/\s*(?:,|;|\band\b|\/)\s*/).map((s) => cleanName(s)).filter(goodName)
      if (names.length >= 2) weekdays.push(...names)
      continue
    }
    if (inWeek) {
      if (LIST_MARK.test(l.text)) {
        const n = NAME_ONLY.exec(strip(l.text))
        if (n?.groups && goodName(cleanName(n.groups.name!))) weekdays.push(cleanName(n.groups.name!))
      }
      continue
    }
    if (inHoliday) continue
    const listed = LIST_MARK.test(l.text) || MONTH_PREFIX.test(l.text.replace(LIST_MARK, ''))
    const month = monthFromLine(l.text, Number.isFinite(defaultDays) ? defaultDays : null, inMonths && listed)
    if (month && (inMonths || listed || /\bdays?\b/i.test(l.text))) months.push(month)
  }

  // One entry per name, in order.
  const seen = new Set<string>()
  const unique = months.filter((m) => {
    const k = m.name.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  if (unique.filter((m) => m.days > 0).length < 2) return null
  const week = [...new Set(weekdays)]

  // Leap years.
  let leapRule: LeapRule = unique.some((m) => m.leapDays) ? 'every4' : 'none'
  const leapLine = lines.find((l) => /\bleap\b/i.test(l.text) && /\bevery\b|\bgregorian\b|\bno leap\b|\bnever\b/i.test(l.text))
  if (leapLine) {
    const t = leapLine.text.toLowerCase()
    const every = /every\s+(\d+|fourth|four|other|second|third|fifth|sixth|eighth|tenth)\s*(?:th)?\s+years?/.exec(t)
    const n = every ? (/^\d+$/.test(every[1]!) ? Number(every[1]) : every[1] === 'fourth' || every[1] === 'four' ? 4 : (ORDINALS[every[1]!] ?? (every[1] === 'other' ? 2 : NaN))) : NaN
    if (/\bno leap\b|\bnever\b/.test(t)) leapRule = 'none'
    else {
      const r = /gregorian/.test(t) || (/\b100\b/.test(t) && /\b400\b/.test(t)) ? leapRuleFrom('gregorian') : leapRuleFrom(Number.isFinite(n) ? String(n) : '4')
      leapRule = r.rule
      if (Number.isFinite(n) && n !== 4 && r.rule === 'every4') warnings.push(`Leap years every ${n} years were read as every 4 years; RealmForge has no other interval yet.`)
    }
    if (leapRule !== 'none' && !unique.some((m) => m.leapDays)) {
      // "…adds a day to Frostmoon" / "the leap day follows Highsun".
      const target = unique.findIndex((m) => new RegExp(`\\b${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(leapLine.text))
      if (target >= 0) unique[target]!.leapDays = 1
      else {
        unique[unique.length - 1]!.leapDays = 1
        warnings.push(`The leap day was added to ${unique[unique.length - 1]!.name}, the last month; move it on the Calendar page if it belongs elsewhere.`)
      }
    }
  }

  const perMonth = /\b(?:each|every) month (?:starts|begins) (?:a|with a|on the first day of a) new week\b|\bweeks? (?:restart|reset|start over)\b/i.test(all)
  const titleLine = lines.find((l) => l.level > 0 && CALENDAR_TITLE.test(l.text))
  const name = (titleLine?.text ?? '').replace(/^the\s+/i, '').trim() || opts.name || 'Imported calendar'

  const cal: CalendarConfig = {
    preset: 'custom',
    name: name.slice(0, 80),
    months: unique,
    weekdays: week,
    weekMode: perMonth ? 'perMonth' : 'continuous',
    weekdayOffset: 0,
    leapRule,
    yearSuffix: '',
    start: 0
  }

  // Today's date and the year's abbreviation.
  let today: CalendarToday | null = null
  for (const l of lines) {
    if (!/\b(?:current date|today(?:'s date| is)?|present day|the date is|campaign (?:begins|starts)|starting date|start date|it is now|current year)\b/i.test(l.text)) continue
    const date = readDate(l.text, unique)
    if (date) {
      today = { year: date.year, monthIndex: date.monthIndex, day: date.day, minuteOfDay: date.minuteOfDay }
      if (date.suffix) cal.yearSuffix = date.suffix
      break
    }
  }
  if (!cal.yearSuffix) {
    const suffix = /\b(?:year (?:suffix|abbreviation)|abbreviat(?:ed|ion)|era)\b[^:\n]{0,30}[:(]\s*([A-Z][A-Za-z.]{0,5})\b/.exec(all)
    if (suffix) cal.yearSuffix = suffix[1]!.replace(/\.$/, '')
  }

  // Holidays with a date in this calendar.
  const events: BundleEvent[] = []
  let thead: TableHead | null = null
  for (const l of lines) {
    if (l.level > 0) {
      thead = null
      continue
    }
    if (!HOLIDAY_CONTEXT.test(l.context)) continue
    const cells = cellsOf(l.text)
    let ev: BundleEvent | null = null
    if (cells) {
      const h: TableHead | null = thead ? null : tableHead(cells)
      if (h) {
        thead = h
        continue
      }
      const nameCell = thead ? cells[thead.name] : cells[0]
      if (nameCell && goodName(cleanName(nameCell))) ev = eventFromText(cleanName(nameCell), cells.filter((c) => c !== nameCell).join(' — '), unique)
    } else {
      const body = strip(l.text)
      const m = /^([\p{L}][\p{L}'’ -]{1,60}?)\s*(?:[:–—(-]|,\s)\s*(.+)$/u.exec(body)
      if (m && goodName(cleanName(m[1]!)) && words(m[1]!) <= 6) ev = eventFromText(cleanName(m[1]!), m[2]!, unique)
    }
    if (ev && !events.some((e) => e.title.toLowerCase() === ev.title.toLowerCase())) events.push(ev)
  }

  const out = normalizeCalendar(cal)
  out.preset = 'custom'
  out.start = today ? dateToMinutes(out, today.year, today.monthIndex, today.day, 8 * 60) : dateToMinutes(out, 1, 0, 1, 8 * 60)
  if (!week.length) warnings.push('No days of the week were found; add them on the Calendar page.')
  return { source: 'document', calendar: out, today, events, warnings }
}

/**
 * Takes the calendar parts out of a document: sections under a calendar heading ("Calendar",
 * "Months of the Year", "Days of the Week", "Holidays") that hold a calendar between them.
 * The rest is analyzed as usual; `sections` keeps the calendar's own blocks.
 */
export function splitCalendarSections(blocks: DocBlock[]): { calendar: CalendarRead | null; sections: DocBlock[]; rest: DocBlock[] } {
  const sections: DocBlock[] = []
  const rest: DocBlock[] = []
  let open: number | null = null
  for (const b of blocks) {
    if (open !== null && b.level > 0 && b.level <= open && !CALENDAR_HEADING.test(b.text)) open = null
    if (open === null && b.level > 0 && CALENDAR_HEADING.test(b.text)) open = b.level
    if (open !== null) sections.push(b)
    else rest.push(b)
  }
  if (!sections.length) return { calendar: null, sections: [], rest: blocks }
  const calendar = calendarFromBlocks(sections)
  return calendar ? { calendar, sections, rest } : { calendar: null, sections: [], rest: blocks }
}

/** A document that is a calendar as a whole: its title or file name says so and it lists months. */
export function isCalendarDocument(blocks: DocBlock[], fileName = ''): boolean {
  const title = blocks.find((b) => b.level > 0)?.text ?? ''
  return CALENDAR_TITLE.test(title) || CALENDAR_TITLE.test(fileName.replace(/\.[a-z0-9]+$/i, ''))
}

/** The calendar's text as a page (markdown, the title left out): kept as a lore page next to the calendar. */
export function calendarPageText(blocks: DocBlock[]): string {
  const out: string[] = []
  blocks.forEach((b, i) => {
    if (b.level > 0) {
      if (i > 0) out.push(`${'#'.repeat(Math.min(6, Math.max(2, b.level + 1)))} ${b.text.trim()}`)
      return
    }
    out.push(
      b.text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n')
    )
  })
  return out.filter(Boolean).join('\n\n')
}
