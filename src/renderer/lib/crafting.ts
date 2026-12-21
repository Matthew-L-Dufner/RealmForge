/**
 * Crafting engine: recipes read from their wiki pages (materials, result, work blocks, DC), the
 * crafting check's DC and work blocks under the crafting rule (material tier, complexity, tier
 * multipliers), materials matched against the party's loot, the check with the rule's criticals,
 * profession XP, failure returns and salvage. Pure and unit-tested (tests/crafting.test.ts).
 */
import type { CraftCheck, CraftMaterial, LootItemRecord, WikiPageRecord } from '@shared/domain'
import type { ComplexityLevel, CraftingParams, GatheringParams, ResourceTier } from '@shared/professions'
import type { Rng } from './diceEngine'
import type { D20, DcPart } from './gathering'

/* -------------------------------- parsing --------------------------------- */

/** One material line of a recipe: "2 Iron ingot", "4–6 Planks", "1 Haft / Leather grip (wrapped)". */
export interface MaterialNeed {
  text: string
  qty: number
  /** Upper end of a range ("4–6"): the crafter uses between `qty` and `qtyMax`. */
  qtyMax: number
  /** The material, then any alternatives written with "/" or "or". */
  names: string[]
  /** Words in brackets: "(heads)". */
  note: string
}

const DASH = /\s*[-–—]\s*|\s+to\s+/
const QTY_RE = /^(\d+(?:\.\d+)?)(?:(?:\s*[-–—]\s*|\s+to\s+)(\d+(?:\.\d+)?))?\s*(?:x|×)?\s+/i
const UNIT_WORDS = /^(?:units?|pieces?|pcs?\.?|portions?|measures?|doses?|bundles?\s+of|lots?\s+of|sets?\s+of)\s+(?:of\s+)?/i

function splitTop(text: string, seps: RegExp): string[] {
  // Splits outside brackets only.
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === '(' || ch === '[') depth++
    else if ((ch === ')' || ch === ']') && depth > 0) depth--
    if (depth === 0) {
      const m = seps.exec(text.slice(i))
      if (m && m.index === 0 && m[0].length > 0) {
        out.push(cur)
        cur = ''
        i += m[0].length - 1
        continue
      }
    }
    cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

/** "2 Iron ingot + 1 Leather strip", one per line, or separated by commas, semicolons or "and". */
export function parseMaterials(text: string): MaterialNeed[] {
  const out: MaterialNeed[] = []
  for (const raw of splitTop(String(text ?? ''), /^(?:\s*[+,;\n]\s*|\s+and\s+|\s+plus\s+)/i)) {
    let t = raw.replace(/^[-*•]\s*/, '').trim()
    if (!t) continue
    const notes: string[] = []
    t = t.replace(/\s*[([]([^)\]]*)[)\]]/g, (_m, n: string) => {
      if (n.trim()) notes.push(n.trim())
      return ''
    }).trim()
    let qty = 1
    let qtyMax = 1
    const m = QTY_RE.exec(t)
    if (m) {
      qty = Number(m[1])
      qtyMax = m[2] ? Number(m[2]) : qty
      t = t.slice(m[0].length)
    } else {
      // "Iron ingot x2", "Iron ingot ×2"
      const tail = /\s+(?:x|×)\s*(\d+)$/i.exec(t) ?? /\s+(\d+)\s*(?:x|×)$/i.exec(t)
      if (tail) {
        qty = qtyMax = Number(tail[1])
        t = t.slice(0, tail.index)
      }
    }
    t = t.replace(UNIT_WORDS, '').trim()
    if (qtyMax < qty) [qty, qtyMax] = [qtyMax, qty]
    const names = splitTop(t, /^(?:\s*\/\s*|\s+or\s+)/i).map((n) => n.replace(/\.$/, '').trim()).filter(Boolean)
    if (!names.length) continue
    out.push({ text: raw.trim(), qty: Math.max(0, qty), qtyMax: Math.max(0, qtyMax), names, note: notes.join('; ') })
    if (out.length >= 40) break
  }
  return out
}

/** "10 Arrows", "Arrows (x10)", "Healing salve": the result and how many. */
export function parseQtyName(text: string): { qty: number; name: string } {
  let t = String(text ?? '').trim()
  let qty = 1
  const lead = /^(\d+)\s*(?:x|×)?\s+(.+)$/i.exec(t)
  if (lead) {
    qty = Number(lead[1])
    t = lead[2]!
  } else {
    const tail = /^(.+?)\s*[([]?\s*(?:x|×)\s*(\d+)\s*[)\]]?$/i.exec(t)
    if (tail) {
      qty = Number(tail[2])
      t = tail[1]!
    }
  }
  return { qty: Math.max(1, Math.round(qty)), name: t.trim() }
}

/** A value for one material tier: "Rare 2", "Very rare +5". */
export interface TierValue {
  tier: string
  value: number
  /** Written with a sign: added to the DC instead of replacing it. */
  mod: boolean
}

function tierList(text: string): TierValue[] {
  const out: TierValue[] = []
  for (const part of text.split(/\s*[,;\n]\s*/)) {
    const m = /^(.+?)\s*[:=]?\s*([+-]?)\s*(\d+(?:\.\d+)?)\s*(?:blocks?)?$/i.exec(part.trim())
    if (!m || /^\d/.test(m[1]!.trim())) continue
    out.push({ tier: m[1]!.trim(), value: Number(m[3]) * (m[2] === '-' ? -1 : 1), mod: !!m[2] })
  }
  return out
}

/** A recipe's DC field: "15" (the DC), "+2" (added to the material tier's DC), or per tier ("Rare +2, Very rare +5"). */
export interface DcSpec {
  base: number | null
  mod: number
  byTier: TierValue[]
}

export function parseDc(text: string): DcSpec {
  const t = String(text ?? '').trim().replace(/^dc\s*/i, '')
  if (!t) return { base: null, mod: 0, byTier: [] }
  const single = /^([+-]?)\s*(\d+)$/.exec(t)
  if (single) return single[1] ? { base: null, mod: Number(single[2]) * (single[1] === '-' ? -1 : 1), byTier: [] } : { base: Number(single[2]), mod: 0, byTier: [] }
  return { base: null, mod: 0, byTier: tierList(t) }
}

/** A recipe's work: blocks ("6", "12–18"), time ("3 hours", "2 work days") or blocks per tier ("Common 1, Rare 2"). */
export interface BlocksSpec {
  min: number
  max: number
  /** Blocks per material tier: used as they are, without the tier multiplier. */
  byTier: TierValue[]
}

export function parseBlocks(text: string, rules: Pick<CraftingParams, 'blockMinutes' | 'workDayHours'>): BlocksSpec {
  const t = String(text ?? '').trim().toLowerCase()
  const asBlocks = (n: number, unit: string | undefined): number => {
    const u = (unit ?? '').trim()
    if (/^(?:h|hrs?|hours?)$/.test(u)) return Math.ceil((n * 60) / rules.blockMinutes)
    if (/^(?:m|mins?|minutes?)$/.test(u)) return Math.ceil(n / rules.blockMinutes)
    if (/^(?:(?:work\s*)?days?|workdays?)$/.test(u)) return Math.ceil((n * rules.workDayHours * 60) / rules.blockMinutes)
    return Math.round(n)
  }
  const range = new RegExp(`^(\\d+(?:\\.\\d+)?)(?:(?:${DASH.source})(\\d+(?:\\.\\d+)?))?\\s*([a-z ]*?)\\s*$`).exec(t)
  if (range) {
    const a = asBlocks(Number(range[1]), range[3])
    const b = range[2] ? asBlocks(Number(range[2]), range[3]) : a
    return { min: Math.max(0, Math.min(a, b)), max: Math.max(0, Math.max(a, b)), byTier: [] }
  }
  const byTier = tierList(t.replace(/\b(?:blocks?)\b/g, '')).map((v) => ({ ...v, value: Math.max(0, Math.round(v.value)), mod: false }))
  return { min: byTier[0]?.value ?? 1, max: byTier[0]?.value ?? 1, byTier }
}

/* -------------------------------- recipes --------------------------------- */

export interface Recipe {
  /** The recipe page, null for a project typed in by hand. */
  pageId: string | null
  name: string
  profession: string
  complexity: string
  dc: DcSpec
  blocks: BlocksSpec
  materials: MaterialNeed[]
  result: { qty: number; name: string }
  /** Items the recipe covers ("Longsword, Scimitar"): one is picked as the result. */
  makes: string[]
  /** A material tier fixed by the recipe. */
  tier: string
  /** Minimum profession rank (null = any). */
  rank: number | null
}

export function recipeFromPage(page: Pick<WikiPageRecord, 'id' | 'title' | 'data'>, rules: CraftingParams): Recipe {
  const f = page.data.fields ?? {}
  const get = (k: string) => (f[k] ?? '').trim()
  const result = get('result') ? parseQtyName(get('result')) : { qty: 1, name: '' }
  const rank = /^\d+$/.test(get('rank')) ? Number(get('rank')) : (/(\d+)/.exec(get('rank'))?.[1] ?? null)
  return {
    pageId: page.id,
    name: page.title,
    profession: get('profession'),
    complexity: get('complexity'),
    dc: parseDc(get('dc')),
    blocks: get('blocks') ? parseBlocks(get('blocks'), rules) : { min: 1, max: 1, byTier: [] },
    materials: parseMaterials(get('materials')),
    result: { qty: result.qty, name: result.name },
    makes: get('makes')
      .split(/\s*[,;\n]\s*/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 60),
    tier: get('tier'),
    rank: rank === null ? null : Number(rank)
  }
}

const key = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ')

/** The gathering tier a recipe or project names (by id or name). */
export function findTier(gathering: GatheringParams | null, text: string | null | undefined): ResourceTier | null {
  if (!gathering || !text) return null
  const k = key(text)
  return gathering.tiers.find((t) => key(t.id) === k) ?? gathering.tiers.find((t) => key(t.name) === k) ?? null
}

export function findComplexity(rules: CraftingParams, text: string | null | undefined): ComplexityLevel | null {
  if (!text) return null
  const k = key(text)
  return rules.complexity.find((c) => key(c.id) === k) ?? rules.complexity.find((c) => key(c.name) === k) ?? null
}

function tierValue(list: readonly TierValue[], tier: ResourceTier | null, tierText: string | null): TierValue | null {
  if (!list.length) return null
  const names = [tier?.id, tier?.name, tierText].filter((x): x is string => !!x).map(key)
  return list.find((v) => names.includes(key(v.tier))) ?? null
}

export interface CraftChoice {
  /** The material tier id or name used (the recipe's own, else the crafter's pick). */
  tier: string | null
  /** A complexity id or name (default: the recipe's). */
  complexity?: string | null
  /** Picked within a range of blocks. */
  blocks?: number | null
  extraDc?: number
  extraBlocks?: number
}

/** The crafting check's DC with its parts. A fixed DC on the recipe is the whole DC; a modifier adds to the base. */
export function craftDc(recipe: Recipe, rules: CraftingParams, gathering: GatheringParams | null, choice: CraftChoice): { dc: number; parts: DcPart[] } {
  const tierText = recipe.tier || choice.tier
  const tier = findTier(gathering, tierText)
  const parts: DcPart[] = []
  const perTier = tierValue(recipe.dc.byTier, tier, tierText)
  const fixed = perTier && !perTier.mod ? perTier.value : recipe.dc.base
  if (fixed !== null) parts.push({ label: 'Recipe DC', value: fixed })
  else {
    if (rules.dcFrom === 'tier' && tier) parts.push({ label: tier.name, value: tier.dc })
    else parts.push({ label: 'Base DC', value: rules.baseDc })
    const level = findComplexity(rules, choice.complexity ?? recipe.complexity)
    if (level && level.dc) parts.push({ label: level.name, value: level.dc })
    const mod = (perTier?.mod ? perTier.value : 0) + recipe.dc.mod
    if (mod) parts.push({ label: 'Recipe', value: mod })
  }
  if (choice.extraDc) parts.push({ label: 'This project', value: choice.extraDc })
  return { dc: Math.max(0, parts.reduce((s, p) => s + p.value, 0)), parts }
}

export interface CraftBlocks {
  blocks: number
  /** Before the tier multiplier. */
  base: number
  multiplier: number
  minutes: number
}

/** Work blocks: the recipe's (per tier as written, else × the tier multiplier), plus any extra. */
export function craftBlocks(recipe: Recipe, rules: CraftingParams, gathering: GatheringParams | null, choice: CraftChoice): CraftBlocks {
  const tierText = recipe.tier || choice.tier
  const tier = findTier(gathering, tierText)
  const perTier = tierValue(recipe.blocks.byTier, tier, tierText)
  let base: number
  let multiplier = 1
  let blocks: number
  if (perTier) {
    base = blocks = perTier.value
  } else {
    const pick = choice.blocks ?? recipe.blocks.min
    base = Math.min(recipe.blocks.max, Math.max(recipe.blocks.min, Math.round(pick)))
    const tierId = tier?.id ?? (tierText ? key(tierText) : '')
    multiplier = rules.tierBlocks.find((t) => key(t.tier) === tierId || (tier && key(t.tier) === key(tier.name)))?.multiplier ?? 1
    const raw = base * multiplier
    blocks = rules.roundUp ? Math.ceil(raw - 1e-9) : Math.round(raw)
  }
  blocks = Math.max(1, blocks + Math.round(choice.extraBlocks ?? 0))
  return { blocks, base, multiplier, minutes: blocks * rules.blockMinutes }
}

/* -------------------------------- materials ------------------------------- */

function singular(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.length > 4 && /(?:ches|shes|sses|xes)$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map(singular)

/** How well a loot name fits a material name: 3 same, 2 one ends with the other, 1 contains it, 0 no. */
export function materialScore(material: string, lootName: string): number {
  const a = words(material)
  const b = words(lootName)
  if (!a.length || !b.length) return 0
  const as = a.join(' ')
  const bs = b.join(' ')
  if (as === bs) return 3
  const ends = (long: string[], short: string[]) => long.length > short.length && long.slice(-short.length).join(' ') === short.join(' ')
  if (ends(a, b) || ends(b, a)) return 2
  if (` ${bs} `.includes(` ${as} `) || ` ${as} `.includes(` ${bs} `)) return 1
  return 0
}

export interface MaterialMatch {
  need: MaterialNeed
  /** Loot rows that fit, best first. */
  candidates: LootItemRecord[]
  /** The row picked (null = not taken from loot). */
  lootId: string | null
  qty: number
}

/** Finds each material in the party's loot: best name fit, then the crafter's own, then the stash, then enough of it. */
export function matchMaterials(needs: readonly MaterialNeed[], loot: readonly LootItemRecord[], crafterId: string | null): MaterialMatch[] {
  const used = new Set<string>()
  return needs.map((need) => {
    const scored = loot
      .map((l) => ({ l, s: Math.max(0, ...need.names.map((n) => materialScore(n, l.name))) }))
      .filter((x) => x.s > 0 && x.l.qty > 0)
      .sort(
        (x, y) =>
          y.s - x.s ||
          Number(y.l.ownerId === crafterId) - Number(x.l.ownerId === crafterId) ||
          Number(y.l.ownerId === null) - Number(x.l.ownerId === null) ||
          Number(y.l.qty >= need.qty) - Number(x.l.qty >= need.qty) ||
          y.l.qty - x.l.qty
      )
    const candidates = scored.map((x) => x.l)
    const pick = candidates.find((l) => !used.has(l.id)) ?? null
    if (pick) used.add(pick.id)
    return { need, candidates, lootId: pick?.id ?? null, qty: need.qty }
  })
}

/** Materials short of what the project takes: the row has fewer than asked for, or there is none. */
export function materialShortfalls(matches: readonly { lootId: string | null; qty: number; need: MaterialNeed }[], loot: readonly LootItemRecord[]): string[] {
  const byId = new Map(loot.map((l) => [l.id, l]))
  const taken = new Map<string, number>()
  const out: string[] = []
  for (const m of matches) {
    if (m.qty <= 0) continue
    if (!m.lootId) {
      out.push(`${m.qty} ${m.need.names[0]} (not in loot)`)
      continue
    }
    const row = byId.get(m.lootId)
    const sum = (taken.get(m.lootId) ?? 0) + m.qty
    taken.set(m.lootId, sum)
    if (!row || row.qty < sum) out.push(`${m.need.names[0]}: ${row?.qty ?? 0} of ${sum}`)
  }
  return out
}

/* ---------------------------------- check --------------------------------- */

/** The crafting check under the rule's criticals. */
export function craftCheck(rules: CraftingParams, input: { d20: D20; bonus: number; dc: number; rerolled?: boolean; parts?: DcPart[] }): CraftCheck {
  const nat = input.d20.kept
  const nat1 = nat === 1
  const nat20 = nat === 20
  const total = nat + input.bonus
  const c = rules.crits
  const success = nat20 && c.nat20Succeeds ? true : nat1 && c.nat1Fails ? false : total >= input.dc
  return {
    rolls: input.d20.rolls,
    kept: nat,
    mode: input.d20.mode,
    bonus: input.bonus,
    dc: input.dc,
    total,
    success,
    nat1,
    nat20,
    halved: nat20 && c.nat20Halves,
    ruined: nat1 && !success && c.nat1Ruins,
    canReroll: nat1 && !success && !input.rerolled && !!c.reroll && input.dc <= c.reroll.maxDc,
    rerolled: !!input.rerolled
  }
}

/** Work blocks after the check: a natural 20 that halves the time (rounded up). */
export function blocksAfterCheck(blocks: number, check: CraftCheck | null): number {
  return check?.halved ? Math.max(1, Math.ceil(blocks / 2)) : blocks
}

/** Extra blocks a re-roll of a natural 1 costs. */
export function rerollBlocks(rules: CraftingParams): number {
  const r = rules.crits.reroll
  return r && r.minutes > 0 ? Math.ceil(r.minutes / rules.blockMinutes) : 0
}

/** Profession XP for a finished project: per block of work, plus the success bonus. */
export function craftXp(rules: CraftingParams, blocks: number, success: boolean): number {
  return Math.round((rules.xpPerBlock * blocks + (success ? rules.successXp : 0)) * 100) / 100
}

/** What a failed project gives back: `failReturnPct` % of each material (rounded down), nothing when ruined. */
export function failureReturns(rules: CraftingParams, taken: readonly Pick<CraftMaterial, 'qty'>[], ruined: boolean): number[] {
  return taken.map((m) => (ruined ? 0 : Math.floor((m.qty * rules.failReturnPct) / 100 + 1e-9)))
}

/* --------------------------------- salvage -------------------------------- */

/** A whole percent within the salvage range. */
export function rollSalvagePct(range: readonly [number, number], rng: Rng = Math.random): number {
  const [a, b] = range
  return a + Math.floor(rng() * (b - a + 1))
}

/** Materials back from taking an item apart: each of the recipe's materials × the share kept, rounded down. */
export function salvageReturn(needs: readonly MaterialNeed[], pct: number, items = 1): { name: string; qty: number }[] {
  return needs.map((n) => ({ name: n.names[0] ?? n.text, qty: Math.floor((n.qty * items * pct) / 100 + 1e-9) })).filter((m) => m.qty > 0)
}

/** Time blocks to finish the remaining work with a crew (each worker does one block per block of time). */
export function timeBlocksLeft(total: number, done: number, crew: number): number {
  return Math.max(0, Math.ceil((total - done) / Math.max(1, crew)))
}

/** "2 h 20 min", "40 min", "3 days 2 h". */
export function durationText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  const r = m % 60
  return [d && `${d} day${d === 1 ? '' : 's'}`, h && `${h} h`, (r || (!d && !h)) && `${r} min`].filter(Boolean).join(' ')
}
