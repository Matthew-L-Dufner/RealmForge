/**
 * World History from text: timeline sections in documents ("Timeline", "Chronology", "World
 * History"…), timeline documents and timeline notes. Lines that start with a date become events
 * ("Year 312 — the fall of …", "1024 DR: …", "15 Mirtul 1024: …", "Mirtul 1024: …"), ranges
 * with an era word become eras ("1201–1240: The Age of …"), and an era heading with its years
 * holds the lines under it ("The Third Age (1201 DR – present)"); lines under an era heading
 * without a year are dated to that era. Months stay names here: the importer finds them in the
 * world calendar. Pure: no DOM, no store.
 */
import type { BundleHistoryEntry, DocBlock } from '@shared/importBundle'
import type { HistoryPrecision } from '@shared/history'

/** Headings that open a timeline section. A bare "History" is a part of an entry, not a timeline. */
export const TIMELINE_HEADING =
  /\b(time ?lines?|chronolog(?:y|ies)|world history|historical (?:time ?line|record|events)|history of the (?:world|realm|realms|land|lands|kingdoms?|empires?|setting)|annals|key (?:historical )?events)\b/i
const TIMELINE_TITLE = /\b(time ?lines?|chronolog(?:y|ies)|world history|history of the (?:world|realms?|lands?|setting)|annals)\b/i
const ERA_WORDS = /\b(ages?|eras?|epochs?|reigns?|dynast(?:y|ies)|periods?|aeons?|eons?|years of|time of)\b/i
/** Words that look like a month before a number but aren't. */
const NOT_A_MONTH = /^(year|yr|years|age|era|epoch|circa|ca|c|the|in|by|around|about|before|after|late|early|mid|chapter|part|book|act|session|section|volume|vol|page|level|tier|turn|round|day|week|step|phase|stage|room|area|table|map|dc|ac|hp|cr|xp)$/i
const NOT_A_SUFFIX = /^(THE|AND|OF|IN|ON|AT|AN|TO|BY|IS|WAS|AS|OR)$/i
const MONTH = String.raw`([A-Z][\p{L}'’-]*(?:\s+(?:of\s+(?:the\s+)?)?[A-Z][\p{L}'’-]*)?)`
const YEAR = String.raw`(-?\d{1,7}(?:,\d{3})*)`
const SFX = String.raw`(?:\s*((?:[A-Z]{2,4}|[A-Z]\.(?:[A-Z]\.?)+|bce?|ad|ce|b\.c\.(?:e\.)?|a\.d\.)(?![\p{L}])))?`
const APPROX = /^(?:c\.|ca\.|circa|around|about|approx\.?|approximately|~|early|mid|middle|late|the year)\s*/i
const BULLET = /^\s*(?:[-*•▪◦·]\s+|\d{1,3}[.)]\s+(?=-?\d))/

interface DateRead {
  year: number | null
  endYear: number | null
  /** A range that runs on ("– present", "onward"). */
  open: boolean
  month: string
  day: number | null
  /** The date had a lead ("Year 312") or an era suffix ("1024 DR"): a bare "12." is a list number. */
  marked: boolean
}

function yearValue(digits: string, suffix: string | undefined): number {
  const n = Number(digits.replace(/,/g, ''))
  return suffix && /^b\.?c/i.test(suffix) ? -Math.abs(n) : n
}

function suffixOk(s: string | undefined): string | undefined {
  return s && !NOT_A_SUFFIX.test(s) ? s : undefined
}

/** Reads a date at the start of `text`; returns it and what follows, or null. */
function readDateAt(text: string): { date: DateRead; rest: string } | null {
  let t = text.trimStart()
  let marked = false
  const lead = /^(?:year|yr\.?)\s+(?=-?\d)/i.exec(t)
  if (lead) {
    t = t.slice(lead[0].length)
    marked = true
  }
  t = t.replace(APPROX, '')
  // 15 Mirtul 1024 / 15th of Mirtul, 1024
  let m = new RegExp(String.raw`^(\d{1,3})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH},?\s+(?:(?:year|yr\.?)\s+)?${YEAR}${SFX}`, 'u').exec(t)
  if (m && !NOT_A_MONTH.test(m[2]!.split(/\s+/)[0]!)) {
    const sfx = suffixOk(m[4])
    const day = Number(m[1])
    if (day >= 1) return { date: { year: yearValue(m[3]!, sfx), endYear: null, open: false, month: m[2]!, day, marked: true }, rest: t.slice(m[0].length - (m[4] && !sfx ? m[4].length : 0)) }
  }
  // Mirtul 15, 1024
  m = new RegExp(String.raw`^${MONTH}\s+(\d{1,3})(?:st|nd|rd|th)?,\s*(?:(?:year|yr\.?)\s+)?${YEAR}${SFX}`, 'u').exec(t)
  if (m && !NOT_A_MONTH.test(m[1]!.split(/\s+/)[0]!)) {
    const sfx = suffixOk(m[4])
    return { date: { year: yearValue(m[3]!, sfx), endYear: null, open: false, month: m[1]!, day: Number(m[2]), marked: true }, rest: t.slice(m[0].length - (m[4] && !sfx ? m[4].length : 0)) }
  }
  // Mirtul 1024
  m = new RegExp(String.raw`^${MONTH},?\s+(?:(?:year|yr\.?)\s+)?${YEAR}${SFX}`, 'u').exec(t)
  if (m && !NOT_A_MONTH.test(m[1]!.split(/\s+/)[0]!) && !/\d/.test(m[1]!)) {
    const sfx = suffixOk(m[3])
    return { date: { year: yearValue(m[2]!, sfx), endYear: null, open: false, month: m[1]!, day: null, marked: true }, rest: t.slice(m[0].length - (m[3] && !sfx ? m[3].length : 0)) }
  }
  // 1201–1240, 1201 DR to 1240 DR, 500 BC – 20 AD, 1201 – present
  m = new RegExp(String.raw`^${YEAR}${SFX}\s*(?:[–—]|-|\b(?:[Tt]o|[Uu]ntil|[Tt]hrough|[Tt]hru)\b)\s*(?:${YEAR}${SFX}|([Pp]resent|[Nn]ow|[Tt]oday|[Oo]nwards?|\?))`, 'u').exec(t)
  if (m) {
    const s1 = suffixOk(m[2])
    const s2 = suffixOk(m[4])
    const year = yearValue(m[1]!, s1 ?? (s2 && /^b\.?c/i.test(s2) ? s2 : undefined))
    if (m[5]) return { date: { year, endYear: null, open: true, month: '', day: null, marked: true }, rest: t.slice(m[0].length) }
    const endYear = yearValue(m[3]!, s2)
    const tail = m[4] && !s2 ? m[4].length : 0
    if (endYear >= year) return { date: { year, endYear, open: false, month: '', day: null, marked: true }, rest: t.slice(m[0].length - tail) }
  }
  // 1024 DR, -50, 312 onward
  m = new RegExp(String.raw`^${YEAR}${SFX}(?:\s+(onwards?|and after))?`, 'u').exec(t)
  if (m) {
    const sfx = suffixOk(m[2])
    const year = yearValue(m[1]!, sfx)
    const rest = t.slice(m[0].length - (m[2] && !sfx ? m[2].length + (m[3] ? m[3].length + 1 : 0) : 0))
    return { date: { year, endYear: null, open: !!m[3], month: '', day: null, marked: marked || !!sfx || m[1]!.replace(/\D/g, '').length >= 3 }, rest }
  }
  return null
}

interface DatedLine {
  date: DateRead
  title: string
  body: string
}

const SEPARATOR = /^\s*(?:[:|—–]|-\s|\.\s|,\s)/

/** A line or heading that starts or ends with a date: "1024 DR: The fall", "The fall (1024 DR)". */
function readDated(raw: string, heading: boolean): DatedLine | null {
  const text = raw.replace(BULLET, '').trim()
  if (!text) return null
  const start = readDateAt(text)
  if (start) {
    const sep = SEPARATOR.exec(start.rest)
    const after = sep ? start.rest.slice(sep[0].length) : start.rest
    const dotOnly = sep && /^\s*[.,]\s/.test(sep[0])
    const ok = sep ? !dotOnly || start.date.marked : heading ? /^\s+\S/.test(start.rest) || !start.rest.trim() : false
    if (ok) {
      const [title, body] = splitTitle(after)
      if (title || heading) return { date: start.date, title, body }
    }
  }
  // A date at the end, in brackets: "The Third Age (1201 DR – present)".
  const end = /^(.*?\S)\s*[([]\s*([^()[\]]{1,40})[)\]]\s*[:.]?\s*(.*)$/u.exec(text)
  if (end) {
    const d = readDateAt(end[2]!)
    if (d && !d.rest.trim()) {
      const [title, more] = splitTitle(end[1]!)
      return { date: d.date, title, body: [more, end[3]!.trim()].filter(Boolean).join(' ') }
    }
  }
  return null
}

/** "1024 DR | The fall | text" → cells; "The fall of X. The dragon came…" → first sentence + the rest. */
function splitTitle(text: string): [string, string] {
  const t = text.trim()
  if (t.includes(' | ')) {
    const cells = t.split(/\s*\|\s*/).filter(Boolean)
    return [cells[0] ?? '', cells.slice(1).join(' — ')]
  }
  const sentence = /^(.{3,120}?[.!?])(?:\s+|$)(?=[A-Z0-9"“'‘[(]|$)/u.exec(t)
  if (sentence) {
    const title = sentence[1]!.replace(/[.]$/, '').trim()
    return [title, t.slice(sentence[0].length).trim()]
  }
  if (t.length <= 120) return [t.replace(/[.:]$/, ''), '']
  const clause = /^(.{3,100}?)[,;—–]\s/.exec(t)
  if (clause) return [clause[1]!.trim(), t]
  return [t.split(/\s+/).slice(0, 12).join(' '), t]
}

function entry(title: string, date: DateRead, era: string, body: string, kind: 'event' | 'era'): BundleHistoryEntry {
  if (kind === 'era') return { title, kind, precision: 'year', year: date.year, month: '', day: null, endYear: date.open ? null : date.endYear, era: '', content: body }
  const precision: HistoryPrecision = date.year === null ? 'era' : date.month && date.day !== null ? 'day' : date.month ? 'month' : 'year'
  return { title, kind, precision, year: date.year, month: date.month, day: date.day, endYear: date.endYear, era: date.year === null ? era : '', content: body }
}

function tidy(title: string): string {
  const t0 = title.replace(/\s+/g, ' ').replace(/^[\s:—–-]+|[\s:—–-]+$/g, '').trim()
  const t = t0.charAt(0).toUpperCase() + t0.slice(1)
  // Titles set in capitals ("THE FALL OF X") read better in title case.
  if (t.length > 3 && t === t.toUpperCase() && /[A-Z]{3}/.test(t)) {
    return t
      .toLowerCase()
      .replace(/(^|\s|-)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
      .replace(/\b(Of|The|And|In|On|At|To|A|An)\b(?!$)/g, (w: string, _a: string, i: number) => (i === 0 ? w : w.toLowerCase()))
  }
  return t
}

export interface TimelineRead {
  history: BundleHistoryEntry[]
  /** Text before the first entry that belongs to no entry or era (an introduction). */
  intro: string
}

/**
 * Reads timeline blocks (the section under a timeline heading, without the heading itself):
 * dated lines and headings become events, era headings and ranges with an era word eras, other
 * paragraphs the text of the entry above them.
 */
export function historyFromBlocks(blocks: DocBlock[]): TimelineRead {
  const out: BundleHistoryEntry[] = []
  const intro: string[] = []
  let era: { entry: BundleHistoryEntry; level: number; years: number[] } | null = null
  let last: BundleHistoryEntry | null = null
  const push = (e: BundleHistoryEntry) => {
    // Titles are plain text: a [[link]] in one moves to the entry's text, so it still links.
    const links = e.title.match(/\[\[[^\]]+\]\]/g)
    if (links) {
      e.title = e.title.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a: string, b?: string) => b ?? a)
      const missing = links.filter((l) => !e.content.includes(l))
      if (missing.length) e.content = [missing.join(' · '), e.content].filter(Boolean).join('\n\n')
    }
    e.title = tidy(e.title)
    if (!e.title) return null
    const dup = out.find((x) => x.kind === e.kind && x.title.toLowerCase() === e.title.toLowerCase() && x.year === e.year)
    if (dup) return dup
    out.push(e)
    return e
  }
  const append = (target: BundleHistoryEntry, text: string) => {
    target.content = [target.content, text].filter(Boolean).join('\n\n')
  }
  const closeEra = () => {
    if (era && era.entry.year === null && era.years.length) {
      era.entry.year = Math.min(...era.years)
      era.entry.endYear = Math.max(...era.years)
    }
    era = null
  }
  for (const b of blocks) {
    if (b.level > 0) {
      if (era && b.level <= era.level) closeEra()
      const d = readDated(b.text, true)
      const title = d ? d.title : b.text
      const eraWord = ERA_WORDS.test(title)
      if (d && (d.date.endYear !== null || d.date.open || eraWord) && !d.date.month) {
        // An era heading with its years: the lines under it belong to it.
        closeEra()
        const e = push(entry(title, d.date, '', d.body, 'era'))
        if (e) era = { entry: e, level: b.level, years: [] }
        last = e
      } else if (d && d.date.year !== null) {
        const e = push(entry(title || 'Untitled event', d.date, '', d.body, 'event'))
        if (e && era) era.years.push(e.year!)
        last = e
      } else if (eraWord && !era) {
        // An era named without years: its years come from the events under it.
        const e = push(entry(title, { year: null, endYear: null, open: false, month: '', day: null, marked: false }, '', '', 'era'))
        if (e) era = { entry: e, level: b.level, years: [] }
        last = e
      } else last = null
      continue
    }
    for (const line of b.text.split('\n')) {
      const text = line.trim()
      if (!text) continue
      const d = readDated(text, false)
      if (d && d.date.year !== null) {
        const isEra = !d.date.month && (d.date.endYear !== null || d.date.open) && ERA_WORDS.test(d.title)
        const e = push(entry(d.title, d.date, '', d.body, isEra ? 'era' : 'event'))
        if (e && era && e.kind === 'event') era.years.push(e.year!)
        last = e
        continue
      }
      const bullet = BULLET.test(line) && /^\s*[-*•▪◦·]/.test(line)
      if (bullet && era) {
        // An undated item under an era: something that happened in it.
        const [title, body] = splitTitle(text.replace(BULLET, ''))
        const ev: BundleHistoryEntry = { title, kind: 'event', precision: 'era', year: null, month: '', day: null, endYear: null, era: era.entry.title, content: body }
        last = push(ev)
        continue
      }
      // A table's header row ("Year | Event | Notes").
      if (/^(?:year|date|when|dr|ar)\s*\|/i.test(text) && text.split('|').every((c) => c.trim().split(/\s+/).length <= 2)) continue
      const target = last ?? era?.entry ?? null
      if (target) append(target, text.replace(BULLET, (m) => (/[-*•▪◦·]/.test(m) ? '- ' : m)))
      else intro.push(text)
    }
  }
  closeEra()
  return { history: out, intro: intro.join('\n\n') }
}

export interface TimelineSplit {
  history: BundleHistoryEntry[]
  /** Each timeline section's heading and introduction (kept as a page when there is one). */
  intros: { title: string; text: string }[]
  rest: DocBlock[]
}

/**
 * Takes the timeline sections out of a document. Each runs from a timeline heading to the next
 * heading of its level or above; the rest is analyzed as usual. A section without a dated line
 * stays in the document (it is prose about history, not a timeline).
 */
export function splitTimelineSections(blocks: DocBlock[]): TimelineSplit {
  const history: BundleHistoryEntry[] = []
  const intros: TimelineSplit['intros'] = []
  const rest: DocBlock[] = []
  let section: { heading: DocBlock; blocks: DocBlock[] } | null = null
  const close = () => {
    if (!section) return
    const read = historyFromBlocks(section.blocks)
    if (read.history.length) {
      history.push(...read.history)
      if (read.intro) intros.push({ title: tidy(section.heading.text), text: read.intro })
    } else rest.push(section.heading, ...section.blocks)
    section = null
  }
  for (const b of blocks) {
    if (section && b.level > 0 && b.level <= section.heading.level) close()
    if (!section && b.level > 0 && TIMELINE_HEADING.test(b.text)) {
      section = { heading: b, blocks: [] }
      continue
    }
    if (section) section.blocks.push(b)
    else rest.push(b)
  }
  close()
  return history.length ? { history, intros, rest } : { history: [], intros: [], rest: blocks }
}

/** A document that is a timeline as a whole: its title or file name says so. */
export function isTimelineDocument(blocks: DocBlock[], fileName = ''): boolean {
  const title = blocks.find((b) => b.level > 0)?.text ?? ''
  return TIMELINE_TITLE.test(title) || TIMELINE_TITLE.test(fileName.replace(/\.[a-z0-9]+$/i, ''))
}

/** A whole timeline document: everything after its title. */
export function timelineDocument(blocks: DocBlock[]): TimelineRead & { title: string } {
  const first = blocks.findIndex((b) => b.level > 0)
  const titled = first >= 0 && blocks.slice(0, first).every((b) => !b.text.trim()) && TIMELINE_TITLE.test(blocks[first]!.text)
  const read = historyFromBlocks(titled ? blocks.slice(first + 1) : blocks)
  return { ...read, title: titled ? tidy(blocks[first]!.text) : '' }
}

/** The date part of one note (front matter or its title) for a note that is a single history entry. */
export function historyNoteEntry(title: string, data: Record<string, string | string[]>, content: string): BundleHistoryEntry | null {
  const one = (k: string) => {
    const v = data[k]
    return typeof v === 'string' ? v.trim() : ''
  }
  const kindWord = (one('type') || one('kind')).toLowerCase()
  const kind = /^(era|age|epoch|period|reign|dynasty)$/.test(kindWord) ? 'era' : /^(holiday|festival|feast|observance)$/.test(kindWord) ? 'holiday' : 'event'
  const dateText = one('date') || one('year') || one('start') || one('from')
  const endText = one('end') || one('endyear') || one('end year') || one('until') || one('to')
  const monthText = one('month')
  const dayText = one('day')
  if (kind === 'holiday') {
    const d = dateText ? readDateAt(dateText) : null
    const month = monthText || d?.date.month || ''
    const day = Number(dayText) || d?.date.day || null
    if (!month || !day) return null
    return { title, kind, precision: 'day', year: null, month, day, endYear: null, era: '', content }
  }
  let date: DateRead | null = dateText ? (readDateAt(dateText)?.date ?? null) : null
  let name = title
  if (!date) {
    const fromTitle = readDated(title, true)
    if (fromTitle && fromTitle.date.year !== null) {
      date = fromTitle.date
      name = fromTitle.title || title
    }
  }
  if (date && monthText && !date.month) date.month = monthText
  if (date && dayText && date.month && date.day === null) date.day = Number(dayText) || null
  if (date && endText) {
    const end = readDateAt(endText)?.date.year
    if (end !== undefined && end !== null && date.year !== null && end >= date.year) date.endYear = end
    else if (/present|now|onward/i.test(endText)) date.open = true
  }
  const era = one('era')
  if (!date && !(kind === 'event' && era) && kind !== 'era') return null
  const d = date ?? { year: null, endYear: null, open: false, month: '', day: null, marked: false }
  const e = entry(tidy(name), d, era, content, kind === 'era' ? 'era' : 'event')
  return e
}
