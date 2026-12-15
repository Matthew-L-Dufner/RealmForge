/**
 * Player characters from fillable PDF character sheets (D&D Beyond's "Export to PDF" and the
 * official fillable 5e sheet). The form field values are read offline with pdf.js; field names
 * are matched loosely (case, spaces and punctuation ignored) because each sheet spells them
 * differently ("CLASS  LEVEL" / "ClassLevel", "MaxHP" / "HPMax", "Passive1" / "Passive").
 */
import { normalizeBundle, type BundleCharacter } from '@shared/importBundle'

export type FormFields = Record<string, string>

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '')

const FIELDS = {
  name: ['charactername', 'name', 'charactername2'],
  classes: ['classlevel', 'classandlevel', 'class'],
  player: ['playername', 'player'],
  species: ['race', 'species', 'racespecies'],
  xp: ['experiencepoints', 'xp', 'experience'],
  ac: ['ac', 'armorclass'],
  init: ['init', 'initiative'],
  speed: ['speed'],
  hpMax: ['maxhp', 'hpmax', 'hitpointmaximum'],
  passivePerception: ['passive1', 'passive', 'passiveperception', 'passivewisdomperception'],
  passiveInsight: ['passive2', 'passiveinsight', 'passivewisdominsight'],
  passiveInvestigation: ['passive3', 'passiveinvestigation', 'passiveintelligenceinvestigation'],
  senses: ['additionalsenses', 'senses'],
  str: ['str', 'strength'],
  dex: ['dex', 'dexterity'],
  con: ['con', 'constitution'],
  int: ['int', 'intelligence'],
  wis: ['wis', 'wisdom'],
  cha: ['cha', 'charisma'],
  cp: ['cp'],
  sp: ['sp'],
  ep: ['ep'],
  gp: ['gp'],
  pp: ['pp']
} as const

/** Long text fields, in the order they go into the character's notes. */
const NOTE_FIELDS: [string, RegExp][] = [
  ['Background', /^background$/],
  ['Alignment', /^alignment$/],
  ['Features & traits', /^(featurestraits|featuresandtraits|features)\d*$/],
  ['Proficiencies & languages', /^(proficiencieslang|proficienciesandlanguages|otherproficienciesandlanguages)\d*$/],
  ['Equipment', /^(equipment|eq)\d*$/],
  ['Personality traits', /^personalitytraits$/],
  ['Ideals', /^ideals$/],
  ['Bonds', /^bonds$/],
  ['Flaws', /^flaws$/],
  ['Appearance', /^(appearance|characterappearance)$/],
  ['Backstory', /^(backstory|characterbackstory)$/],
  ['Allies & organizations', /^(allies|alliesorganizations|factionname)\d*$/]
]

const intOf = (s: string | undefined): number | null => {
  const m = /[-+−]?\s*\d+/.exec(s ?? '')
  return m ? Number(m[0].replace(/[\s+]/g, '').replace('−', '-')) : null
}

/**
 * A character from a sheet's form fields, or null when the fields don't look like a character
 * sheet (it needs a name and a class/level or most of the ability scores).
 */
export function characterFromFormFields(fields: FormFields): BundleCharacter | null {
  const byKey = new Map<string, string>()
  for (const [k, v] of Object.entries(fields)) {
    const key = norm(k)
    const val = v.replace(/\r\n?/g, '\n').trim()
    if (key && val && !byKey.has(key)) byKey.set(key, val)
  }
  const get = (names: readonly string[]) => names.map((n) => byKey.get(n)).find((v) => v !== undefined)
  const name = get(FIELDS.name)
  if (!name) return null
  const abilities = Object.fromEntries((['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((k) => [k, intOf(get(FIELDS[k]))]))
  const scores = Object.values(abilities).filter((n) => n !== null && n >= 1 && n <= 30).length
  const classes = (get(FIELDS.classes) ?? '').replace(/\s+/g, ' ')
  if (!classes && scores < 4) return null

  const spellDc = [...byKey.entries()].find(([k]) => k.startsWith('spellsavedc'))?.[1]
  const notes: string[] = []
  for (const [label, re] of NOTE_FIELDS) {
    const vals = [...byKey.entries()].filter(([k]) => re.test(k)).map(([, v]) => v)
    if (vals.length) notes.push(`## ${label}\n\n${vals.join('\n\n')}`)
  }
  const xpText = get(FIELDS.xp) ?? ''
  // Spell names: D&D Beyond's "spellName0…", the official sheet's "Spells 1014…". Headers such as
  // "=== CANTRIPS ===" are skipped; levels and concentration come from the compendium on import.
  const spells = [...byKey.entries()]
    .filter(([k]) => /^spellname\d+$|^spells\d{4}$/.test(k))
    .sort(([a], [b]) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, '')))
    .map(([, v]) => v.split('\n')[0]!.trim())
    .filter((v) => v && !/^[=\-–—*]|^(cantrips?|\d(st|nd|rd|th)\s+level)\b/i.test(v))
  const raw = {
    name,
    player: get(FIELDS.player) ?? '',
    species: get(FIELDS.species) ?? '',
    classes,
    ac: intOf(get(FIELDS.ac)),
    hpMax: intOf(get(FIELDS.hpMax)),
    speed: intOf(get(FIELDS.speed)),
    initiativeBonus: intOf(get(FIELDS.init)),
    passivePerception: intOf(get(FIELDS.passivePerception)),
    passiveInsight: intOf(get(FIELDS.passiveInsight)),
    passiveInvestigation: intOf(get(FIELDS.passiveInvestigation)),
    spellSaveDc: intOf(spellDc),
    senses: get(FIELDS.senses) ?? '',
    abilities: Object.fromEntries(Object.entries(abilities).filter(([, v]) => v !== null)),
    // "Milestone" sheets have no XP number.
    xp: /\d/.test(xpText) ? intOf(xpText.replace(/,/g, '')) : 0,
    coins: Object.fromEntries((['cp', 'sp', 'ep', 'gp', 'pp'] as const).map((k) => [k, intOf(get(FIELDS[k])?.replace(/,/g, '')) ?? 0])),
    notes: notes.join('\n\n'),
    spells
  }
  return normalizeBundle({ characters: [raw] }).bundle.characters[0] ?? null
}
