/**
 * Offline reading of crafting content in documents: recipe tables and labelled recipe sections become
 * recipe pages, and the tables and sentences of profession, gathering and crafting rules (mastery ranks,
 * gear, study sources, resource tiers, paces, complexity, work by tier, work blocks, salvage, criticals)
 * become the settings of the `professions`, `gathering` and `crafting` house rules. Used by the rules
 * recognizer (`rulesImport`), the document analyzer and notes import. Pure (no DOM).
 */
import type { BundleWikiPage, DocBlock } from '@shared/importBundle'
import {
  slugId,
  type ComplexityLevel,
  type CraftingParams,
  type GatheringParams,
  type GearTier,
  type MasteryRank,
  type PaceSearches,
  type ProfessionDef,
  type ProfessionsParams,
  type ResourceTier,
  type StudySource,
  type TierBlocks
} from '@shared/professions'

/* --------------------------------- cells ---------------------------------- */

const SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const clean = (s: string) =>
  s
    .replace(/\*\*|__|`/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()

/** The cells of a `a | b | c` row (markdown pipes at the ends allowed), or [] for a line that isn't one. */
export function rowCells(line: string): string[] {
  if (!line.includes('|') || SEPARATOR.test(line)) return []
  const cells = line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(clean)
  return cells.filter((c) => c !== '').length >= 2 ? cells : []
}

const EMPTY = /^(?:[-–—]+|n\/?a|none|no|—)$/i
const has = (s: string | undefined) => !!s && !EMPTY.test(s.trim())
const number = (s: string | undefined): number | null => {
  const m = /[-−+]?\s*\d[\d,]*(?:\.\d+)?/.exec(s ?? '')
  if (!m) return null
  const n = Number(m[0].replace(/[\s,]/g, '').replace('−', '-'))
  return Number.isFinite(n) ? n : null
}
const col = (header: string[], re: RegExp, skip: number[] = []) => header.findIndex((h, i) => !skip.includes(i) && re.test(h))
const cellOf = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '')

/** A row with fewer cells than the header lost its leading (merged) cells: fill them from the row above. */
function align(header: string[], rows: string[][]): string[][] {
  let prev: string[] = []
  return rows.map((r) => {
    const row = r.length < header.length ? [...prev.slice(0, header.length - r.length), ...r] : r.slice(0, header.length)
    prev = row
    return row
  })
}

/* --------------------------------- recipes -------------------------------- */

const R_NAME = /^(?:items?|recipes?|names?|products?|goods?|crafted items?|finished goods?|creations?|refined(?: materials?)?|outputs?|results?)$/i
const R_NAME_LOOSE = /\b(item|recipe|name|product|refined)\b/i
const R_CATEGORY = /\b(categor(?:y|ies)|type|kind|class)\b/i
const R_MATERIALS = /\b(materials?|ingredients?|components?|inputs?|reagents?|requires?|requirements?|raw|sources?)\b/i
const R_RESULT = /\b(results?|yields?|outputs?|produces|quantity|qty)\b/i
const R_BLOCKS = /\b(blocks?|time|work|duration|hours?|minutes?|days?)\b/i
const R_DC = /\bdc\b|difficulty class|\bcheck\b/i
const R_COMPLEXITY = /\bcomplexity\b|^difficulty$/i
const R_PROFESSION = /\b(professions?|trades?|crafts?|disciplines?|skills?)\b/i
const R_TIER = /\b(tiers?|grades?|qualit(?:y|ies))\b/i
const R_RANK = /\b(ranks?|mastery|min(?:imum)? level|level required)\b/i
const R_MAKES = /\b(examples?|covers|includes|e\.g\.?)\b/i

interface RecipeColumns {
  name: number
  category: number
  materials: number
  result: number
  blocks: number
  dc: number
  complexity: number
  profession: number
  tier: number
  rank: number
  makes: number
}

/** The columns of a recipe table (a name and materials, and its work, DC, complexity, profession or result), or null. */
export function recipeColumns(header: string[]): RecipeColumns | null {
  const materials = col(header, R_MATERIALS)
  if (materials < 0) return null
  let name = col(header, R_NAME, [materials])
  if (name < 0) name = col(header, R_NAME_LOOSE, [materials])
  const category = col(header, R_CATEGORY, [materials, name])
  const result = col(header, R_RESULT, [materials, name, category])
  const dc = col(header, R_DC, [materials, name, category, result])
  const complexity = col(header, R_COMPLEXITY, [materials, name, category, result, dc])
  const profession = col(header, R_PROFESSION, [materials, name, category, result, dc, complexity])
  const tier = col(header, R_TIER, [materials, name, category, result, dc, complexity, profession])
  const rank = col(header, R_RANK, [materials, name, category, result, dc, complexity, profession, tier])
  const blocks = col(header, R_BLOCKS, [materials, name, category, result, dc, complexity, profession, tier, rank])
  const makes = col(header, R_MAKES, [materials, name, category, result, dc, complexity, profession, tier, rank, blocks])
  if (name < 0 && category < 0 && result < 0) return null
  if ([blocks, dc, complexity, profession, result].every((i) => i < 0)) return null
  return { name, category, materials, result, blocks, dc, complexity, profession, tier, rank, makes }
}

/** "Smithing Recipes" → Smithing: the profession a table of recipes sits under. */
export function professionOfHeading(heading: string): string {
  const m = /^(.+?)\s+(?:recipes?|schematics?|formulas?|formulae|patterns?|blueprints?|plans?)\s*:?$/i.exec(clean(heading).replace(/^\d+(?:\.\d+)*[.)]?\s+/, ''))
  return m && m[1]!.split(/\s+/).length <= 3 ? m[1]!.trim() : ''
}

/** Recipe pages from the rows of a recipe table. */
export function recipesFromTable(header: string[], rows: string[][], ctx: { profession?: string } = {}): BundleWikiPage[] {
  const c = recipeColumns(header)
  if (!c) return []
  const head = (i: number) => (i >= 0 ? (header[i] ?? '') : '')
  const out: BundleWikiPage[] = []
  for (const row of align(header, rows)) {
    const cell = (i: number) => cellOf(row, i)
    const resultCell = cell(c.result)
    const title = cell(c.name) || cell(c.category) || resultCell.replace(/^\d+\s*[x×]?\s*/i, '')
    if (!title || EMPTY.test(title)) continue
    const fields: Record<string, string> = {}
    const put = (key: string, v: string) => {
      if (has(v)) fields[key] = v
    }
    put('profession', cell(c.profession) || ctx.profession || '')
    put('materials', cell(c.materials))
    // "DC modifier" columns hold a modifier: a bare number gets its sign.
    let dc = cell(c.dc)
    if (/\b(mod|modifier|bonus|adj(?:ustment)?)\b|\+/i.test(head(c.dc)) && /^\d+$/.test(dc)) dc = `+${dc}`
    put('dc', dc)
    let blocks = cell(c.blocks)
    const unit = /\b(hours?|minutes?|days?)\b/i.exec(head(c.blocks))?.[1]
    if (unit && /^\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?$/.test(blocks)) blocks = `${blocks} ${/^d/i.test(unit) ? 'work days' : unit.toLowerCase()}`
    put('blocks', blocks)
    put('complexity', cell(c.complexity))
    put('tier', cell(c.tier))
    put('rank', cell(c.rank))
    put('makes', cell(c.makes))
    if (has(resultCell) && resultCell !== title) put('result', resultCell)
    out.push({ title: title.slice(0, 200), type: 'recipe', parent: null, fields, tags: has(cell(c.category)) && cell(c.category) !== title ? [cell(c.category)] : [], content: '', inventory: [] })
  }
  return out
}

/** "Label: value" with a separator (so prose such as "Blocks of stone…" is not a label). */
const labelled = (label: string) => new RegExp(`^\\**(?:${label})\\**\\s*(?::|\\||—|–)\\s*\\**\\s*(.+?)\\s*\\|?\\s*$`, 'i')

const RECIPE_LABELS: [string, RegExp][] = [
  ['materials', labelled('(?:required )?materials?|ingredients?|components?|inputs?|reagents?|requires')],
  ['result', labelled('results?|yields?|outputs?|produces|creates')],
  ['makes', labelled('makes|examples?|covers')],
  ['blocks', labelled('(?:work )?blocks?|crafting time|work time|time(?: to (?:craft|make))?|work')],
  ['dc', labelled('(?:crafting |check )?dc|difficulty class')],
  ['profession', labelled('professions?|trade|craft(?:ing profession)?|discipline')],
  ['complexity', labelled('complexity|difficulty')],
  ['tier', labelled('(?:material )?tier|grade')],
  ['rank', labelled('(?:min(?:imum)? |required )?rank|mastery')]
]

/** A recipe written as labelled lines (Materials, and its work, DC, profession, complexity or result), or null. */
export function recognizeRecipe(lines: string[]): { fields: Record<string, string>; used: number[]; reason: string } | null {
  const fields: Record<string, string> = {}
  const used: number[] = []
  lines.slice(0, 14).forEach((line, i) => {
    const text = line.replace(/^\s*[-*•]\s+/, '').trim()
    for (const [key, re] of RECIPE_LABELS) {
      const m = re.exec(text)
      if (!m) continue
      // "Makes: 2 ingots" is the result; "Makes: longsword, dagger" the items it covers.
      const k = key === 'makes' && /^\d/.test(m[1]!) ? 'result' : key
      if (fields[k]) continue
      fields[k] = m[1]!.trim()
      used.push(i)
      return
    }
  })
  if (!fields.materials) return null
  const work = ['blocks', 'dc', 'profession', 'complexity', 'result'].filter((k) => fields[k])
  if (!work.length) return null
  return { fields, used, reason: `materials and ${work.length === 1 ? 'a' : work.length} ${work.length === 1 ? `${work[0]} line` : 'recipe lines'}` }
}

/**
 * Recipe tables (and, with `sections`, sections written as labelled recipes) taken out of the blocks:
 * the recipes, and the blocks without them. A table's rows may be one block each or lines of one block.
 */
export function splitRecipes(blocks: DocBlock[], opts: { sections?: boolean } = {}): { recipes: BundleWikiPage[]; rest: DocBlock[] } {
  const recipes: BundleWikiPage[] = []
  const rest: DocBlock[] = []
  let heading = ''
  // A lead-in right before a table ("Smithing recipes:") names its profession like a heading.
  let lead = ''
  let table: { header: string[]; rows: string[][] } | null = null
  let held: DocBlock[] = []
  const flush = () => {
    if (table && table.rows.length && recipeColumns(table.header))
      recipes.push(...recipesFromTable(table.header, table.rows, { profession: professionOfHeading(lead) || professionOfHeading(heading) }))
    else rest.push(...held)
    table = null
    held = []
  }
  for (const b of blocks) {
    if (b.level > 0) {
      flush()
      heading = b.text
      lead = ''
      rest.push(b)
      continue
    }
    const lines = b.text.split('\n').filter((l) => l.trim())
    const cells = lines.map(rowCells)
    if (lines.length && cells.every((c, i) => c.length || SEPARATOR.test(lines[i]!))) {
      for (const c of cells) {
        if (!c.length) continue
        if (!table) table = { header: c, rows: [] }
        else table.rows.push(c)
      }
      held.push(b)
      continue
    }
    flush()
    rest.push(b)
    lead = /:\s*$/.test(b.text) && b.text.length <= 80 ? b.text : ''
  }
  flush()
  if (!opts.sections) return { recipes, rest }

  // Sections written as recipes: a heading and labelled lines down to the next heading of its level or higher.
  const out: DocBlock[] = []
  for (let i = 0; i < rest.length; i++) {
    const b = rest[i]!
    if (b.level === 0) {
      out.push(b)
      continue
    }
    let end = i + 1
    while (end < rest.length && (rest[end]!.level === 0 || rest[end]!.level > b.level)) end++
    const body = rest.slice(i + 1, end)
    const lines = body.flatMap((x) => (x.level > 0 ? [] : x.text.split('\n'))).map((l) => l.trim()).filter(Boolean)
    const hit = body.every((x) => x.level === 0) ? recognizeRecipe(lines) : null
    if (!hit) {
      out.push(b)
      continue
    }
    const usedLines = new Set(hit.used)
    const content = lines.filter((_, k) => !usedLines.has(k)).join('\n\n')
    recipes.push({ title: clean(b.text).replace(/^\d+(?:\.\d+)*[.)]?\s+/, '').slice(0, 200), type: 'recipe', parent: null, fields: hit.fields, tags: [], content, inventory: [] })
    i = end - 1
  }
  return { recipes, rest: out }
}

/* --------------------------- rules from tables ---------------------------- */

export type ProfessionRuleKind = 'professions' | 'gathering' | 'crafting'
type ParamsOf = { professions: ProfessionsParams; gathering: GatheringParams; crafting: CraftingParams }

/** A change to one of the three rules' settings, read from a table or a sentence. */
export type ProfessionPatch = { [K in ProfessionRuleKind]: { kind: K; what: string; apply(p: ParamsOf[K]): void } }[ProfessionRuleKind]

const patch = <K extends ProfessionRuleKind>(kind: K, what: string, apply: (p: ParamsOf[K]) => void) => ({ kind, what, apply }) as ProfessionPatch

const GATHERING_WORDS = /\b(herb\w*|mining|miner|forag\w*|hunt\w*|fish\w*|skinn\w*|logg\w*|lumber\w*|harvest\w*|gather\w*|trapp\w*|scaveng\w*|prospect\w*|quarry\w*|collect\w*)\b/i
const professionKind = (name: string, kindCell = ''): ProfessionDef['kind'] =>
  /\bcraft/i.test(kindCell) ? 'crafting' : /\b(gather|harvest|collect)/i.test(kindCell) || GATHERING_WORDS.test(name) ? 'gathering' : 'crafting'

/** A rank cell: a number, or the title of a rank from `ranks`. */
function rankIndex(cell: string, ranks: { title: string }[]): number | null {
  const n = number(cell)
  if (n !== null && /^\D{0,12}\d+\D{0,4}$/.test(cell.trim())) return Math.max(0, Math.round(n))
  const k = cell.trim().toLowerCase()
  const i = ranks.findIndex((r) => r.title.toLowerCase() === k)
  return i >= 0 ? i : null
}

/**
 * The settings a table gives the profession, gathering or crafting rules (several for a tier table with a work
 * multiplier), or [] for any other table. `ranks` are the mastery ranks read so far, to name a gear tier's or
 * study source's rank by title.
 */
export function professionTablePatches(header: string[], rawRows: string[][], ctx: { heading?: string; ranks?: { title: string }[] } = {}): ProfessionPatch[] {
  if (recipeColumns(header)) return []
  const rows = align(header, rawRows).filter((r) => r.some(has))
  if (!rows.length) return []
  const h = header.join(' | ')
  const where = `${ctx.heading ?? ''} ${h}`
  // Only tables about professions, gathering or crafting (a "Level | XP" table elsewhere is the levelling rule's).
  if (!PROFESSION_CONTEXT.test(where) && !/\b(resources?|search dc|per unit|complexity|pace)\b/i.test(h)) return []
  const dcCol = col(header, /\bdc\b|difficulty class/i)
  const xpCol = col(header, /\bxp\b|experience/i)
  const out: ProfessionPatch[] = []

  // Complexity levels: "Complexity | DC modifier".
  const cx = col(header, /\bcomplexity\b|^difficulty$/i)
  if (cx >= 0) {
    const mod = col(header, /\bdc\b|modifier|\bmod\b|bonus|adj/i, [cx])
    if (mod >= 0) {
      const list: ComplexityLevel[] = []
      for (const r of rows) {
        const name = cellOf(r, cx)
        const dc = number(cellOf(r, mod))
        if (name && dc !== null) list.push({ id: slugId(name, list.map((x) => x.id)), name, dc })
      }
      if (list.length) out.push(patch('crafting', `${list.length} complexity levels`, (p) => void (p.complexity = list)))
    }
    return out
  }

  // Search rolls per day by travel pace.
  const pace = col(header, /\bpace\b/i)
  if (pace >= 0) {
    const rolls = col(header, /\b(search\w*|rolls?|checks?|attempts?)\b/i, [pace])
    if (rolls >= 0) {
      const list: PaceSearches[] = rows.flatMap((r) => (cellOf(r, pace) && number(cellOf(r, rolls)) !== null ? [{ pace: cellOf(r, pace), rolls: Math.max(0, Math.round(number(cellOf(r, rolls))!)) }] : []))
      if (list.length) out.push(patch('gathering', `searches at ${list.length} paces`, (p) => void (p.pace = list)))
    }
    return out
  }

  // Resource tiers: "Tier | Search DC | Points per unit | Minutes per unit | XP | Work ×".
  const tierCol = col(header, /\b(tiers?|rarit(?:y|ies)|grades?|qualit(?:y|ies)|resources?)\b/i)
  const multCol = col(header, /multiplier|[×x]\s*blocks|blocks\s*[×x]|\bwork\b|time ?[×x]/i, [tierCol])
  if (tierCol >= 0 && dcCol >= 0 && dcCol !== tierCol) {
    const points = col(header, /\bpoints?\b|per unit|\bppu\b/i, [tierCol, dcCol])
    const minutes = col(header, /\b(minutes?|mins?|time|hours?)\b/i, [tierCol, dcCol, points, multCol])
    const xp = col(header, /\bxp\b|experience/i, [tierCol, dcCol, points, minutes, multCol])
    const hours = minutes >= 0 && /\bhours?\b/i.test(header[minutes] ?? '')
    const tiers: ResourceTier[] = []
    const blocks: TierBlocks[] = []
    for (const r of rows) {
      const name = cellOf(r, tierCol)
      const dc = number(cellOf(r, dcCol))
      if (!name || dc === null) continue
      const id = slugId(name, tiers.map((t) => t.id))
      const min = number(cellOf(r, minutes))
      tiers.push({
        id,
        name,
        dc,
        pointsPerUnit: number(cellOf(r, points)) ?? 4 + tiers.length,
        minutesPerUnit: min === null ? 10 : Math.round(hours ? min * 60 : min),
        xpPerUnit: number(cellOf(r, xp)) ?? 1
      })
      const mult = number(cellOf(r, multCol))
      if (multCol >= 0 && mult !== null && mult > 0) blocks.push({ tier: id, multiplier: mult })
    }
    if (!tiers.length) return out
    out.push(
      patch('gathering', `${tiers.length} resource tiers`, (p) => {
        p.tiers = tiers
        if (points >= 0) p.yield = 'points'
      })
    )
    if (blocks.length) out.push(patch('crafting', `work × for ${blocks.length} tiers`, (p) => void (p.tierBlocks = blocks)))
    return out
  }
  // Work by material tier without a DC: "Tier | Blocks ×".
  if (tierCol >= 0 && multCol >= 0) {
    const blocks: TierBlocks[] = rows.flatMap((r) => {
      const name = cellOf(r, tierCol)
      const mult = number(cellOf(r, multCol))
      return name && mult !== null && mult > 0 ? [{ tier: slugId(name), multiplier: mult }] : []
    })
    if (blocks.length) out.push(patch('crafting', `work × for ${blocks.length} tiers`, (p) => void (p.tierBlocks = blocks)))
    return out
  }

  // Gear: "Tools | Bonus | Minimum rank".
  const gearCol = col(header, /\b(tools?|gear|kits?|equipment|implements?|instruments?)\b/i)
  const bonusCol = col(header, /\b(bonus|modifier|mod)\b|^\+/i, [gearCol])
  if (gearCol >= 0 && bonusCol >= 0) {
    const rankCol = col(header, /\b(ranks?|mastery|requires?|minimum)\b/i, [gearCol, bonusCol])
    const gear: GearTier[] = []
    for (const r of rows) {
      const name = cellOf(r, gearCol)
      const bonus = number(cellOf(r, bonusCol))
      if (!name || bonus === null) continue
      gear.push({ id: slugId(name, gear.map((g) => g.id)), name, bonus, minRank: rankIndex(cellOf(r, rankCol), ctx.ranks ?? []) ?? 0 })
    }
    if (gear.length) out.push(patch('professions', `${gear.length} gear tiers`, (p) => void (p.gear = gear)))
    return out
  }

  // Study sources: "Source | XP per session | Up to rank".
  const studyCol = col(header, /\b(study|sources?|books?|tomes?|texts?|manuals?|treatises?|tutors?|courses?|teachers?)\b/i)
  if (studyCol >= 0 && xpCol >= 0 && xpCol !== studyCol && /\b(study|stud(?:y|ies)|learn\w*|book|tome|manual|treatise|tutor|teacher|research)\b/i.test(where)) {
    const capCol = col(header, /\b(cap|max(?:imum)?|up to|until|limit|ranks?)\b/i, [studyCol, xpCol])
    const study: StudySource[] = []
    for (const r of rows) {
      const name = cellOf(r, studyCol)
      const xp = number(cellOf(r, xpCol))
      if (!name || xp === null) continue
      study.push({ id: slugId(name, study.map((s) => s.id)), name, xp, capRank: has(cellOf(r, capCol)) ? rankIndex(cellOf(r, capCol), ctx.ranks ?? []) : null })
    }
    if (study.length) out.push(patch('professions', `${study.length} study sources`, (p) => void (p.study = study)))
    return out
  }

  // Mastery ranks: "Rank | Title | XP | Bonus | Breakthrough".
  const rankCol = col(header, /\b(ranks?|mastery|levels?|stages?)\b/i)
  const titleCol = col(header, /\b(titles?|names?)\b/i, [rankCol])
  if ((rankCol >= 0 || titleCol >= 0) && xpCol >= 0 && dcCol < 0) {
    const bonus = col(header, /\b(bonus|modifier|mod)\b|^\+/i, [rankCol, titleCol, xpCol])
    const gate = col(header, /\b(breakthrough|gate|requires?|requirements?|unlock\w*|milestones?)\b/i, [rankCol, titleCol, xpCol, bonus])
    const incremental = /\b(next|advance|per rank|to reach next)\b/i.test(header[xpCol] ?? '')
    let ranks: MasteryRank[] = []
    for (const r of rows) {
      const title = cellOf(r, titleCol) || (/[a-z]/i.test(cellOf(r, rankCol)) ? cellOf(r, rankCol) : cellOf(r, rankCol) ? `Rank ${cellOf(r, rankCol)}` : '')
      const xp = number(cellOf(r, xpCol))
      if (!title || xp === null) continue
      ranks.push({ title, xp: Math.max(0, xp), bonus: number(cellOf(r, bonus)) ?? ranks.length, gate: gate >= 0 && has(cellOf(r, gate)) && !/^(?:no|false)$/i.test(cellOf(r, gate)) })
    }
    if (!ranks.length) return out
    if (incremental) {
      // "XP to next rank": each rank needs the sum of the steps before it.
      let total = 0
      ranks = ranks.map((r) => {
        const at = total
        total += r.xp
        return { ...r, xp: at }
      })
    } else if (ranks[0]!.xp > 0) ranks.unshift({ title: 'Untrained', xp: 0, bonus: 0, gate: false })
    ranks[0]!.gate = false
    out.push(patch('professions', `${ranks.length} mastery ranks`, (p) => void (p.ranks = ranks)))
    return out
  }

  // The professions: "Profession | Kind" (or a one-column list under a professions heading).
  const profCol = col(header, /\b(professions?|trades?|disciplines?)\b/i)
  if (profCol >= 0) {
    const kindCol = col(header, /\b(type|kind|category|gathering|crafting)\b/i, [profCol])
    const list: ProfessionDef[] = []
    for (const r of rows) {
      const name = cellOf(r, profCol)
      if (!name || list.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue
      list.push({ name, kind: professionKind(name, cellOf(r, kindCol)) })
    }
    if (list.length) out.push(patch('professions', `${list.length} professions`, (p) => void (p.professions = list)))
    return out
  }

  // Salvage: "Item | Share kept" rows for mundane and magic items.
  if (/\b(salvag\w*|dismantl\w*|retain\w*|recover\w*)\b/i.test(where)) {
    const sal = salvageFrom(rows.map((r) => r.join(' ')).join('\n'))
    if (sal) out.push(sal)
  }
  return out
}

/* --------------------------- rules from sentences ------------------------- */

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20, thirty: 30 }
const amount = (s: string | undefined) => (s ? (WORDS[s.toLowerCase()] ?? number(s)) : null)
const NUM = '(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty)'
const FRACTION: Record<string, number> = { half: 50, third: 33, quarter: 25, all: 100, none: 0 }
const minutesOf = (n: number, unit: string) => (/^h/i.test(unit) ? n * 60 : n)

/** The sentence is about professions, gathering or crafting (its heading or its own words). */
export const PROFESSION_CONTEXT = /\b(craft\w*|gather\w*|professions?|salvag\w*|harvest\w*|forag\w*|refin\w*|recipes?|work ?blocks?|smith\w*|alchem\w*|mastery)\b/i

function salvageFrom(text: string): ProfessionPatch | null {
  // Clause by clause: "Mundane items keep 25–50%, magic items 10–25%" or "25–50% for mundane items and 10% for magic ones".
  const clauses = text.replace(/[–—]/g, '-').split(/[;.\n()]|,(?!\s*\d{3}\b)|\band\b|\bwhile\b|\bbut\b/i)
  let mundane: [number, number] | null = null
  let magic: [number, number] | null = null
  let any: [number, number] | null = null
  for (const c of clauses) {
    const m = /(\d{1,3})\s*%?\s*(?:-|to)\s*(\d{1,3})\s*%|(\d{1,3})\s*%/.exec(c)
    if (!m) continue
    const range: [number, number] = m[3] ? [Number(m[3]), Number(m[3])] : [Number(m[1]), Number(m[2])]
    if (/\b(mundane|non-?magic(?:al)?|ordinary|normal)\b/i.test(c)) mundane ??= range
    else if (/\b(magic(?:al)?|enchanted)\b/i.test(c)) magic ??= range
    else any ??= range
  }
  const first = mundane ?? magic ?? any
  if (!first) return null
  const blocks = /(\d+)\s*(?:work )?blocks?/i.exec(text)
  return patch('crafting', 'salvage shares', (p) => {
    p.salvage.mundane = mundane ?? any ?? first
    p.salvage.magic = magic ?? any ?? first
    if (blocks) p.salvage.blocks = Number(blocks[1])
  })
}

/** Settings a sentence about professions, gathering or crafting gives (empty for any other sentence). */
export function professionTextPatches(text: string, context = ''): ProfessionPatch[] {
  const all = text.replace(/[−]/g, '-')
  const t = all.toLowerCase()
  if (!PROFESSION_CONTEXT.test(`${context} ${all}`)) return []
  const out: ProfessionPatch[] = []

  // Work blocks: "A work block is 20 minutes", "work in 20-minute blocks", "a work day is 8 hours".
  const block = new RegExp(`\\b(?:work )?blocks? (?:is|are|lasts?|of|equals?|=|takes?)\\s*(?:one |an? )?${NUM}?\\s*(minutes?|mins?|hours?|hrs?)\\b`, 'i').exec(all) ?? new RegExp(`\\b${NUM}[- ](minutes?|mins?|hours?)\\s+(?:work )?blocks?\\b`, 'i').exec(all)
  if (block) {
    const n = amount(block[1]) ?? 1
    out.push(patch('crafting', 'block length', (p) => void (p.blockMinutes = Math.max(1, Math.round(minutesOf(n, block[2]!))))))
  }
  const day = new RegExp(`\\bwork(?:ing)? days? (?:is|are|lasts?|of|equals?|=|has)\\s*${NUM}\\s*hours?\\b`, 'i').exec(all) ?? new RegExp(`\\b${NUM}[- ]hours? work(?:ing)? days?\\b`, 'i').exec(all)
  if (day) out.push(patch('crafting', 'work day', (p) => void (p.workDayHours = amount(day[1]) ?? p.workDayHours)))

  // Salvage shares.
  if (/\b(salvag\w*|dismantl\w*|taking (?:an item|it|items) apart|break(?:ing)? (?:it|an item|items) down)\b/.test(t) && /\d\s*%|\bpercent\b/.test(t)) {
    const s = salvageFrom(all)
    if (s) out.push(s)
  }
  // A failed check gives back part of the materials.
  if (/\bfail/.test(t) && /\bmaterials?\b/.test(t) && !/\bsalvag/.test(t)) {
    const pct = /(\d{1,3})\s*(?:%|percent)/.exec(t)
    const frac = /\b(half|third|quarter|all|none)\b/.exec(t)
    const back = pct ? Number(pct[1]) : frac ? FRACTION[frac[1]!] : null
    if (back !== null && back !== undefined && /\b(back|return\w*|recover\w*|keep\w*|kept|retain\w*|lost|lose)\b/.test(t)) {
      const kept = /\b(lost|lose|destroyed|wasted)\b/.test(t) && !/\b(back|return\w*|recover\w*|keep\w*|kept|retain\w*)\b/.test(t) ? 100 - back : back
      out.push(patch('crafting', 'materials back on a failure', (p) => void (p.failReturnPct = Math.min(100, Math.max(0, kept)))))
    }
  }

  // Criticals on the crafting check.
  const nat1 = /\b(?:natural|nat\.?)\s*1\b/.test(t)
  const nat20 = /\b(?:natural|nat\.?)\s*20\b/.test(t)
  if (nat1 && /\bre-?roll/.test(t)) {
    const max = /\bdc (\d+) or (?:lower|less|below)\b|\b(?:up to|at most|no higher than) dc (\d+)\b|\bdcs? (?:of )?(\d+) or (?:lower|less)\b/.exec(t)
    const time = /(\d+(?:\.\d+)?)\s*(?:more |extra |additional |further )?(minutes?|mins?|hours?)\b/.exec(t)
    out.push(
      patch('crafting', 're-roll on a natural 1', (p) => {
        p.crits.reroll = {
          maxDc: max ? Number(max[1] ?? max[2] ?? max[3]) : (p.crits.reroll?.maxDc ?? 99),
          minutes: time ? Math.round(minutesOf(Number(time[1]), time[2]!)) : (p.crits.reroll?.minutes ?? p.blockMinutes)
        }
      })
    )
  } else if (nat1 && /\b(ruin\w*|destroy\w*|wasted|lost)\b/.test(t) && /\bmaterials?\b/.test(t)) out.push(patch('crafting', 'a natural 1 ruins the materials', (p) => void ((p.crits.nat1Fails = true), (p.crits.nat1Ruins = true))))
  else if (nat1 && /\b(fails?|failure)\b/.test(t) && /\bcraft/.test(t)) out.push(patch('crafting', 'a natural 1 fails', (p) => void (p.crits.nat1Fails = true)))
  if (nat20 && /\b(halv\w*|half (?:the )?(?:time|blocks?|work))\b/.test(t)) out.push(patch('crafting', 'a natural 20 halves the work', (p) => void (p.crits.nat20Halves = true)))
  else if (nat20 && /\b(succeeds?|success|always)\b/.test(t) && /\bcraft/.test(t)) out.push(patch('crafting', 'a natural 20 succeeds', (p) => void (p.crits.nat20Succeeds = true)))

  // Crafting XP.
  const perBlock = /(\d+(?:\.\d+)?)\s*(?:profession )?xp (?:per|for each|each) (?:work )?block/.exec(t)
  if (perBlock) out.push(patch('crafting', 'XP per block', (p) => void (p.xpPerBlock = Number(perBlock[1]))))
  const finished = /(\d+)\s*(?:profession )?xp (?:for|on|per|when) (?:a |an |each |the )?(?:finished|completed|successful(?:ly)?|success)/.exec(t)
  if (finished) out.push(patch('crafting', 'XP for a finished item', (p) => void (p.successXp = Number(finished[1]))))
  // Complexity levels written in a line: "Simple +0, Standard +2, Complex +5".
  if (/\bcomplexit/.test(`${context} ${t}`.toLowerCase())) {
    const levels = [...all.matchAll(/\b([A-Z][\w'-]*(?: [A-Z][\w'-]*)?)\s*(?:\(|:|=|—|–)?\s*(?:[Dd][Cc]\s*)?([+-]\s*\d+)\)?/g)].map((m) => ({ name: m[1]!.trim(), dc: Number(m[2]!.replace(/\s+/g, '')) })).filter((l) => !/^(?:dc|the|a|an|and|or|complexity|is|of)$/i.test(l.name))
    if (levels.length >= 2) {
      const list: ComplexityLevel[] = []
      for (const l of levels) if (!list.some((x) => x.name.toLowerCase() === l.name.toLowerCase())) list.push({ id: slugId(l.name, list.map((x) => x.id)), name: l.name, dc: l.dc })
      out.push(patch('crafting', `${list.length} complexity levels`, (p) => void (p.complexity = list)))
    }
  }

  // Gathering.
  const search = /\bsearch(?:es|ing)? (?:takes?|lasts?|is|of)\s*(\d+)\s*(minutes?|hours?)\b/.exec(t) ?? /(\d+)\s*(minutes?|hours?) (?:per|for each|for a|to) search/.exec(t)
  if (search) out.push(patch('gathering', 'search time', (p) => void (p.searchMinutes = Math.max(1, Math.round(minutesOf(Number(search[1]), search[2]!))))))
  const respawn = /\b(?:respawn\w*|regrow\w*|replenish\w*|grows? back|return\w*|recover\w*|restock\w*)\b[^.]{0,30}?\b(?:after|in|every|within)\s*(\d+)\s*days?\b/.exec(t)
  if (respawn && /\b(resource|node|find|deposit|patch|area|zone|plant|herb|vein)s?\b/.test(t)) out.push(patch('gathering', 'respawn days', (p) => void (p.respawnDays = Number(respawn[1]))))
  const escalation =
    /\+\s*(\d+)\s*(?:to the )?dc (?:for|per|with) (?:each|every) (?:earlier|previous|prior|past)\b/.exec(t) ??
    /\bdc (?:rises|increases|goes up) by (\d+) (?:for|per|with|after) (?:each|every)\b/.exec(t) ??
    /\b(?:each|every) (?:earlier |previous |prior |past )?(?:find|harvest|gather|search)\w* (?:in (?:the|an|that) (?:same )?(?:area|hex|zone|cell|spot|place) )?(?:raises|increases|adds)\s+(?:the |its )?(?:dc )?(?:by )?(\d+)/.exec(t)
  if (escalation) out.push(patch('gathering', 'DC per earlier find', (p) => void (p.escalation = Number(escalation[1]))))
  // Mentor XP for a partner of a higher-ranked gatherer, else XP per find.
  const mentor = /\b(?:mentor\w*|apprentic\w*|partners?|helpers?)\b[^.]{0,80}?(\d+)\s*xp\b/.exec(t)
  if (mentor && /\b(higher[- ]rank\w*|mentor\w*|master|teach\w*)\b/.test(t)) out.push(patch('professions', 'mentor XP', (p) => void (p.mentorXp = Number(mentor[1]))))
  else {
    const findXp = /(\d+)\s*xp (?:for|per|on) (?:each |a |every )?(?:successful )?(?:search|find)\b/.exec(t)
    if (findXp) out.push(patch('gathering', 'XP per find', (p) => void (p.findXp = Number(findXp[1]))))
  }
  const together = new RegExp(`\\bup to ${NUM} (?:characters|gatherers|people|creatures|party members)\\b[^.]{0,20}\\bgather`, 'i').exec(all)
  if (together) out.push(patch('gathering', 'gatherers at once', (p) => void (p.maxGatherers = amount(together[1]))))

  // Professions.
  const studyHours = /\bstudy(?:ing)? sessions? (?:is|are|lasts?|takes?|of)\s*(\d+(?:\.\d+)?)\s*hours?\b/.exec(t) ?? /(\d+(?:\.\d+)?)[- ]hours? (?:of )?study(?:ing)? sessions?\b/.exec(t)
  if (studyHours) out.push(patch('professions', 'study session', (p) => void (p.studyHours = Number(studyHours[1]))))
  return out
}
