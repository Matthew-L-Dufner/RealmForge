/**
 * "What's in here?": the DM tells the import what a file or folder holds ("all deities", "groups ›
 * religious organizations"), and every entry read from its text takes that kind (and field). Pure.
 *
 * Structured entries keep their kind: stat blocks stay creatures (unless the choice is NPCs or
 * monsters), and maps, tables, characters, encounters, events, handouts, rules, overlays and the
 * calendar can't be switched anyway (`kindOptions`).
 */
import { DEITY_RANKS, FACTION_KINDS, LOCATION_KINDS, LORE_CATEGORIES } from './wiki'
import { kindOptions, type ReviewItem, type ReviewKind } from './importReview'

export interface ContentChoice {
  /** Stable id ("faction:Guild"), the value of the picker's option. */
  id: string
  label: string
  kind: ReviewKind
  /** Page fields every entry gets (a group's kind, a place's kind, a lore category). */
  fields: Record<string, string>
}

export interface ContentChoiceGroup {
  label: string
  choices: ContentChoice[]
}

const one = (kind: ReviewKind, label: string): ContentChoice => ({ id: kind, label, kind, fields: {} })
const sub = (kind: ReviewKind, key: string, plural: string, values: readonly string[]): ContentChoice[] => [
  { id: kind, label: `${plural} (any kind)`, kind, fields: {} },
  ...values.map((v) => ({ id: `${kind}:${v}`, label: `${plural} › ${v}`, kind, fields: { [key]: v } }))
]

export const CONTENT_CHOICE_GROUPS: ContentChoiceGroup[] = [
  { label: 'Places', choices: sub('location', 'kind', 'Places', LOCATION_KINDS) },
  { label: 'Groups', choices: sub('faction', 'kind', 'Groups', FACTION_KINDS) },
  { label: 'Gods', choices: sub('deity', 'rank', 'Deities', DEITY_RANKS) },
  { label: 'Lore', choices: sub('lore', 'category', 'Lore', LORE_CATEGORIES) },
  {
    label: 'People, creatures and things',
    choices: [one('npc', 'NPCs'), one('monster', 'Monsters'), one('item', 'Magic items'), one('shop', 'Shops'), one('quest', 'Quests')]
  },
  { label: 'Homebrew', choices: [one('spell', 'Spells'), one('class', 'Classes'), one('subclass', 'Subclasses'), one('species', 'Species'), one('feat', 'Feats'), one('recipe', 'Recipes')] }
]

const ALL = new Map(CONTENT_CHOICE_GROUPS.flatMap((g) => g.choices.map((c) => [c.id, c] as const)))

export const contentChoice = (id: string): ContentChoice | null => ALL.get(id) ?? null

/** Can this row take the choice? */
export function takesChoice(it: ReviewItem, choice: ContentChoice): boolean {
  const kind = it.autoKind ?? it.kind
  if (!kindOptions(kind, it.source).includes(choice.kind)) return false
  // A stat block stays a creature: an avatar's stats among a pantheon's pages are still stats.
  if (it.source.creature?.stats && choice.kind !== 'npc' && choice.kind !== 'monster') return false
  return true
}

/**
 * Applies a choice (or `null`: "Mixed", back to what the analysis said) to the rows in scope.
 * Rows that can't take it are left as they are.
 */
export function applyContentChoice(items: ReviewItem[], choice: ContentChoice | null, inScope: (it: ReviewItem) => boolean = () => true): ReviewItem[] {
  return items.map((it) => {
    if (!inScope(it)) return it
    if (!choice) {
      if (!it.autoKind && !it.preset) return it
      const { autoKind, preset: _preset, ...rest } = it
      return { ...rest, kind: autoKind ?? it.kind }
    }
    if (!takesChoice(it, choice)) return it
    const { preset: _preset, ...rest } = it
    return {
      ...rest,
      autoKind: it.autoKind ?? it.kind,
      kind: choice.kind,
      ...(Object.keys(choice.fields).length ? { preset: { kind: choice.kind, fields: choice.fields } } : {})
    }
  })
}

/** How many rows in scope would take the choice (for the picker's hint). */
export function choiceReach(items: ReviewItem[], choice: ContentChoice, inScope: (it: ReviewItem) => boolean = () => true): { take: number; keep: number } {
  let take = 0
  let keep = 0
  for (const it of items) if (inScope(it)) takesChoice(it, choice) ? take++ : keep++
  return { take, keep }
}

/* ---------------------------------- scope ---------------------------------- */

/** The review's scope: everything, a folder (`dir:Gods`) or one file. */
export type ReviewScope = 'all' | string

/** Folders the rows' files sit in ("Gods", "Gods/Sea"), each with its row count, for the scope picker. */
export function scopeFolders(files: readonly string[]): string[] {
  const dirs = new Set<string>()
  for (const f of files) {
    const parts = f.split('/').slice(0, -1)
    for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
  }
  return [...dirs].sort((a, b) => a.localeCompare(b))
}

export function inScope(scope: ReviewScope, it: Pick<ReviewItem, 'file'>): boolean {
  if (scope === 'all') return true
  if (scope.startsWith('dir:')) return !!it.file && it.file.startsWith(`${scope.slice(4)}/`)
  return it.file === scope
}

/** How narrow a scope is: everything, then folders by depth, then single files. */
const depth = (scope: ReviewScope) => (scope === 'all' ? 0 : scope.startsWith('dir:') ? 1 + scope.split('/').length : 1000)

/** Is `scope` inside the folder scope `dir` (`dir:Gods` holds `dir:Gods/Sea` and `Gods/Sun.md`)? */
export function scopeWithin(scope: ReviewScope, dir: ReviewScope): boolean {
  if (dir === 'all') return true
  if (!dir.startsWith('dir:') || scope === dir) return false
  const path = scope.startsWith('dir:') ? scope.slice(4) : scope
  return path.startsWith(`${dir.slice(4)}/`)
}

/**
 * The rows with every stored choice applied, broadest first (a folder's choice wins over the
 * whole import's, a file's over its folder's). An empty choice is "Mixed": the analysis decides.
 */
export function withChoices(items: ReviewItem[], choices: Record<ReviewScope, string>): ReviewItem[] {
  let out = applyContentChoice(items, null)
  for (const scope of Object.keys(choices).sort((a, b) => depth(a) - depth(b))) {
    const c = contentChoice(choices[scope] ?? '')
    out = applyContentChoice(out, c, (it) => inScope(scope, it))
  }
  return out
}

/** The stored choices after the DM picks `id` for `scope` (a broader pick replaces the narrower ones inside it). */
export function nextChoices(choices: Record<ReviewScope, string>, scope: ReviewScope, id: string): Record<ReviewScope, string> {
  if (scope === 'all') return id ? { all: id } : {}
  const out: Record<ReviewScope, string> = {}
  for (const [k, v] of Object.entries(choices)) if (!scopeWithin(k, scope)) out[k] = v
  out[scope] = id
  return out
}

/** What the choice tells *Analyze with Claude* (added to the request with the document's text). */
export function claudeHint(choice: ContentChoice): string {
  const as =
    choice.kind === 'npc' || choice.kind === 'monster'
      ? `a creature with kind "${choice.kind}"`
      : choice.kind === 'quest'
        ? 'a quest'
        : `a wiki entry of type "${choice.kind}"`
  const fields = Object.entries(choice.fields)
    .map(([k, v]) => `fields.${k} "${v}"`)
    .join(', ')
  return `The DM says every entry in this text is of one kind: ${choice.label}. Make every entry ${as}${fields ? ` with ${fields}` : ''}, except printed stat blocks, random tables and rules.`
}
