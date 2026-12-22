/**
 * Gathering engine: where the party is (grid cell, resource zones), search DCs with out-of-area
 * penalties and escalation per earlier find, search and gather outcomes with the rule's criticals,
 * yields, time and profession XP. Pure and unit-tested (tests/gathering.test.ts).
 */
import type { GatheringFindRecord, ZoneRecord } from '@shared/domain'
import {
  rankOf,
  type CharacterProfession,
  type GatheringParams,
  type ProfessionsParams,
  type ResourceTier,
  type ZoneResource
} from '@shared/professions'
import { roll, type RollMode, type Rng } from './diceEngine'
import { pointInPolygon } from './zones'

export interface GridLike {
  gridType: 'square' | 'hex' | 'none' | string
  gridSize: number
  gridOffsetX: number
  gridOffsetY: number
}

const mod = (n: number, m: number) => ((n % m) + m) % m

/**
 * The grid cell a point is in, as a stable key: `sq:col,row` or `hex:row,col` (pointy-top hexes laid
 * out as the grid layer draws them). Maps without a usable grid are one area (`map`).
 */
export function cellKey(grid: GridLike, x: number, y: number): string {
  const size = grid.gridSize
  if (!(size > 1) || grid.gridType === 'none') return 'map'
  if (grid.gridType === 'hex') {
    const r = size / Math.sqrt(3)
    const rowH = 1.5 * r
    const ox = mod(grid.gridOffsetX, size)
    const oy = mod(grid.gridOffsetY, rowH * 2)
    const approx = Math.round((y - oy) / rowH)
    let best = { row: approx, col: 0, d: Infinity }
    for (let row = approx - 1; row <= approx + 1; row++) {
      const cy = oy + row * rowH
      const shift = mod(row, 2) === 0 ? 0 : size / 2
      const col = Math.round((x - ox - shift) / size)
      const cx = ox + shift + col * size
      const d = (cx - x) ** 2 + (cy - y) ** 2
      if (d < best.d) best = { row, col, d }
    }
    return `hex:${best.row},${best.col}`
  }
  const col = Math.floor((x - grid.gridOffsetX) / size)
  const row = Math.floor((y - grid.gridOffsetY) / size)
  return `sq:${col},${row}`
}

export interface ResourceHere {
  /** The zone's series (its first version, or the world zone a campaign's version replaces), so finds count across versions. */
  zoneId: string
  zoneName: string
  resource: ZoneResource
  tier: ResourceTier | null
}

export function tierOf(rules: GatheringParams, id: string | null | undefined): ResourceTier | null {
  if (!id) return null
  const s = id.toLowerCase()
  return rules.tiers.find((t) => t.id === s || t.name.toLowerCase() === s) ?? null
}

/** Resources of the zones that contain the point (each zone's list, in zone order). */
export function resourcesAt(zones: readonly ZoneRecord[], x: number, y: number, rules: GatheringParams): ResourceHere[] {
  const out: ResourceHere[] = []
  for (const z of zones) {
    if (!z.resources?.length || !pointInPolygon({ x, y }, z.points)) continue
    for (const resource of z.resources) out.push({ zoneId: z.baseId ?? z.id, zoneName: z.name, resource, tier: tierOf(rules, resource.tier) })
  }
  return out
}

/** The area finds count in: the resource's zone with `escalationArea: zone`, else the grid cell. */
export function areaKeyFor(rules: GatheringParams, cell: string, zoneId: string | null): string {
  return rules.escalationArea === 'zone' && zoneId ? `zone:${zoneId}` : cell
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Earlier finds of the resource in the area that still count (newer than the respawn time). */
export function priorFinds(
  finds: readonly Pick<GatheringFindRecord, 'mapId' | 'areaKey' | 'resource' | 'foundAt'>[],
  where: { mapId: string | null; areaKey: string; resource: string },
  now: number,
  respawnDays: number | null
): number {
  const since = respawnDays === null ? -Infinity : now - respawnDays * 1440
  return finds.filter((f) => f.mapId === where.mapId && f.areaKey === where.areaKey && sameName(f.resource, where.resource) && f.foundAt > since && f.foundAt <= now).length
}

export interface DcPart {
  label: string
  value: number
}

export function searchDc(tier: ResourceTier, outOfArea: number, finds: number, escalation: number): { dc: number; parts: DcPart[] } {
  const parts: DcPart[] = [{ label: tier.name, value: tier.dc }]
  if (outOfArea > 0) parts.push({ label: 'Outside its areas', value: outOfArea })
  if (finds > 0 && escalation > 0) parts.push({ label: `${finds} earlier find${finds === 1 ? '' : 's'}`, value: finds * escalation })
  return { dc: parts.reduce((s, p) => s + p.value, 0), parts }
}

/* --------------------------------- rolls ---------------------------------- */

export interface D20 {
  rolls: number[]
  kept: number
  mode: RollMode
}

/** Rolls a d20 (two with advantage or disadvantage). */
export function rollD20(mode: RollMode = 'normal', rng?: Rng): D20 {
  const r = roll('1d20', { mode, rng })
  const t = r.terms.find((x) => x.kind === 'dice')
  const rolls = t && t.kind === 'dice' ? t.rolls.map((x) => x.value) : [r.total]
  return { rolls, kept: r.total, mode }
}

/** A d20 typed in by hand. */
export function typedD20(value: number): D20 {
  const v = Math.max(1, Math.min(20, Math.round(value)))
  return { rolls: [v], kept: v, mode: 'normal' }
}

export interface SearchOutcome {
  d20: D20
  bonus: number
  total: number
  dc: number
  success: boolean
  nat1: boolean
  nat20: boolean
  /** The tier found (a natural 20 may find a better one). */
  tierId: string
  note: string
}

export function searchOutcome(rules: GatheringParams, input: { d20: D20; bonus: number; dc: number; tier: ResourceTier }): SearchOutcome {
  const { d20, bonus, dc, tier } = input
  const nat1 = d20.kept === 1
  const nat20 = d20.kept === 20
  const total = d20.kept + bonus
  const c = rules.crits
  let success = total >= dc
  let note = ''
  let tierId = tier.id
  if (nat1 && c.nat1Fails) {
    success = false
    note = 'Natural 1: nothing'
  } else if (nat20 && c.nat20Succeeds) {
    success = true
    const better = c.nat20Tier ? tierOf(rules, c.nat20Tier) : null
    if (better) tierId = better.id
    note = better && better.id !== tier.id ? `Natural 20: ${better.name}` : 'Natural 20: found'
  }
  return { d20, bonus, total, dc, success, nat1, nat20, tierId, note }
}

export interface GatherOutcome {
  d20: D20
  bonus: number
  total: number
  units: number
  minutes: number
  /** XP for the units (find XP comes on top). */
  unitXp: number
  nat1: boolean
  nat20: boolean
  note: string
}

/** How many units a gather roll yields, how long it takes and the XP per unit. */
export function gatherOutcome(
  rules: GatheringParams,
  input: { d20: D20; bonus: number; tier: ResourceTier; rank: number; searchNat20: boolean }
): GatherOutcome {
  const { d20, bonus, tier, rank, searchNat20 } = input
  const c = rules.crits
  const nat1 = d20.kept === 1
  const nat20 = d20.kept === 20
  const total = d20.kept + bonus
  let units =
    rules.yield === 'points' ? Math.max(0, Math.floor(total / Math.max(0.5, tier.pointsPerUnit))) : total >= tier.dc ? 1 + Math.floor((total - tier.dc) / Math.max(1, rules.marginStep)) : 0
  let minutes: number | null = null
  const notes: string[] = []
  const sureFind = searchNat20 && c.nat20Succeeds
  if (nat1 && c.nat1Fails && !sureFind) {
    const salvage = c.nat1SalvageRank !== null && rank >= c.nat1SalvageRank && tier.dc <= c.nat1SalvageMaxDc
    units = salvage ? 1 : 0
    notes.push(salvage ? 'Natural 1: 1 unit salvaged' : 'Natural 1: nothing')
  }
  if (sureFind) {
    const min = Math.max(1, c.nat20MinUnits)
    if (units < min) units = min
  }
  if (nat20) {
    if (searchNat20 && c.double20) {
      units = Math.max(units, c.double20.units)
      minutes = c.double20.minutes
      notes.push(`Two natural 20s: ${units} units`)
    } else if (c.nat20Gather && (c.nat20Gather.tiers.length === 0 || c.nat20Gather.tiers.includes(tier.id))) {
      units = Math.max(units, c.nat20Gather.units)
      minutes = c.nat20Gather.minutes
      notes.push(`Natural 20: ${units} units`)
    }
  }
  return {
    d20,
    bonus,
    total,
    units,
    // Gathering nothing still takes the time of one unit.
    minutes: minutes ?? Math.max(1, units) * tier.minutesPerUnit,
    unitXp: units * tier.xpPerUnit,
    nat1,
    nat20,
    note: notes.join('; ')
  }
}

/* -------------------------------- gatherers ------------------------------- */

export function findProfession(profs: readonly CharacterProfession[] | undefined, name: string): CharacterProfession | null {
  return profs?.find((p) => sameName(p.name, name)) ?? null
}

export interface GathererBonus {
  rank: number
  title: string
  search: number
  gather: number
  parts: DcPart[]
}

/** A character's search and gather bonuses in a profession (rank, book penalty, gear, other). */
export function gathererBonus(prof: CharacterProfession, rules: ProfessionsParams, extra = 0): GathererBonus {
  const info = rankOf(prof, rules)
  const parts: DcPart[] = [{ label: info.title, value: info.bonus + info.bookPenalty }]
  if (info.bookPenalty) parts.push({ label: 'Book learning', value: -info.bookPenalty })
  if (prof.bonus) parts.push({ label: 'Other', value: prof.bonus })
  if (extra) parts.push({ label: 'This roll', value: extra })
  const base = info.bonus + prof.bonus + extra
  const gear = info.gearBonus
  return {
    rank: info.rank,
    title: info.title,
    search: base + (rules.gearOnSearch ? gear : 0),
    gather: base + gear,
    parts: gear ? [...parts, { label: info.gear?.name ?? 'Gear', value: gear }] : parts
  }
}

/** Can this character join a gathering party in the profession? */
export function canJoin(prof: CharacterProfession | null, profRules: ProfessionsParams, rules: GatheringParams): { ok: boolean; why: string } {
  if (!prof) return { ok: false, why: 'No such profession' }
  if (rules.helperMinRank !== null) {
    const rank = rankOf(prof, profRules).rank
    if (rank < rules.helperMinRank) return { ok: false, why: `Needs rank ${rules.helperMinRank}` }
  }
  return { ok: true, why: '' }
}

/** Mentor XP for a partner working with a higher-ranked gatherer. */
export function mentorXpFor(partnerRank: number, leaderRank: number, profRules: ProfessionsParams): number {
  if (partnerRank >= leaderRank) return 0
  if (profRules.mentorCap !== null && partnerRank >= profRules.mentorCap) return 0
  return profRules.mentorXp
}

/** Search rolls per day of travel at a pace. */
export function searchesPerDay(rules: GatheringParams, pace: string): number {
  return rules.pace.find((p) => sameName(p.pace, pace))?.rolls ?? 0
}
