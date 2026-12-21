/**
 * Professions, gathering and crafting: the settings of the `professions`, `gathering` and
 * `crafting` house rules (mastery ranks, gear, study, resource tiers, yields, criticals, work
 * blocks, complexity, salvage), their defaults and validation,
 * a character's professions and rank math. Pure: used by Main, the renderer and bundle import.
 *
 * The defaults are a small neutral example. A setting's own tables come from the House Rules page
 * or an import, never from here.
 */

export const PROFESSION_KINDS = ['gathering', 'crafting'] as const
export type ProfessionKind = (typeof PROFESSION_KINDS)[number]

export interface ProfessionDef {
  name: string
  kind: ProfessionKind
}

/** One mastery rank; its index is the rank number. */
export interface MasteryRank {
  title: string
  /** Total XP needed to reach it (rank 0 needs 0). */
  xp: number
  /** Added to the profession's search, gather and crafting rolls. */
  bonus: number
  /** Needs a breakthrough (a quest, research…) besides the XP. */
  gate: boolean
}

/** A set of (non-magical) profession tools. */
export interface GearTier {
  id: string
  name: string
  bonus: number
  /** Lowest rank that can use it. */
  minRank: number
}

export interface StudySource {
  id: string
  name: string
  /** XP per study session. */
  xp: number
  /** No more XP from it once the character has reached this rank (null = never stops). */
  capRank: number | null
}

export interface ProfessionsParams {
  professions: ProfessionDef[]
  ranks: MasteryRank[]
  gear: GearTier[]
  /** Gear also adds to search rolls (otherwise only gathering and crafting). */
  gearOnSearch: boolean
  /** Disadvantage in unfamiliar land or crafts below this rank (null = never). */
  unfamiliarBelow: number | null
  /** Learning from a book: the rank bonus is lowered by `penalty` until `fieldHours` of fieldwork. */
  bookStart: { penalty: number; fieldHours: number } | null
  /** XP per find for a partner working with a higher-ranked gatherer. */
  mentorXp: number
  /** Partners stop earning mentor XP at this rank (null = never). */
  mentorCap: number | null
  study: StudySource[]
  /** Length of one study session. */
  studyHours: number
}

export interface ResourceTier {
  id: string
  name: string
  /** Base search DC. */
  dc: number
  /** Gather roll points per unit (yield "points"). */
  pointsPerUnit: number
  /** Time to gather one unit. */
  minutesPerUnit: number
  /** Profession XP per unit gathered. */
  xpPerUnit: number
}

export interface PaceSearches {
  pace: string
  /** Search rolls per day of travel at this pace. */
  rolls: number
}

export const YIELD_MODES = ['points', 'margin'] as const
export type YieldMode = (typeof YIELD_MODES)[number]
export const YIELD_MODE_LABELS: Record<YieldMode, string> = {
  points: 'Gather total ÷ points per unit',
  margin: '1 unit on a success, +1 per step over the DC'
}

export interface GatheringCrits {
  /** A natural 1 fails a search or gather roll. */
  nat1Fails: boolean
  /** Gatherers of this rank or higher still gather 1 unit on a natural 1… */
  nat1SalvageRank: number | null
  /** …from tiers with a DC up to this. */
  nat1SalvageMaxDc: number
  /** A natural 20 on a search always finds something. */
  nat20Succeeds: boolean
  /** A natural 20 on a search finds this tier instead (null = the tier searched for). */
  nat20Tier: string | null
  /** After a natural 20 search the gather can't fail and yields at least this many units (0 = no minimum). */
  nat20MinUnits: number
  /** A natural 20 on the gather roll: at least `units`, in `minutes` (null = the usual time), on these tiers (empty = all). */
  nat20Gather: { units: number; minutes: number | null; tiers: string[] } | null
  /** Natural 20 on both the search and the gather. */
  double20: { units: number; minutes: number | null } | null
}

export interface GatheringParams {
  tiers: ResourceTier[]
  yield: YieldMode
  /** Yield "margin": one more unit per this many points over the DC. */
  marginStep: number
  /** XP for each successful search. */
  findXp: number
  /** DC penalties for searching where the map lists no such resource (the DM picks one). */
  outOfArea: number[]
  /** +DC per earlier find of the resource in the same area. */
  escalation: number
  /** The area finds count in: the grid cell of the party token, or the resource zone. */
  escalationArea: 'cell' | 'zone'
  /** Finds stop counting after this many days, unless a zone sets its own (null = never). */
  respawnDays: number | null
  /** One search while stopped. */
  searchMinutes: number
  /** Searches per day while travelling (the time is part of the day's travel). */
  pace: PaceSearches[]
  /** How many characters can gather at once (null = everyone). */
  maxGatherers: number | null
  /** Helpers need at least this rank in the profession (null = they only need the profession). */
  helperMinRank: number | null
  crits: GatheringCrits
}

/** How hard a recipe is to make: adds to the crafting check's DC. */
export interface ComplexityLevel {
  id: string
  name: string
  dc: number
}

/** Work blocks are multiplied for materials of a gathering tier. */
export interface TierBlocks {
  /** A tier id of the gathering rule. */
  tier: string
  multiplier: number
}

export interface CraftingCrits {
  /** A natural 1 fails the check. */
  nat1Fails: boolean
  /** A natural 1 ruins the materials: a failure gives nothing back. */
  nat1Ruins: boolean
  /** A natural 1 on a check of `maxDc` or lower may be re-rolled once, for `minutes` more work (null = no re-roll). */
  reroll: { maxDc: number; minutes: number } | null
  /** A natural 20 succeeds. */
  nat20Succeeds: boolean
  /** A natural 20 halves the work blocks (rounded up). */
  nat20Halves: boolean
}

export const CRAFT_DC_FROM = ['tier', 'fixed'] as const
export type CraftDcFrom = (typeof CRAFT_DC_FROM)[number]

export interface SalvageParams {
  /** Share of an item's materials kept when it is taken apart, as a percent range (rolled between the two). */
  mundane: [number, number]
  magic: [number, number]
  /** Work blocks taking an item apart takes. */
  blocks: number
}

export interface CraftingParams {
  /** Length of one work block. */
  blockMinutes: number
  /** Hours of work in a work day (the Crafting page's *Work a day*). */
  workDayHours: number
  /** The check's base DC when a recipe gives none: the material tier's DC in the gathering rule, or `baseDc`. */
  dcFrom: CraftDcFrom
  baseDc: number
  complexity: ComplexityLevel[]
  /** Work blocks × this for materials of a tier (tiers not listed: × 1). */
  tierBlocks: TierBlocks[]
  /** Round the multiplied blocks up (otherwise to the nearest, at least 1). */
  roundUp: boolean
  /** Profession XP for a finished item: per block of work, and once on success. */
  xpPerBlock: number
  successXp: number
  /** Share of the materials a failed check gives back (percent). */
  failReturnPct: number
  crits: CraftingCrits
  salvage: SalvageParams
}

/** A resource a map zone holds. */
export interface ZoneResource {
  name: string
  profession: string
  /** A tier id of the gathering rule. */
  tier: string
  /** Overrides the rule's respawn days (null = the rule's). */
  respawnDays: number | null
}

/** A profession on a character sheet. */
export interface CharacterProfession {
  /** Matches the rule's profession by name (case-insensitive). */
  name: string
  xp: number
  /** Gear tier id. */
  gear: string | null
  /** Learned from a book: the bonus is lowered until the field hours are done. */
  bookOnly: boolean
  fieldMinutes: number
  /** Gated ranks the character has broken through to. */
  unlocked: number[]
  /** Other bonus on its checks (species, magic items). */
  bonus: number
}

/* -------------------------------- defaults -------------------------------- */

export function defaultProfessions(): ProfessionsParams {
  return {
    professions: [
      ...['Mining', 'Herbalism', 'Logging', 'Fishing', 'Skinning'].map((name) => ({ name, kind: 'gathering' as const })),
      ...['Smithing', 'Woodworking', 'Alchemy', 'Leatherworking', 'Cooking'].map((name) => ({ name, kind: 'crafting' as const }))
    ],
    ranks: [
      { title: 'Novice', xp: 0, bonus: 1, gate: false },
      { title: 'Apprentice', xp: 100, bonus: 2, gate: false },
      { title: 'Journeyman', xp: 400, bonus: 3, gate: false },
      { title: 'Expert', xp: 1200, bonus: 4, gate: false },
      { title: 'Master', xp: 3000, bonus: 5, gate: false }
    ],
    gear: [
      { id: 'basic', name: 'Basic tools', bonus: 1, minRank: 0 },
      { id: 'fine', name: 'Fine tools', bonus: 2, minRank: 2 },
      { id: 'masterwork', name: 'Masterwork tools', bonus: 3, minRank: 4 }
    ],
    gearOnSearch: false,
    unfamiliarBelow: 2,
    bookStart: null,
    mentorXp: 5,
    mentorCap: null,
    study: [
      { id: 'field-guide', name: 'Field guide', xp: 10, capRank: 1 },
      { id: 'treatise', name: 'Treatise', xp: 40, capRank: 3 }
    ],
    studyHours: 4
  }
}

export function defaultGathering(): GatheringParams {
  const tier = (id: string, name: string, dc: number, pointsPerUnit: number, minutesPerUnit: number, xpPerUnit: number): ResourceTier => ({
    id,
    name,
    dc,
    pointsPerUnit,
    minutesPerUnit,
    xpPerUnit
  })
  return {
    tiers: [
      tier('common', 'Common', 10, 4, 10, 1),
      tier('uncommon', 'Uncommon', 13, 5, 20, 3),
      tier('rare', 'Rare', 16, 6, 30, 8),
      tier('very-rare', 'Very rare', 19, 7, 60, 20),
      tier('legendary', 'Legendary', 22, 8, 120, 50)
    ],
    yield: 'margin',
    marginStep: 5,
    findXp: 5,
    outOfArea: [5, 10],
    escalation: 2,
    escalationArea: 'cell',
    respawnDays: 7,
    searchMinutes: 30,
    pace: [
      { pace: 'Fast', rolls: 0 },
      { pace: 'Normal', rolls: 1 },
      { pace: 'Slow', rolls: 2 }
    ],
    maxGatherers: null,
    helperMinRank: null,
    crits: {
      nat1Fails: false,
      nat1SalvageRank: null,
      nat1SalvageMaxDc: 13,
      nat20Succeeds: false,
      nat20Tier: null,
      nat20MinUnits: 0,
      nat20Gather: null,
      double20: null
    }
  }
}

export function defaultCrafting(): CraftingParams {
  return {
    blockMinutes: 60,
    workDayHours: 8,
    dcFrom: 'tier',
    baseDc: 10,
    complexity: [
      { id: 'simple', name: 'Simple', dc: 0 },
      { id: 'standard', name: 'Standard', dc: 2 },
      { id: 'complex', name: 'Complex', dc: 5 }
    ],
    tierBlocks: [],
    roundUp: true,
    xpPerBlock: 1,
    successXp: 10,
    failReturnPct: 50,
    crits: { nat1Fails: true, nat1Ruins: false, reroll: null, nat20Succeeds: true, nat20Halves: false },
    salvage: { mundane: [50, 50], magic: [50, 50], blocks: 1 }
  }
}

/* -------------------------------- normalize ------------------------------- */

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const num = (v: unknown, d: number, min: number, max: number): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d
}
const int = (v: unknown, d: number, min: number, max: number) => Math.round(num(v, d, min, max))
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '')
/** `null`, `""` or a missing value → null; otherwise a whole number in range. */
const optInt = (v: unknown, d: number | null, min: number, max: number): number | null =>
  v === null || v === '' ? null : v === undefined ? d : int(v, d ?? min, min, max)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** A lower-case id from a name, unique among `taken`. */
export function slugId(name: string, taken: Iterable<string> = []): string {
  const used = new Set(taken)
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'entry'
  let id = base
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`
  return id
}

function idFor(raw: unknown, name: string, taken: string[]): string {
  const given = str(raw, 60).toLowerCase()
  const id = given && /^[a-z0-9-]+$/.test(given) && !taken.includes(given) ? given : slugId(name, taken)
  taken.push(id)
  return id
}

export function normalizeProfessions(raw: unknown): ProfessionsParams {
  const d = defaultProfessions()
  const r = obj(raw)
  const seen = new Set<string>()
  const professions: ProfessionDef[] = []
  for (const p of list(r.professions)) {
    const o = typeof p === 'string' ? { name: p } : obj(p)
    const name = str(o.name)
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    professions.push({ name, kind: o.kind === 'crafting' ? 'crafting' : 'gathering' })
  }
  const ranks: MasteryRank[] = []
  for (const x of list(r.ranks)) {
    const o = obj(x)
    const title = str(o.title ?? o.name) || `Rank ${ranks.length}`
    const prev = ranks[ranks.length - 1]
    const xp = ranks.length === 0 ? 0 : Math.max(prev ? prev.xp : 0, int(o.xp, prev ? prev.xp : 0, 0, 100000000))
    ranks.push({ title, xp, bonus: int(o.bonus, ranks.length, -20, 50), gate: ranks.length > 0 && bool(o.gate, false) })
    if (ranks.length >= 30) break
  }
  const gearIds: string[] = []
  const gear: GearTier[] = []
  for (const x of list(r.gear)) {
    const o = obj(x)
    const name = str(o.name)
    if (!name) continue
    gear.push({ id: idFor(o.id, name, gearIds), name, bonus: int(o.bonus, 0, -20, 50), minRank: int(o.minRank, 0, 0, 29) })
    if (gear.length >= 20) break
  }
  const studyIds: string[] = []
  const study: StudySource[] = []
  for (const x of list(r.study)) {
    const o = obj(x)
    const name = str(o.name)
    if (!name) continue
    study.push({ id: idFor(o.id, name, studyIds), name, xp: int(o.xp, 0, 0, 1000000), capRank: optInt(o.capRank, null, 0, 29) })
    if (study.length >= 30) break
  }
  const book = r.bookStart === undefined ? d.bookStart : r.bookStart === null || r.bookStart === false ? null : obj(r.bookStart)
  return {
    professions: Array.isArray(r.professions) ? professions.slice(0, 60) : d.professions,
    ranks: ranks.length ? ranks : d.ranks,
    gear: Array.isArray(r.gear) ? gear : d.gear,
    gearOnSearch: bool(r.gearOnSearch, d.gearOnSearch),
    unfamiliarBelow: optInt(r.unfamiliarBelow, d.unfamiliarBelow, 0, 30),
    bookStart: book ? { penalty: int(book.penalty, 1, 0, 20), fieldHours: num(book.fieldHours, 4, 0, 10000) } : null,
    mentorXp: int(r.mentorXp, d.mentorXp, 0, 100000),
    mentorCap: optInt(r.mentorCap, d.mentorCap, 0, 29),
    study: Array.isArray(r.study) ? study : d.study,
    studyHours: num(r.studyHours, d.studyHours, 0.25, 1000)
  }
}

function normalizeTiers(v: unknown, d: ResourceTier[]): ResourceTier[] {
  if (!Array.isArray(v)) return d
  const ids: string[] = []
  const out: ResourceTier[] = []
  for (const x of v) {
    const o = obj(x)
    const name = str(o.name)
    if (!name) continue
    const dc = int(o.dc, 10, 0, 60)
    out.push({
      id: idFor(o.id, name, ids),
      name,
      dc,
      pointsPerUnit: num(o.pointsPerUnit, Math.max(1, dc), 0.5, 1000),
      minutesPerUnit: num(o.minutesPerUnit, 10, 0, 100000),
      xpPerUnit: num(o.xpPerUnit, 0, 0, 100000)
    })
    if (out.length >= 20) break
  }
  return out.length ? out : d
}

export function normalizeGathering(raw: unknown): GatheringParams {
  const d = defaultGathering()
  const r = obj(raw)
  const tiers = normalizeTiers(r.tiers, d.tiers)
  const tierId = (v: unknown): string | null => {
    const s = str(v).toLowerCase()
    return tiers.find((t) => t.id === s || t.name.toLowerCase() === s)?.id ?? null
  }
  const c = obj(r.crits)
  const dc = d.crits
  const g20 = c.nat20Gather === undefined ? dc.nat20Gather : c.nat20Gather === null || c.nat20Gather === false ? null : obj(c.nat20Gather)
  const d20 = c.double20 === undefined ? dc.double20 : c.double20 === null || c.double20 === false ? null : obj(c.double20)
  const minutes = (v: unknown) => optInt(v, null, 0, 100000)
  const pace: PaceSearches[] = []
  for (const x of list(r.pace)) {
    const o = obj(x)
    const p = str(o.pace ?? o.name, 40)
    if (p && !pace.some((q) => q.pace.toLowerCase() === p.toLowerCase())) pace.push({ pace: p, rolls: int(o.rolls, 1, 0, 50) })
    if (pace.length >= 10) break
  }
  const outOfArea = Array.isArray(r.outOfArea) ? [...new Set(r.outOfArea.map((x) => int(x, 0, 0, 100)).filter((x) => x > 0))].sort((a, b) => a - b).slice(0, 6) : d.outOfArea
  return {
    tiers,
    yield: r.yield === 'points' || r.yield === 'margin' ? r.yield : d.yield,
    marginStep: int(r.marginStep, d.marginStep, 1, 100),
    findXp: num(r.findXp, d.findXp, 0, 100000),
    outOfArea,
    escalation: int(r.escalation, d.escalation, 0, 100),
    escalationArea: r.escalationArea === 'zone' || r.escalationArea === 'cell' ? r.escalationArea : d.escalationArea,
    respawnDays: r.respawnDays === null || r.respawnDays === '' ? null : num(r.respawnDays, d.respawnDays ?? 7, 0, 100000),
    searchMinutes: int(r.searchMinutes, d.searchMinutes, 1, 100000),
    pace: Array.isArray(r.pace) ? pace : d.pace,
    maxGatherers: optInt(r.maxGatherers, d.maxGatherers, 1, 50),
    helperMinRank: optInt(r.helperMinRank, d.helperMinRank, 0, 29),
    crits: {
      nat1Fails: bool(c.nat1Fails, dc.nat1Fails),
      nat1SalvageRank: optInt(c.nat1SalvageRank, dc.nat1SalvageRank, 0, 29),
      nat1SalvageMaxDc: int(c.nat1SalvageMaxDc, dc.nat1SalvageMaxDc, 0, 60),
      nat20Succeeds: bool(c.nat20Succeeds, dc.nat20Succeeds) || (c.nat20Tier !== undefined && c.nat20Tier !== null && !!tierId(c.nat20Tier)),
      nat20Tier: c.nat20Tier === undefined ? dc.nat20Tier : tierId(c.nat20Tier),
      nat20MinUnits: int(c.nat20MinUnits, dc.nat20MinUnits, 0, 1000),
      nat20Gather: g20
        ? {
            units: int(g20.units, 1, 0, 1000),
            minutes: minutes(g20.minutes),
            tiers: list(g20.tiers)
              .map(tierId)
              .filter((t): t is string => !!t)
          }
        : null,
      double20: d20 ? { units: int(d20.units, 1, 0, 1000), minutes: minutes(d20.minutes) } : null
    }
  }
}

/** A percent range [low, high] (one number = both ends). */
function pctRange(v: unknown, d: [number, number]): [number, number] {
  const pair = Array.isArray(v) ? v : typeof v === 'number' || typeof v === 'string' ? [v, v] : null
  if (!pair || pair.length === 0) return d
  const a = int(pair[0], d[0], 0, 100)
  const b = int(pair[1] ?? pair[0], a, 0, 100)
  return a <= b ? [a, b] : [b, a]
}

export function normalizeCrafting(raw: unknown): CraftingParams {
  const d = defaultCrafting()
  const r = obj(raw)
  const ids: string[] = []
  const complexity: ComplexityLevel[] = []
  for (const x of list(r.complexity)) {
    const o = obj(x)
    const name = str(o.name)
    if (!name) continue
    complexity.push({ id: idFor(o.id, name, ids), name, dc: int(o.dc, 0, -20, 60) })
    if (complexity.length >= 12) break
  }
  const tierBlocks: TierBlocks[] = []
  for (const x of list(r.tierBlocks)) {
    const o = obj(x)
    const tier = str(o.tier, 60).toLowerCase()
    if (!tier || tierBlocks.some((t) => t.tier === tier)) continue
    tierBlocks.push({ tier, multiplier: num(o.multiplier, 1, 0.1, 100) })
    if (tierBlocks.length >= 20) break
  }
  const c = obj(r.crits)
  const dc = d.crits
  const re = c.reroll === undefined ? dc.reroll : c.reroll === null || c.reroll === false ? null : obj(c.reroll)
  const s = obj(r.salvage)
  return {
    blockMinutes: int(r.blockMinutes, d.blockMinutes, 1, 100000),
    workDayHours: num(r.workDayHours, d.workDayHours, 0.25, 24),
    dcFrom: r.dcFrom === 'tier' || r.dcFrom === 'fixed' ? r.dcFrom : d.dcFrom,
    baseDc: int(r.baseDc, d.baseDc, 0, 60),
    complexity: Array.isArray(r.complexity) ? complexity : d.complexity,
    tierBlocks: Array.isArray(r.tierBlocks) ? tierBlocks : d.tierBlocks,
    roundUp: bool(r.roundUp, d.roundUp),
    xpPerBlock: num(r.xpPerBlock, d.xpPerBlock, 0, 100000),
    successXp: num(r.successXp, d.successXp, 0, 100000),
    failReturnPct: int(r.failReturnPct, d.failReturnPct, 0, 100),
    crits: {
      nat1Fails: bool(c.nat1Fails, dc.nat1Fails),
      nat1Ruins: bool(c.nat1Ruins, dc.nat1Ruins),
      reroll: re ? { maxDc: int(re.maxDc, 15, 0, 60), minutes: int(re.minutes, 0, 0, 100000) } : null,
      nat20Succeeds: bool(c.nat20Succeeds, dc.nat20Succeeds),
      nat20Halves: bool(c.nat20Halves, dc.nat20Halves)
    },
    salvage: {
      mundane: pctRange(s.mundane, d.salvage.mundane),
      magic: pctRange(s.magic, d.salvage.magic),
      blocks: int(s.blocks, d.salvage.blocks, 0, 10000)
    }
  }
}

export function describeCrafting(raw: unknown): string {
  const c = normalizeCrafting(raw)
  const levels = c.complexity.map((x) => `${x.name} +${x.dc}`).join(', ')
  return `${c.blockMinutes}-minute blocks; DC ${c.dcFrom === 'tier' ? 'by material tier' : c.baseDc}${levels ? ` (${levels})` : ''}; ${c.failReturnPct}% back on a failure`
}

export function describeProfessions(raw: unknown): string {
  const p = normalizeProfessions(raw)
  const top = p.ranks[p.ranks.length - 1]
  return `${p.professions.length} professions, ranks 0–${p.ranks.length - 1}${top ? ` (${top.title} at ${top.xp.toLocaleString('en-US')} XP)` : ''}, ${p.gear.length} gear tiers`
}

export function describeGathering(raw: unknown): string {
  const g = normalizeGathering(raw)
  const dcs = g.tiers.map((t) => `${t.name} DC ${t.dc}`).join(', ')
  return `${dcs}; search ${g.searchMinutes} min; +${g.escalation} DC per find`
}

/* ---------------------------- character state ----------------------------- */

export function normalizeCharacterProfession(raw: unknown): CharacterProfession | null {
  const r = typeof raw === 'string' ? { name: raw } : obj(raw)
  const name = str(r.name ?? r.profession)
  if (!name) return null
  const unlocked = list(r.unlocked)
    .map((x) => int(x, -1, -1, 29))
    .filter((x) => x >= 1)
  return {
    name,
    xp: int(r.xp, 0, 0, 100000000),
    gear: str(r.gear, 60).toLowerCase() || null,
    bookOnly: r.bookOnly === true,
    fieldMinutes: int(r.fieldMinutes, 0, 0, 100000000),
    unlocked: [...new Set(unlocked)].sort((a, b) => a - b),
    bonus: int(r.bonus, 0, -20, 50)
  }
}

export function normalizeCharacterProfessions(v: unknown): CharacterProfession[] {
  const out: CharacterProfession[] = []
  for (const x of list(v)) {
    const p = normalizeCharacterProfession(x)
    if (p && !out.some((q) => q.name.toLowerCase() === p.name.toLowerCase())) out.push(p)
    if (out.length >= 30) break
  }
  return out
}

export function newCharacterProfession(name: string, rules: ProfessionsParams | null): CharacterProfession {
  const gear = rules?.gear.find((g) => g.minRank === 0)
  return { name, xp: 0, gear: gear?.id ?? null, bookOnly: false, fieldMinutes: 0, unlocked: [], bonus: 0 }
}

export function normalizeZoneResources(v: unknown): ZoneResource[] {
  const out: ZoneResource[] = []
  for (const x of list(v)) {
    const o = obj(x)
    const name = str(o.name)
    if (!name) continue
    out.push({
      name,
      profession: str(o.profession),
      tier: str(o.tier, 60).toLowerCase(),
      respawnDays: o.respawnDays === null || o.respawnDays === undefined || o.respawnDays === '' ? null : num(o.respawnDays, 7, 0, 100000)
    })
    if (out.length >= 40) break
  }
  return out
}

/* -------------------------------- rank math ------------------------------- */

export interface RankInfo {
  rank: number
  title: string
  /** Rank bonus, less the book penalty while it lasts. */
  bonus: number
  /** The book penalty applies. */
  bookPenalty: number
  /** XP of the next rank (null = top). */
  nextXp: number | null
  /** The next rank needs a breakthrough the character hasn't made, and the XP is there. */
  waitingForBreakthrough: number | null
  gear: GearTier | null
  /** The gear's bonus, 0 when the rank is too low for it. */
  gearBonus: number
  gearTooHigh: boolean
}

export function professionDef(rules: ProfessionsParams | null, name: string): ProfessionDef | null {
  return rules?.professions.find((p) => p.name.toLowerCase() === name.trim().toLowerCase()) ?? null
}

/** The rank a profession's XP and breakthroughs give. */
export function rankOf(prof: CharacterProfession, rules: ProfessionsParams): RankInfo {
  let rank = 0
  let waiting: number | null = null
  for (let i = 1; i < rules.ranks.length; i++) {
    const r = rules.ranks[i]!
    if (prof.xp < r.xp) break
    if (r.gate && !prof.unlocked.includes(i)) {
      waiting = i
      break
    }
    rank = i
  }
  const r = rules.ranks[rank] ?? { title: 'Rank 0', bonus: 0 }
  const fieldNeeded = rules.bookStart ? rules.bookStart.fieldHours * 60 : 0
  const bookPenalty = rules.bookStart && prof.bookOnly && prof.fieldMinutes < fieldNeeded ? rules.bookStart.penalty : 0
  const gear = prof.gear ? (rules.gear.find((g) => g.id === prof.gear) ?? null) : null
  const gearTooHigh = !!gear && gear.minRank > rank
  const next = rules.ranks[rank + 1]
  return {
    rank,
    title: r.title,
    bonus: r.bonus - bookPenalty,
    bookPenalty,
    nextXp: next ? next.xp : null,
    waitingForBreakthrough: waiting,
    gear,
    gearBonus: gear && !gearTooHigh ? gear.bonus : 0,
    gearTooHigh
  }
}

/** Adds XP (and field time); reports the rank before and after. The book penalty ends by itself once the field time is done. */
export function gainXp(
  prof: CharacterProfession,
  rules: ProfessionsParams,
  xp: number,
  fieldMinutes = 0
): { next: CharacterProfession; from: number; to: number } {
  const from = rankOf(prof, rules).rank
  const next = { ...prof, xp: Math.max(0, Math.round(prof.xp + xp)), fieldMinutes: Math.max(0, Math.round(prof.fieldMinutes + fieldMinutes)) }
  return { next, from, to: rankOf(next, rules).rank }
}

/** Disadvantage in unfamiliar land or crafts at this rank? */
export function unfamiliarDisadvantage(rules: ProfessionsParams, rank: number): boolean {
  return rules.unfamiliarBelow !== null && rank < rules.unfamiliarBelow
}

/** XP a study session gives at this rank (0 once the source's cap is reached). */
export function studyXp(source: StudySource, rank: number): number {
  return source.capRank !== null && rank >= source.capRank ? 0 : source.xp
}
