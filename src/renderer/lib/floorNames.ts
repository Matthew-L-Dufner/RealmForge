/**
 * Floors from file names (pure, unit-tested): folder images named like the floors of one building
 * ("Old Mill.png", "Old Mill - Loft.png", "Old Mill (Cellar).png", "Tower_L2.png", or
 * "Old Mill/Ground.png" + "Old Mill/Upstairs.png") become one building in the import review: the
 * floor nearest the ground is the main floor, the others name it in `floorOf`.
 */
import { defaultFloorName, normalizeFloor } from '@shared/floors'
import type { BundleMap } from '@shared/importBundle'

/** What a name says about its floor: the building it belongs to and the floor's number or direction. */
export interface FloorGuess {
  building: string
  /** The floor's number when the name gives one (0 = ground). */
  floor: number | null
  /** No number: a floor above ("Loft", "Upstairs") or below ("Crypt", "Downstairs") the ground. */
  dir: 'up' | 'down' | null
  /** The floor's own name ("Loft", "Wine cellar"); empty when the default name says it ("Floor 2"). */
  label: string
}

interface Tail {
  re: RegExp
  read: (m: RegExpExecArray) => Pick<FloorGuess, 'floor' | 'dir'> & { keepLabel: boolean }
}

const n = (s: string | undefined, fallback: number) => (s ? Number(s) : fallback)
const TAILS: Tail[] = [
  { re: /^(?:ground|main)(?: floor| level)?$|^gf$|^street level$/, read: () => ({ floor: 0, dir: null, keepLabel: false }) },
  { re: /^(?:basement|sub ?level)(?: ?(\d+))?$/, read: (m) => ({ floor: -n(m[1], 1), dir: null, keepLabel: false }) },
  { re: /^(?:wine |root )?cellars?(?: ?(\d+))?$/, read: (m) => ({ floor: -n(m[1], 1), dir: null, keepLabel: true }) },
  { re: /^b ?(\d+)$/, read: (m) => ({ floor: -n(m[1], 1), dir: null, keepLabel: false }) },
  { re: /^(?:floor|level|storey|story|lvl|fl|l|f) ?(-?\d+)$/, read: (m) => ({ floor: Number(m[1]), dir: null, keepLabel: false }) },
  { re: /^(\d+)(?:st|nd|rd|th) (?:floor|level|storey|story)$/, read: (m) => ({ floor: Number(m[1]), dir: null, keepLabel: false }) },
  { re: /^(?:upper|top) (?:floor|level|storey)$|^upstairs$|^attic$|^loft$|^roof(?:top)?$|^belfry$|^gallery$|^mezzanine$/, read: () => ({ floor: null, dir: 'up', keepLabel: true }) },
  { re: /^lower (?:floor|level)$|^downstairs$|^crypts?$|^vaults?$|^undercroft$|^catacombs?$|^cistern$/, read: () => ({ floor: null, dir: 'down', keepLabel: true }) }
]

const tidy = (s: string) =>
  s
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase())

function readTail(tail: string): (Pick<FloorGuess, 'floor' | 'dir' | 'label'>) | null {
  const t = tidy(tail).toLowerCase().replace(/-(?=\d)/g, ' -').replace(/\s+/g, ' ')
  for (const { re, read } of TAILS) {
    const m = re.exec(t)
    if (!m) continue
    const { floor, dir, keepLabel } = read(m)
    if (floor !== null && normalizeFloor(floor) !== floor) return null
    return { floor, dir, label: keepLabel ? titleCase(tidy(tail).toLowerCase()) : '' }
  }
  return null
}

/**
 * The floor a map's name names, if any: a floor word at the end after a space, dash, comma or in
 * brackets ("Old Mill - Loft", "Old Mill (Floor 2)", "Tower_B1"), or a name that is only a floor
 * word, which belongs to the folder it is in ("Old Mill/Loft").
 */
export function guessFloor(name: string, folder = ''): FloorGuess | null {
  const clean = tidy(name)
  const whole = readTail(clean.replace(/^[([]|[)\]]$/g, ''))
  if (whole) {
    const building = tidy(folder.split('/').filter(Boolean).pop() ?? '')
    return building ? { building, ...whole } : null
  }
  // Longest tail first, so "Old Mill - Wine cellar" keeps "Wine cellar".
  const SEP = /[\s\-–—:,([]/
  for (let i = 1; i < clean.length; i++) {
    if (!SEP.test(clean[i]!) || SEP.test(clean[i - 1]!)) continue
    const building = clean.slice(0, i).trim()
    const tail = clean
      .slice(i)
      .replace(/^[\s\-–—:,([]+/, '')
      .replace(/\s*[)\]]$/, '')
      .trim()
    const read = tail ? readTail(tail) : null
    if (read) return { building, ...read }
  }
  return null
}

/** A row of the folder review that may become a floor: a map from an image, not already a floor. */
export interface FloorRow {
  uid: string
  name: string
  /** Path inside the folder, with `/`. */
  file?: string
  map: BundleMap
}

/** What to change on a row: its new name, when it was only a floor word, and its floor fields. */
export interface FloorChange {
  uid: string
  name: string
  map: BundleMap
}

const keyOf = (s: string) => tidy(s).toLowerCase()
const folderOf = (file?: string) => (file && file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '')

/**
 * Buildings among the rows: rows whose names guess floors of the same building, together with a
 * row named just like the building (its ground floor when no row says "ground"). A building needs
 * two floors or more; numbers given twice keep the first, the later row stays a map of its own.
 */
export function floorsFromNames(rows: FloorRow[]): FloorChange[] {
  const groups = new Map<string, { row: FloorRow; guess: FloorGuess | null }[]>()
  const bare = new Map<string, FloorRow>()
  for (const row of rows) {
    if (row.map.floorOf || row.map.floor != null) continue
    const guess = guessFloor(row.name, folderOf(row.file))
    if (guess) {
      const k = keyOf(guess.building)
      groups.set(k, [...(groups.get(k) ?? []), { row, guess }])
    } else if (!bare.has(keyOf(row.name))) bare.set(keyOf(row.name), row)
  }
  const out: FloorChange[] = []
  for (const [k, members] of groups) {
    const all: { row: FloorRow; guess: FloorGuess | null }[] = [...members]
    const plain = bare.get(k)
    if (plain) all.unshift({ row: plain, guess: null })
    if (all.length < 2) continue
    const used = new Set<number>()
    const placed: { row: FloorRow; floor: number; label: string; building: string }[] = []
    // Numbers first, then the plain row (ground, if free), then the words without a number.
    for (const { row, guess } of all) {
      if (guess?.floor == null || used.has(guess.floor)) continue
      used.add(guess.floor)
      placed.push({ row, floor: guess.floor, label: guess.label, building: guess.building })
    }
    if (plain && !used.has(0)) {
      used.add(0)
      placed.push({ row: plain, floor: 0, label: '', building: plain.name })
    }
    for (const { row, guess } of all) {
      if (!guess || guess.floor != null) continue
      const step = guess.dir === 'down' ? -1 : 1
      let f = step
      while (used.has(f)) f += step
      if (normalizeFloor(f) !== f) continue
      used.add(f)
      placed.push({ row, floor: f, label: guess.label, building: guess.building })
    }
    if (placed.length < 2) continue
    // The floor nearest the ground leads, the upper one of two as near (as when a main floor leaves).
    const main = [...placed].sort((a, b) => Math.abs(a.floor) - Math.abs(b.floor) || b.floor - a.floor)[0]!
    const building = plain?.name ?? main.building
    const nameOf = (p: (typeof placed)[number]) => {
      // A row that was only a floor word ("Loft" in the folder "Old Mill") takes the building's name.
      if (guessFloor(p.row.name) || p.row === plain) return p.row.name
      return p === main ? building : `${building} – ${p.label || defaultFloorName(p.floor)}`
    }
    const mainName = nameOf(main)
    for (const p of placed) {
      const floorName = p.label && p.label.toLowerCase() !== defaultFloorName(p.floor).toLowerCase() ? p.label : ''
      const map: BundleMap = { ...p.row.map, floor: p.floor, ...(floorName ? { floorName } : {}) }
      if (p !== main) map.floorOf = mainName
      out.push({ uid: p.row.uid, name: nameOf(p), map })
    }
  }
  return out
}
