/**
 * "What's in here?" (the import's content picker), the deity page type and the kinds of groups.
 * Synthetic names only (Solmara, Veyrath, the Lantern Choir, the Gutter Knives…).
 */
import { describe, expect, it } from 'vitest'
import { emptyBundle, normalizeBundle, type ImportBundle } from '../src/shared/importBundle'
import { WIKI_TYPES } from '../src/shared/domain'
import { markdownToDocBlocks } from '../src/shared/docText'
import { analyzeDocument } from '../src/renderer/lib/docAnalyzer'
import { notesToBundle } from '../src/renderer/lib/notesImport'
import { fieldsOfWord, kindOfWord } from '../src/renderer/lib/kindWords'
import { fromReview, reviewSummary, rowFields, toReview, type ReviewItem } from '../src/renderer/lib/importReview'
import { WIKI_META, WORLD_WIKI_TYPES, wikiSubtitle } from '../src/renderer/lib/wiki'
import {
  applyContentChoice,
  choiceReach,
  claudeHint,
  CONTENT_CHOICE_GROUPS,
  contentChoice,
  inScope,
  nextChoices,
  scopeFolders,
  scopeWithin,
  withChoices
} from '../src/renderer/lib/contentChoice'

const none = new Set<string>()
const existing = { wiki: none, creature: none, quest: none, table: none, map: none }

const lore = (title: string, content = 'Some text.'): ImportBundle['wiki'][number] => ({ title, type: 'lore', parent: null, fields: {}, tags: [], content, inventory: [] })

/** Rows of a folder import: two lore pages in Gods/, one in Gods/Sea/, a stat block and a table in Bestiary/. */
function rows(): ReviewItem[] {
  const b = emptyBundle('x')
  b.wiki.push(lore('Solmara'), lore('Veyrath'), lore('Ombrel'))
  b.creatures.push(
    { name: 'Dawn Herald', kind: 'monster', roleplay: { personality: '', ideals: '', bonds: '', flaws: '', appearance: '', voice: '', secrets: '', role: '', species: '' } as never, stats: { name: 'Dawn Herald' } as never, notes: '', tags: [] },
    { name: 'Brother Aldo', kind: 'npc', roleplay: { personality: '', ideals: '', bonds: '', flaws: '', appearance: '', voice: '', secrets: '', role: '', species: '' } as never, stats: null, notes: 'A priest.', tags: [] }
  )
  b.tables.push({ name: 'Omens', die: 'd6', description: '', entries: [{ min: 1, max: 6, text: 'A crow.' }] } as never)
  const files: Record<string, string> = {
    Solmara: 'Gods/Solmara.md',
    Veyrath: 'Gods/Veyrath.md',
    Ombrel: 'Gods/Sea/Ombrel.md',
    'Dawn Herald': 'Bestiary/Dawn Herald.md',
    'Brother Aldo': 'Gods/Brother Aldo.md',
    Omens: 'Bestiary/Omens.md'
  }
  return toReview(b, [], existing).map((r) => ({ ...r, file: files[r.name] }))
}

describe('content choices', () => {
  it('lists places, groups, gods, lore, creatures and homebrew with their sub-kinds', () => {
    const labels = CONTENT_CHOICE_GROUPS.map((g) => g.label)
    expect(labels).toEqual(['Places', 'Groups', 'Gods', 'Lore', 'People, creatures and things', 'Homebrew'])
    const rel = contentChoice('faction:Religious organization')!
    expect(rel).toMatchObject({ kind: 'faction', fields: { kind: 'Religious organization' }, label: 'Groups › Religious organization' })
    expect(contentChoice('deity')).toMatchObject({ kind: 'deity', fields: {} })
    expect(contentChoice('deity:Demigod')!.fields).toEqual({ rank: 'Demigod' })
    expect(contentChoice('nope')).toBeNull()
  })

  it('gives every entry the chosen kind, but keeps stat blocks and tables', () => {
    const out = applyContentChoice(rows(), contentChoice('deity'))
    const by = Object.fromEntries(out.map((r) => [r.name, r]))
    expect(by['Solmara']!.kind).toBe('deity')
    expect(by['Solmara']!.autoKind).toBe('lore')
    expect(by['Ombrel']!.kind).toBe('deity')
    // A stat block stays a creature, a table stays a table.
    expect(by['Dawn Herald']!.kind).toBe('monster')
    expect(by['Omens']!.kind).toBe('table')
    // An NPC without stats can become a page.
    expect(by['Brother Aldo']!.kind).toBe('deity')
    expect(choiceReach(rows(), contentChoice('deity')!)).toEqual({ take: 4, keep: 2 })
  })

  it('a stat block can still be switched between NPC and monster', () => {
    const out = applyContentChoice(rows(), contentChoice('npc'))
    expect(out.find((r) => r.name === 'Dawn Herald')!.kind).toBe('npc')
    expect(out.find((r) => r.name === 'Solmara')!.kind).toBe('npc')
  })

  it('sets the sub-kind as a field, and Mixed puts everything back', () => {
    const chosen = applyContentChoice(rows(), contentChoice('faction:Religious organization'))
    const page = chosen.find((r) => r.name === 'Solmara')!
    expect(page.kind).toBe('faction')
    expect(rowFields(page)).toEqual({ kind: 'Religious organization' })
    expect(reviewSummary(page)).toMatch(/Religious organization/)
    const bundle = fromReview(chosen, 'x')
    expect(bundle.wiki.find((w) => w.title === 'Solmara')).toMatchObject({ type: 'faction', fields: { kind: 'Religious organization' } })

    const back = applyContentChoice(chosen, null)
    const again = back.find((r) => r.name === 'Solmara')!
    expect(again.kind).toBe('lore')
    expect(again.autoKind).toBeUndefined()
    expect(again.preset).toBeUndefined()
    expect(back.find((r) => r.name === 'Brother Aldo')!.kind).toBe('npc')
  })

  it("keeps a page's own fields and adds the chosen ones while it has that kind", () => {
    const b = emptyBundle('x')
    b.wiki.push({ ...lore('The Lantern Choir'), type: 'faction', fields: { leader: 'Mother Ysel' } })
    const [row] = toReview(b, [], existing)
    const chosen = applyContentChoice([row!], contentChoice('faction:Cult'))[0]!
    expect(rowFields(chosen)).toEqual({ leader: 'Mother Ysel', kind: 'Cult' })
    // Switched by hand to another kind, the preset no longer applies.
    expect(rowFields({ ...chosen, kind: 'lore' })).toEqual({})
  })

  it('applies folder choices over the whole import, and files over folders', () => {
    const r = rows()
    const out = withChoices(r, { all: 'lore:History', 'dir:Gods': 'deity', 'Gods/Sea/Ombrel.md': 'deity:Primordial' })
    const by = Object.fromEntries(out.map((x) => [x.name, x]))
    expect(by['Solmara']!.kind).toBe('deity')
    expect(rowFields(by['Ombrel']!)).toEqual({ rank: 'Primordial' })
    // Outside Gods/ the whole import's choice holds (the table and stat block keep theirs).
    expect(by['Omens']!.kind).toBe('table')
    expect(by['Dawn Herald']!.kind).toBe('monster')
    // A folder set to Mixed goes back to what the analysis said, under a choice for everything.
    const mixed = withChoices(r, { all: 'deity', 'dir:Gods/Sea': '' })
    expect(mixed.find((x) => x.name === 'Ombrel')!.kind).toBe('lore')
    expect(mixed.find((x) => x.name === 'Veyrath')!.kind).toBe('deity')
  })

  it('a broader choice replaces the narrower ones inside it', () => {
    let c = nextChoices({}, 'Gods/Sea/Ombrel.md', 'deity:Primordial')
    c = nextChoices(c, 'dir:Bestiary', 'monster')
    c = nextChoices(c, 'dir:Gods', 'deity')
    expect(c).toEqual({ 'dir:Bestiary': 'monster', 'dir:Gods': 'deity' })
    expect(nextChoices(c, 'all', 'lore')).toEqual({ all: 'lore' })
    expect(nextChoices(c, 'all', '')).toEqual({})
  })

  it('works out folders and scopes from file paths', () => {
    expect(scopeFolders(['Gods/Solmara.md', 'Gods/Sea/Ombrel.md', 'top.md'])).toEqual(['Gods', 'Gods/Sea'])
    expect(inScope('dir:Gods', { file: 'Gods/Sea/Ombrel.md' })).toBe(true)
    expect(inScope('dir:Gods', { file: 'Godsend/x.md' })).toBe(false)
    expect(inScope('Gods/Solmara.md', { file: 'Gods/Solmara.md' })).toBe(true)
    expect(inScope('all', {})).toBe(true)
    expect(scopeWithin('dir:Gods/Sea', 'dir:Gods')).toBe(true)
    expect(scopeWithin('Gods/Sea/Ombrel.md', 'dir:Gods')).toBe(true)
    expect(scopeWithin('dir:Gods', 'dir:Gods')).toBe(false)
  })

  it('tells Analyze with Claude what the DM chose', () => {
    expect(claudeHint(contentChoice('faction:Religious organization')!)).toBe(
      'The DM says every entry in this text is of one kind: Groups › Religious organization. Make every entry a wiki entry of type "faction" with fields.kind "Religious organization", except printed stat blocks, random tables and rules.'
    )
    expect(claudeHint(contentChoice('npc')!)).toMatch(/a creature with kind "npc"/)
  })
})

describe('deity pages', () => {
  it('are a world wiki type with their own fields', () => {
    expect(WIKI_TYPES).toContain('deity')
    expect(WORLD_WIKI_TYPES).toContain('deity')
    expect(WIKI_META.deity.fields.map((f) => f.key)).toEqual(['epithet', 'rank', 'alignment', 'domains', 'symbol', 'pantheon', 'realm', 'worshippers'])
    expect(WIKI_META.faction.fields[0]).toMatchObject({ key: 'kind' })
    expect(wikiSubtitle('deity', { epithet: 'The Dawnmother', domains: 'Life, Light' })).toBe('The Dawnmother · Life, Light')
    expect(wikiSubtitle('deity', { rank: 'Demigod', pantheon: 'The Bright Court' })).toBe('Demigod · The Bright Court')
    expect(wikiSubtitle('faction', { kind: 'Guild', leader: 'Oma Pell' })).toBe('Guild · Oma Pell')
  })

  it('come from deities arrays, type words and entry-level fields in bundles', () => {
    const { bundle } = normalizeBundle({
      deities: [{ title: 'Solmara', holySymbol: 'A rising sun', portfolio: 'Dawn, healing', plane: 'The Bright Fields' }],
      wiki: [
        { title: 'Veyrath', type: 'god', rank: 'Lesser deity' },
        { title: 'The Lantern Choir', type: 'religion' },
        { title: 'The Saltglass Guild', type: 'guild', leader: 'x' },
        { title: 'Brackmouth', type: 'town' },
        { title: 'Odd', type: 'constructor' }
      ]
    })
    const by = Object.fromEntries(bundle.wiki.map((w) => [w.title, w]))
    expect(by['Solmara']).toMatchObject({ type: 'deity', fields: { symbol: 'A rising sun', domains: 'Dawn, healing', realm: 'The Bright Fields' } })
    expect(by['Veyrath']).toMatchObject({ type: 'deity', fields: { rank: 'Lesser deity' } })
    expect(by['The Lantern Choir']).toMatchObject({ type: 'faction', fields: { kind: 'Religious organization' } })
    expect(by['The Saltglass Guild']).toMatchObject({ type: 'faction', fields: { kind: 'Guild' } })
    expect(by['Brackmouth']).toMatchObject({ type: 'location', fields: { kind: 'Town' } })
    expect(by['Odd']!.type).toBe('lore')
  })

  it('review rows show and import them', () => {
    const { bundle } = normalizeBundle({ deities: [{ title: 'Solmara', epithet: 'The Dawnmother', domains: 'Life' }] })
    const [row] = toReview(bundle, [], existing)
    expect(row!.kind).toBe('deity')
    expect(reviewSummary(row!)).toMatch(/The Dawnmother/)
    expect(fromReview([row!], 'x').wiki[0]).toMatchObject({ type: 'deity', fields: { epithet: 'The Dawnmother', domains: 'Life' } })
  })
})

describe('folder and tag words', () => {
  it('name gods and kinds of groups', () => {
    for (const w of ['Gods', 'Deities', 'Pantheon', 'Saints', 'Demigods']) expect(kindOfWord(w)).toBe('deity')
    for (const w of ['Religions', 'Guilds', 'Noble Houses', 'Cults', 'Secret Societies', 'Tribes']) expect(kindOfWord(w)).toBe('faction')
    expect(fieldsOfWord('Religions', 'faction')).toEqual({ kind: 'Religious organization' })
    expect(fieldsOfWord('Noble Houses', 'faction')).toEqual({ kind: 'Noble house' })
    expect(fieldsOfWord('Cities', 'location')).toEqual({ kind: 'City' })
    expect(fieldsOfWord('Demigods', 'deity')).toEqual({ rank: 'Demigod' })
    // A word for another kind gives nothing.
    expect(fieldsOfWord('Religions', 'lore')).toEqual({})
  })

  it('notes in Gods/ and Religions/ folders become deities and religious groups', () => {
    const { bundle } = notesToBundle(
      [
        { path: 'Vault/Gods/Solmara.md', text: '---\ndomains: Life, Light\nsymbol: A rising sun\n---\nThe dawn goddess.' },
        { path: 'Vault/Religions/The Lantern Choir.md', text: 'Singers who keep the dawn hymns.' },
        { path: 'Vault/Factions/Saltglass Guild.md', text: '---\ntype: guild\nleader: Oma Pell\n---\nGlassmakers of the coast.' },
        { path: 'Vault/Places/Cities/Brackmouth.md', text: 'A port.' }
      ],
      'Vault'
    )
    const by = Object.fromEntries(bundle.wiki.map((w) => [w.title, w]))
    expect(by['Solmara']).toMatchObject({ type: 'deity', fields: { domains: 'Life, Light', symbol: 'A rising sun' } })
    expect(by['The Lantern Choir']).toMatchObject({ type: 'faction', fields: { kind: 'Religious organization' } })
    expect(by['Saltglass Guild']).toMatchObject({ type: 'faction', fields: { kind: 'Guild' } })
    expect(by['Brackmouth']).toMatchObject({ type: 'location', fields: { kind: 'City' } })
  })
})

describe('documents', () => {
  const DOC = `# Faiths of the Reach

## Gods

### Solmara, Goddess of the Dawn
Domains: Life, Light
Holy symbol: A rising sun over a field
Solmara wakes the world each morning. Her clerics tend the sick.

### Veyrath
Veyrath is a lesser god of storms and the open sea, feared by every sailor of the coast.

## Religions

### The Lantern Choir
The choir keeps the dawn hymns. Its members sing at every sunrise.

## Factions

### The Gutter Knives
A gang of smugglers and thieves working the lower docks. Their leader is a woman called Mott.

## Places

### Shrine of Solmara, the Dawn Goddess
A small shrine on the cliffs above the harbour, where travellers leave candles.
`

  it('reads gods with their fields, and groups with their kind', () => {
    const { bundle } = analyzeDocument(markdownToDocBlocks(DOC), 'faiths.md')
    const by = Object.fromEntries(bundle.wiki.map((w) => [w.title, w]))
    expect(by['Solmara']).toMatchObject({ type: 'deity', fields: { epithet: 'Goddess of the Dawn', domains: 'Life, Light', symbol: 'A rising sun over a field' } })
    expect(by['Veyrath']).toMatchObject({ type: 'deity', fields: { rank: 'Lesser deity' } })
    expect(by['The Lantern Choir']).toMatchObject({ type: 'faction', fields: { kind: 'Religious organization' } })
    expect(by['The Gutter Knives']).toMatchObject({ type: 'faction', fields: { kind: 'Criminal organization' } })
    // A place named after a god stays a place.
    expect(by['Shrine of Solmara, the Dawn Goddess']!.type).toBe('location')
  })

  it('reads a god from its introduction without a group heading', () => {
    const { bundle } = analyzeDocument(markdownToDocBlocks('# Old Powers\n\n## Ombrel\n\nOmbrel is a primordial deity of the deep, older than the other gods. Fishers pray to Ombrel before a long voyage.'), 'ombrel.md')
    expect(bundle.wiki[0]).toMatchObject({ title: 'Ombrel', type: 'deity', fields: { rank: 'Primordial' } })
  })
})
