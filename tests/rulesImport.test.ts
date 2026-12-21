import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle } from '../src/main/services/bundleImporter'
import { analyzeDocument } from '../src/renderer/lib/docAnalyzer'
import { renameDeep, ruleTextBlocks, withArmorAc } from '../src/renderer/lib/houseRules'
import { fromReview, reviewSummary, toReview, type ExistingNames } from '../src/renderer/lib/importReview'
import { notesToBundle } from '../src/renderer/lib/notesImport'
import { cleanRuleText, houseRulesFromBlocks, markdownToBlocks, splitHouseRuleSections } from '../src/renderer/lib/rulesImport'
import { ANALYSIS_JSON_SCHEMA, CLAUDE_CHAT_PROMPT, DOCUMENT_ANALYSIS_SYSTEM, HOUSE_RULE_SHAPES } from '../src/shared/bundleGuide'
import type { GameRules } from '../src/shared/domain'
import { activeRules, HOUSE_RULE_KINDS, type HouseRuleKind, type HouseRuleParamsMap } from '../src/shared/houseRules'
import { emptyBundle, mergeBundles, normalizeBundle, type BundleHouseRule, type DocBlock } from '../src/shared/importBundle'
import { emptySheet } from '../src/shared/pcSheet'

const opened: { dir: string; sqlite: Database.Database; db: WorldDb }[] = []
function makeWorld(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-rulesimport-'))
  for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f))
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, name)
  const w = { dir, sqlite, db }
  opened.push(w)
  return w
}
afterEach(() => {
  for (const w of opened.splice(0)) {
    w.sqlite.close()
    fs.rmSync(w.dir, { recursive: true, force: true })
  }
})

const H = (text: string, level = 1): DocBlock => ({ text, level })
const P = (text: string): DocBlock => ({ text, level: 0 })

/**
 * A made-up rules document laid out the way Word documents arrive: a title and an introduction,
 * numbered section headings, bullet items ("Label: rule"), a nested list under an item ending in a
 * colon, a language table whose first column is merged down (shorter rows), an enchantment table,
 * a plain reference table and a pending section. The numbers differ from the catalogue's defaults
 * so every setting is shown to come from the text.
 */
const RULES_DOC: DocBlock[] = [
  H('Valdorn Table Rules & Mechanics'),
  P('Everything our table plays differently in the Valdorn setting. Species write-ups live elsewhere.'),
  H('1. Characters'),
  P('- Signature Ability Save DC: Saving throws against signature abilities use this formula:\n$$\\text{Save DC} = 8 + \\text{Character Level} + \\text{Ability Modifier} + \\text{Proficiency}$$\nIt grows with the character.'),
  P('- Natural Armor Limit: Natural armor that adds Dexterity allows a maximum DEX bonus of +3.'),
  P('- Combat Scaling (Every 5 Levels): Scaling combat dice and riders improve at 5th, 10th, 15th, and 20th levels.'),
  P('- Old Magic Exception: Signature magic that grows 1 at 1st level; +1 at 4th, 8th, 12th, and 16th stays as written.'),
  P('- Twilight Sight (Replaces Low-Light Vision): Twilight Sight replaces Low-Light Vision; such characters see dim light as bright light.'),
  H('2. World & Words'),
  P('- The Lattice: The arcane fabric of the world, replacing the weave in every source.'),
  P('- Road Scale: Overland maps use 3 miles per hex.'),
  P('- Names Used at the Table: Always use these names:'),
  P('  - The Hollow Reaches (the Underdark equivalent)'),
  P('  - Glimmersteel (a light starforged alloy)'),
  P('  - Hollow-Speech (subterranean lingual group)'),
  P('- Clockwork Gods: The gods are machines; this is lore, not a rule.'),
  H('3. Languages'),
  P('Group | Language | Replaces (Legacy) | Speakers'),
  P('Deep & Dark | Hollow-Speech | Undercommon / Deep Speech (Void aspect) | Traders of the Hollow Reaches.'),
  P('Gloam-Cant | New Valdorn Tongue | Shadow cults.'),
  P('Elemental | Primal | Primordial (Brine = Aquan, Cinder = Ignan) | Elemental spirits.'),
  P('Old Tongues | Old Standard | Unchanged (Common, Elvish) | Common and Elvish.'),
  P('Folk | Folk Tongues | New Valdorn Folk Tongues (Stonejaw ≈ Giant) | Marsh-Talk, Stonejaw, and Reedsong.'),
  H('4. Faction Standing'),
  P('A faction subclass needs Renown 5 or higher in its faction before you take levels in it.'),
  H('5. Conversion'),
  P('Tables converting characters use these:'),
  P('- Legacy Saves: In 3.5e play keep Fortitude, Reflex and Will saves as printed.'),
  H('Skill Matrix', 2),
  P('Skill | Old Skill | Ability'),
  P('Stealth | Hide, Move Silently | DEX'),
  P('Insight | Sense Motive | WIS'),
  H('6. Combat'),
  P('- Three Actions at Level 7: From level 7 you have three actions on each of your turns.'),
  P('- Opportunity Attacks: Ending a move of more than 10 feet in an enemy’s reach provokes an opportunity attack.'),
  P('- Charges: A charge only provokes from creatures that have the Sentinel feat.'),
  P('- Falling Unconscious: When downed with one or fewer failed death saves, you may stabilize.'),
  P('- Waiting: You may delay your turn until later in the round; your initiative stays the same.'),
  P('- Talking: Speaking is a free action, even on another creature’s turn.'),
  P('- Temporary HP: Temporary hit points stack, but not beyond 15.'),
  H('7. Weapon Enchantments'),
  P('Enchantment | Effect | Cost (gp)'),
  P('Keen I | Doubles the threat range (20 becomes 19-20) | 3,000 gp'),
  P('Keen II | Doubles the effect of Keen I (cannot improve beyond 15-20) | 9,000 gp'),
  P('Bleeding Edge | Slashing weapon deals 1d6 bleed for 5 rounds on a crit | 1,200 gp'),
  P('Thunderous | Bludgeoning weapon deals 3d6 if within 2 of AC on attack roll, or on a hit | 2,500 gp'),
  P('Razor | Piercing weapon adds +5 damage on a crit | 800 gp'),
  P('Glow | The blade sheds light | 100 gp'),
  H('8. Materials'),
  P('- Masterwork: Weapons add +2 to attack rolls; armor adds +1 to saves (+300 gp).'),
  P('- Adamantine: Its critical hits treat constructs as objects.'),
  P('- Glimmersteel Armor: Counts as one armor type lower and raises the max DEX bonus by 1.'),
  H('Optional Rules'),
  P('- Brutal Criticals: Critical hits deal the maximum of the damage dice plus a normal roll.'),
  P('- Group Initiative: Identical monsters share one initiative roll, and initiative is rolled again at the start of each round.'),
  P('- Monster Hit Points: Monsters always have maximum hit points.'),
  P('- Secret Death Saves: The DM rolls death saving throws in secret against DC 12.'),
  P('- Flanking: Flanking a foe gives a +1 bonus to attack rolls.'),
  P('- Concentration Checks: The DC is 12 or half the damage taken, whichever is higher, up to a maximum of 25.'),
  P('- Potions: Drinking a healing potion is a bonus action; as an action you heal the maximum amount.'),
  P('- Long Nights: Short rests take 1 hour and long rests take 3 days.'),
  P('- Milestones: Characters advance a level at story milestones.'),
  P('- Carrying Capacity: You are encumbered above 4 times your Strength, heavily encumbered above 8 times your Strength, and can carry up to 12 times your Strength.'),
  P('- Exhaustion: We use the older rules: disadvantage on ability checks at level 1, speed halved at level 2.'),
  P('- Hit Points on Level Up: Roll the hit die when you gain a level and re-roll 1s.'),
  P('- Ability Scores: There is no maximum ability score in Valdorn.'),
  P('- Selling: Merchants pay 40% of the list price for goods.'),
  P('- Shattered Shields: When a creature takes damage from a critical hit, its temporary hit points absorb the damage first and any that remain are lost.'),
  P('- Mending Luck: Whenever a creature is healed, the healer rolls a d20; on a 19 or 20 the healing is tripled. Advantage on spell attacks applies to this roll.'),
  H('9. Crafting & Gathering'),
  P('Rank | Title | XP | Bonus'),
  P('0 | Novice | 0 | +1'),
  P('1 | Adept | 150 | +2'),
  P('2 | Master | 900 | +4'),
  P('- Work Blocks: A work block is 30 minutes, and a work day is 6 hours.'),
  P('- Salvage: Mundane items keep 40-60% of their materials, magic items 20%.'),
  P('Tier | Search DC | Work ×'),
  P('Plain | 11 | 1'),
  P('Fine | 15 | 1.5'),
  H('10. Pending Rules'),
  P('These are not final yet:'),
  P('- Wounds: Lasting injuries from critical hits.')
]

const byKind = <K extends HouseRuleKind>(rules: BundleHouseRule[], kind: K) => {
  const r = rules.find((x) => x.kind === kind)
  if (!r) throw new Error(`no ${kind} rule`)
  return r as BundleHouseRule & { params: HouseRuleParamsMap[K] }
}

describe('rules document recognizer', () => {
  const result = houseRulesFromBlocks(RULES_DOC)
  const rules = result.rules

  it('recognizes a rules document and every kind the app runs', () => {
    expect(result.isRulesDocument).toBe(true)
    const running = new Set(rules.filter((r) => r.kind !== 'reference').map((r) => r.kind))
    const fromProse = HOUSE_RULE_KINDS.filter((k) => k !== 'reference')
    expect([...running].sort()).toEqual(fromProse.sort())
    // One rule per kind: the combat schedule and the magic exception, three materials, two term items.
    for (const k of running) expect(rules.filter((r) => r.kind === k)).toHaveLength(1)
  })

  it('names an unlabelled dim-light trait from its sentence, in linear time on hostile text', () => {
    const plain = houseRulesFromBlocks([H('Table Rules'), P('- Twilight Sight replaces Low-Light Vision, so dim light counts as bright light.')]).rules
    expect(byKind(plain, 'dimLight').params).toMatchObject({ name: 'Twilight Sight', replaces: 'Low-Light Vision' })
    // A long run of "-A" once made the name pattern backtrack exponentially.
    const hostile = `- A A${'-A'.repeat(50_000)}! Low-Light Vision is replaced: dim light counts as bright.`
    const out = houseRulesFromBlocks([H('Table Rules'), P(hostile)]).rules
    expect(byKind(out, 'dimLight').params.name).toBe('Low-Light Vision')
  })

  it('reads character rules from the wording, LaTeX included', () => {
    expect(byKind(rules, 'traitSaveDc').params).toEqual({ base: 8, addLevel: true, addProficiency: true })
    expect(byKind(rules, 'traitSaveDc').text).toContain('Save DC = 8 + Character Level + Ability Modifier + Proficiency')
    expect(byKind(rules, 'naturalArmor').params).toEqual({ maxDex: 3 })
    const scaling = byKind(rules, 'scaling')
    expect(scaling.params).toMatchObject({ combatLevels: [5, 10, 15, 20], magicLevels: [4, 8, 12, 16], magicBase: 1 })
    expect(scaling.text.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(2)
    const dim = byKind(rules, 'dimLight')
    expect(dim.params).toMatchObject({ name: 'Twilight Sight', replaces: 'Low-Light Vision' })
    expect(dim.editions).toEqual(['5.5e'])
    expect(byKind(rules, 'renown').params).toEqual({ threshold: 5 })
    expect(byKind(rules, 'renown').title).toBe('Faction Standing')
  })

  it('reads setting terms from items and a nested list, skipping language names', () => {
    const terms = byKind(rules, 'terms')
    expect(terms.title).toBe('Names Used at the Table')
    expect(terms.params.pairs).toEqual([
      { from: 'Weave', to: 'Lattice', matchCase: true },
      { from: 'Underdark', to: 'Hollow Reaches', matchCase: false },
      { from: 'Mithral', to: 'Glimmersteel', matchCase: false }
    ])
    expect(byKind(rules, 'travelScale').params).toEqual({ milesPerHex: 3 })
  })

  it('reads the language table: merged rows, renames, aspects, dialects and group rows', () => {
    const langs = byKind(rules, 'languages').params.languages
    const get = (name: string) => langs.find((l) => l.name === name)
    expect(get('Hollow-Speech')).toEqual({ name: 'Hollow-Speech', family: 'Deep & Dark', replaces: ['Undercommon'], notes: 'Traders of the Hollow Reaches' })
    expect(get('Gloam-Cant')).toMatchObject({ family: 'Deep & Dark', replaces: [] })
    expect(get('Primal')?.replaces).toEqual(['Primordial'])
    expect(get('Primal (Brine)')?.replaces).toEqual(['Aquan'])
    expect(get('Primal (Cinder)')?.replaces).toEqual(['Ignan'])
    expect(get('Common')).toMatchObject({ family: 'Old Tongues', replaces: [] })
    expect(get('Elvish')).toBeDefined()
    expect(get('Stonejaw')?.replaces).toEqual(['Giant'])
    expect(get('Marsh-Talk')?.family).toBe('Folk')
    expect(get('Reedsong')).toBeDefined()
    expect(langs).toHaveLength(10)
    // The table is kept as the rule's text, with the merged cells filled in.
    const blocks = ruleTextBlocks(byKind(rules, 'languages').text)
    expect(blocks[0]).toMatchObject({ kind: 'table', header: ['Group', 'Language', 'Replaces (Legacy)', 'Speakers'] })
    expect(blocks[0]?.kind === 'table' && blocks[0].rows[1]?.[0]).toBe('Deep & Dark')
  })

  it('reads combat rules', () => {
    expect(byKind(rules, 'twoActions').params).toMatchObject({ level: 7, actions: 3 })
    expect(byKind(rules, 'opportunityAttacks').params).toEqual({ minMove: 10 })
    expect(byKind(rules, 'charging').params).toEqual({ feat: 'Sentinel' })
    expect(byKind(rules, 'downed').params).toMatchObject({ maxFailed: 1, stabilize: true, inspire: false })
    expect(byKind(rules, 'tempHp').params).toEqual({ cap: 15, lockNonStacking: false })
    expect(byKind(rules, 'delay').title).toBe('Waiting')
    expect(byKind(rules, 'freeSpeech').title).toBe('Talking')
  })

  it('reads the optional rules', () => {
    expect(byKind(rules, 'critDamage').params).toEqual({ mode: 'maxPlusRoll' })
    expect(byKind(rules, 'initiative').params).toEqual({ grouping: 'byType', reroll: true })
    expect(byKind(rules, 'monsterHp').params).toEqual({ mode: 'max' })
    expect(byKind(rules, 'deathSaves').params).toEqual({ dc: 12, hidden: true })
    expect(byKind(rules, 'flanking').params).toEqual({ mode: 'bonus', bonus: 1 })
    expect(byKind(rules, 'concentration').params).toEqual({ minimum: 12, fraction: 0.5, flat: 0, max: 25 })
    expect(byKind(rules, 'potions').params).toEqual({ bonusAction: true, maxAsAction: true })
    expect(byKind(rules, 'resting').params).toEqual({ preset: 'custom', shortMinutes: 60, longMinutes: 3 * 1440 })
    expect(byKind(rules, 'levelling').params).toMatchObject({ mode: 'milestone' })
    expect(byKind(rules, 'encumbrance').params).toEqual({ mode: 'variant', encumbered: 4, heavy: 8, capacity: 12 })
    expect(byKind(rules, 'exhaustion').params).toEqual({ mode: '2014' })
    expect(byKind(rules, 'levelUpHp').params).toEqual({ mode: 'rolled', rerollOnes: true })
    expect(byKind(rules, 'shopRates').params).toEqual({ sellPct: 40 })
  })

  it('reads other wordings of the optional rules', () => {
    const read = (text: string) => houseRulesFromBlocks([H('Table Rules'), P(`- ${text}`)]).rules.filter((r) => r.kind !== 'reference')
    const one = (text: string) => {
      const r = read(text)
      expect(r, text).toHaveLength(1)
      return r[0]!
    }
    expect(one('Crits: On a critical hit, double the total damage.').params).toEqual({ mode: 'doubleTotal' })
    expect(one('Side Initiative: Each side makes one initiative roll.').params).toEqual({ grouping: 'side', reroll: false })
    expect(one('Monsters: Roll hit points for every monster.').params).toEqual({ mode: 'rolled' })
    expect(one('Flanking: Allies on opposite sides of a foe have advantage on attacks.').params).toMatchObject({ mode: 'advantage' })
    expect(one('Concentration: The save DC is 10 + half the damage.').params).toMatchObject({ fraction: 0.5, flat: 10, minimum: 0 })
    expect(one('Gritty Realism: Short rests last 8 hours and long rests a week.').params).toMatchObject({ preset: 'gritty' })
    expect(one('Epic Heroism: Rests are short.').params).toMatchObject({ preset: 'epic' })
    expect(one('Experience: Each character gets the full XP award; it is not split.').params).toEqual({ mode: 'xp', split: 'full' })
    expect(one('Encumbrance: Carrying capacity is 15 times your Strength.').params).toMatchObject({ mode: 'standard', capacity: 15 })
    expect(one('Exhaustion: Each level gives −2 to d20 tests.').params).toEqual({ mode: '2024' })
    expect(one('Hit Points: Take the average of the hit die each level.').params).toEqual({ mode: 'average', rerollOnes: false })
    expect(one('Shops: Traders buy items for half their price when you sell.').params).toEqual({ sellPct: 50 })
    // Phase 15 wordings stay what they were.
    expect(one('Unconscious: At 0 hit points with no failed death saves you may stabilize.').kind).toBe('downed')
    expect(one('Waiting: You may delay your turn; your initiative changes.').kind).toBe('delay')
  })

  it('reads the enchantment table', () => {
    const { items, keenFloor } = byKind(rules, 'enchantments').params
    expect(keenFloor).toBe(15)
    expect(items.map((e) => [e.name, e.effect])).toEqual([
      ['Keen I', 'keen'],
      ['Keen II', 'keen'],
      ['Bleeding Edge', 'bleed'],
      ['Thunderous', 'concussive'],
      ['Razor', 'sharpness'],
      ['Glow', 'note']
    ])
    const [k1, k2, bleed, thunder, razor] = items
    expect([k1?.keenSteps, k2?.keenSteps, k1?.costGp, k2?.costGp]).toEqual([1, 2, 3000, 9000])
    expect(bleed).toMatchObject({ dice: '1d6', rounds: 5, damageTypes: ['slashing'], costGp: 1200, id: 'bleeding-edge' })
    expect(thunder).toMatchObject({ dice: '3d6', within: 2, damageTypes: ['bludgeoning'] })
    expect(razor).toMatchObject({ bonus: 5, damageTypes: ['piercing'] })
  })

  it('reads profession, gathering and crafting tables and lines in one section', () => {
    const prof = byKind(rules, 'professions')
    expect(prof.title).toBe('Professions')
    expect(prof.params.ranks).toEqual([
      { title: 'Novice', xp: 0, bonus: 1, gate: false },
      { title: 'Adept', xp: 150, bonus: 2, gate: false },
      { title: 'Master', xp: 900, bonus: 4, gate: false }
    ])
    const gat = byKind(rules, 'gathering')
    expect(gat.params.tiers.map((t) => [t.id, t.name, t.dc])).toEqual([
      ['plain', 'Plain', 11],
      ['fine', 'Fine', 15]
    ])
    const craft = byKind(rules, 'crafting')
    expect(craft.title).toBe('Crafting')
    expect(craft.params).toMatchObject({ blockMinutes: 30, workDayHours: 6, salvage: { mundane: [40, 60], magic: [20, 20] } })
    expect(craft.params.tierBlocks).toEqual([
      { tier: 'plain', multiplier: 1 },
      { tier: 'fine', multiplier: 1.5 }
    ])
    // The table is in both rules' text.
    expect(ruleTextBlocks(craft.text).some((b) => b.kind === 'table')).toBe(true)
    expect(ruleTextBlocks(gat.text)[0]).toMatchObject({ kind: 'table', header: ['Tier', 'Search DC', 'Work ×'] })
  })

  it('merges the material rules', () => {
    const mat = byKind(rules, 'materials')
    expect(mat.title).toBe('Materials')
    expect(mat.params).toEqual({ masterworkAttack: 2, masterworkSaves: 1, masterworkCostGp: 300, adamantineConstructs: true, lightMetal: 'Glimmersteel', lightMetalSteps: 1, lightMetalMaxDex: 1 })
  })

  it('keeps lore, other tables, 3.5e notes and pending rules as reference rules', () => {
    const refs = rules.filter((r) => r.kind === 'reference')
    expect(refs.map((r) => r.title)).toEqual(['Clockwork Gods', 'Legacy Saves', 'Skill Matrix', 'Wounds'])
    expect(refs.find((r) => r.title === 'Legacy Saves')?.editions).toEqual(['3.5e'])
    expect(refs.find((r) => r.title === 'Wounds')?.params).toEqual({ pending: true })
    expect(ruleTextBlocks(refs.find((r) => r.title === 'Skill Matrix')!.text)).toEqual([
      { kind: 'table', header: ['Skill', 'Old Skill', 'Ability'], rows: [['Stealth', 'Hide, Move Silently', 'DEX'], ['Insight', 'Sense Motive', 'WIS']] }
    ])
    // The title, introduction and lead-ins ("…use these:") are not rules.
    expect(rules.some((r) => /Everything our table|use these|not final/.test(r.text) && r.kind === 'reference')).toBe(false)
  })

  it('gives each rule a review hint', () => {
    expect(result.notes.find((n) => n.name === 'Temporary HP')).toMatchObject({ confidence: 'high' })
    expect(result.notes.find((n) => n.name === 'Temporary HP')?.reason).toContain('Temp HP stack up to 15')
    expect(result.notes.find((n) => n.name === 'Wounds')).toMatchObject({ confidence: 'low' })
  })

  it('the imported rules run: active rules for a 5.5e and a 3.5e campaign', () => {
    const records = rules.map((r, i) => ({ ...r, id: `r${i}`, worldId: 'w', enabled: true, sortOrder: i, createdAt: 0, updatedAt: 0 }))
    const run = (e: GameRules) => activeRules(records, e)
    expect(run('5.5e').tempHp?.cap).toBe(15)
    expect(run('5.5e').dimLight?.name).toBe('Twilight Sight')
    expect(run('3.5e').dimLight).toBeNull()
    expect(run('3.5e').downed).toBeNull()
    expect(run('5e').downed?.maxFailed).toBe(1)
    expect(run('5.5e').terms.map((t) => t.from)).toEqual(expect.arrayContaining(['Weave', 'Underdark', 'Mithral', 'Undercommon', 'Low-Light Vision']))
  })
})

describe('documents and rules', () => {
  it('a rules document becomes house rules only', () => {
    const { bundle, notes } = analyzeDocument(RULES_DOC, 'Valdorn')
    expect(bundle.houseRules.length).toBeGreaterThan(15)
    expect(bundle.wiki).toHaveLength(0)
    expect(bundle.creatures).toHaveLength(0)
    expect(notes.every((n) => n.kind === 'houseRule')).toBe(true)
  })

  it('an adventure keeps its pages, and its House Rules section is read as rules', () => {
    const doc: DocBlock[] = [
      H('The Sunken Bell'),
      P('An adventure for four characters of 3rd level.'),
      H('Saltmere Village', 2),
      P('A fishing village on the reef. The harbor is guarded by Captain Elsa.'),
      H('House Rules for This Adventure', 2),
      P('- Breath: Temporary hit points stack, but not beyond 8.'),
      P('- Tides: Overland travel is 2 miles per hex along the coast.'),
      H('The Reef', 2),
      P('Jagged rocks hide a sunken shrine.')
    ]
    const split = splitHouseRuleSections(doc)
    expect(split.sections).toHaveLength(1)
    expect(split.rest.map((b) => b.text)).not.toContain('- Breath: Temporary hit points stack, but not beyond 8.')
    const { bundle } = analyzeDocument(doc, 'Bell')
    expect(bundle.houseRules.map((r) => [r.kind, r.params])).toEqual([
      ['tempHp', { cap: 8, lockNonStacking: false }],
      ['travelScale', { milesPerHex: 2 }]
    ])
    expect(bundle.wiki.map((w) => w.title)).toContain('Saltmere Village')
    expect(bundle.wiki.some((w) => /House Rules|Breath/.test(w.title + w.content))).toBe(false)
  })

  it('a document without rules gets none', () => {
    const doc = [H('Saltmere'), P('A fishing village. Travelers rest at the inn and speak freely.')]
    expect(houseRulesFromBlocks(doc).isRulesDocument).toBe(false)
    expect(analyzeDocument(doc, 'Saltmere').bundle.houseRules).toEqual([])
  })

  it('cleans markdown emphasis and LaTeX', () => {
    expect(cleanRuleText('**DC** = $\\text{10} + \\text{Level}$')).toBe('DC = 10 + Level')
  })

  it('reads markdown rules notes: type rules, a Rules folder, or a note that reads as rules', () => {
    const md = '# Combat Rules\n\n- **Temporary HP:** Temporary hit points stack, but not beyond 12.\n- Downed: With no failed death saves you may stabilize or give an ally inspiration.\n\n| Language | Replaces |\n| --- | --- |\n| Reef-Cant | Aquan |'
    expect(markdownToBlocks(md)[0]).toEqual({ text: 'Combat Rules', level: 1 })
    const { bundle } = notesToBundle(
      [
        { path: 'Rules/Combat.md', text: md },
        { path: 'Table.md', text: '---\ntype: house rules\n---\nWe play with secret rolls.' },
        { path: 'Lore/Saltmere.md', text: 'A fishing village.' }
      ],
      'Vault'
    )
    expect(bundle.wiki.map((w) => w.title)).toEqual(['Saltmere'])
    expect(bundle.houseRules.map((r) => [r.kind, r.title])).toEqual([
      ['tempHp', 'Temporary HP'],
      ['downed', 'Downed'],
      ['languages', 'Combat Rules'],
      ['reference', 'Table']
    ])
    expect(byKind(bundle.houseRules, 'languages').params.languages).toEqual([{ name: 'Reef-Cant', family: '', replaces: ['Aquan'], notes: '' }])
    expect(byKind(bundle.houseRules, 'downed').params).toMatchObject({ maxFailed: 0, stabilize: true, inspire: true })
  })
})

describe('house rules in bundles', () => {
  it('normalizes kinds, aliases, JSON-string settings and default editions', () => {
    const { bundle, warnings } = normalizeBundle({
      houseRules: [
        { kind: 'temp-hp', title: 'Stacking', params: '{"cap": "12"}' },
        { kind: 'downed', params: { maxFailed: 9 } },
        { kind: 'mystery', title: 'Secret rolls', text: 'Rolls are hidden.' },
        { kind: 'tempHp', params: 'not json', editions: ['5e', 'x'] },
        'nope'
      ],
      rules: [
        { type: 'downed-option', name: 'Again' },
        { type: 'death-saves', name: 'Secret saves' }
      ]
    })
    expect(bundle.houseRules.map((r) => [r.kind, r.title, r.editions])).toEqual([
      ['tempHp', 'Stacking', []],
      ['downed', 'Downed option', ['5e', '5.5e']],
      ['reference', 'Secret rolls', []],
      ['tempHp', 'Temporary hit points stack', ['5e']],
      ['downed', 'Again', ['5e', '5.5e']],
      ['deathSaves', 'Secret saves', ['5e', '5.5e']]
    ])
    expect(bundle.houseRules[0]?.params).toEqual({ cap: 12, lockNonStacking: false })
    expect(bundle.houseRules[3]?.params).toEqual({ cap: 10, lockNonStacking: false })
    expect((bundle.houseRules[1]?.params as { maxFailed: number }).maxFailed).toBeLessThanOrEqual(3)
    expect(warnings.length).toBeGreaterThan(0)
  })

  it('merges bundles by kind and title', () => {
    const hr = (kind: HouseRuleKind, title: string, text: string, params: BundleHouseRule['params']): BundleHouseRule => ({ kind, title, text, params, editions: [] })
    const a = { ...emptyBundle('a'), houseRules: [hr('tempHp', 'Stack', 'One.', { cap: 5, lockNonStacking: false })] }
    const b = { ...emptyBundle('b'), houseRules: [hr('tempHp', 'stack', 'Two.', { cap: 7, lockNonStacking: false }), hr('delay', 'Delay', '', {})] }
    const m = mergeBundles('m', [a, b])
    expect(m.houseRules.map((r) => r.title)).toEqual(['Stack', 'Delay'])
    expect(m.houseRules[0]?.text).toContain('One.')
  })

  it('applies house rules: same kind and title, or a single-valued kind, updates; lists add up', () => {
    const w = makeWorld('World')
    const temp = repo.createHouseRule(w.db, { kind: 'tempHp', title: 'Old stacking' })
    const terms = repo.createHouseRule(w.db, { kind: 'terms', title: 'Old names' })
    const { bundle } = normalizeBundle({
      houseRules: [
        { kind: 'tempHp', title: 'New stacking', params: { cap: 20 } },
        { kind: 'terms', title: 'More names', params: { pairs: [{ from: 'Feywild', to: 'Thornwild' }] } },
        { kind: 'terms', title: 'Old names', text: 'Updated.', params: { pairs: [] } },
        { kind: 'reference', title: 'Secret rolls', text: 'Hidden.' }
      ]
    })
    const res = applyBundle(w.db, w.dir, null, bundle)
    expect(res.counts.houseRules).toBe(4)
    expect(res.warnings.filter((x) => x.includes('updated'))).toHaveLength(2)
    const list = repo.listHouseRules(w.db)
    expect(list).toHaveLength(4)
    expect(list.find((r) => r.id === temp.id)).toMatchObject({ title: 'New stacking', params: { cap: 20 } })
    expect(list.find((r) => r.id === terms.id)).toMatchObject({ text: 'Updated.' })
    expect(list.map((r) => r.title)).toEqual(expect.arrayContaining(['More names', 'Secret rolls']))
  })

  it('the recognized rules document imports into a world in one go', () => {
    const w = makeWorld('World')
    const res = applyBundle(w.db, w.dir, null, analyzeDocument(RULES_DOC, 'Valdorn').bundle)
    expect(res.counts.houseRules).toBe(repo.listHouseRules(w.db).length)
    const active = activeRules(repo.listHouseRules(w.db), '5.5e')
    expect(active.twoActions).toMatchObject({ level: 7, actions: 3 })
    expect(active.enchantments.map((e) => e.name)).toContain('Razor')
    expect(active.languages.find((l) => l.name === 'Stonejaw')?.replaces).toEqual(['Giant'])
  })
})

describe('house rules in the import review', () => {
  const existing: ExistingNames = { wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set(), houseRule: [{ kind: 'tempHp', title: 'Old stacking' }, { kind: 'terms', title: 'Names' }] }

  it('lists rules as fixed rows, ticked, with what they update and a summary', () => {
    const bundle = { ...emptyBundle('Doc'), houseRules: houseRulesFromBlocks(RULES_DOC).rules }
    const items = toReview(bundle, [], existing)
    expect(items.every((it) => it.kind === 'houseRule' && it.include)).toBe(true)
    const temp = items.find((it) => it.name === 'Temporary HP')!
    expect(temp.updates).toBe('Old stacking')
    expect(items.find((it) => it.name === 'Names Used at the Table')?.updates).toBeUndefined()
    expect(reviewSummary(temp)).toBe('Temp HP stacking · Temp HP stack up to 15')
    expect(reviewSummary(items.find((it) => it.name === 'Wounds')!)).toBe('Pending · reference only')
    expect(reviewSummary(items.find((it) => it.name === 'Twilight Sight (Replaces Low-Light Vision)')!)).toContain('5.5e')

    // Renamed and edited rows go back into the bundle; unticked ones are left out.
    temp.name = 'Temp HP stacking'
    temp.text = 'Edited.'
    items.find((it) => it.name === 'Wounds')!.include = false
    const back = fromReview(items, 'Doc').houseRules
    expect(back).toHaveLength(items.length - 1)
    expect(back.find((r) => r.kind === 'tempHp')).toMatchObject({ title: 'Temp HP stacking', text: 'Edited.', params: { cap: 15 } })
  })
})

describe('rule helpers', () => {
  it('splits rule text into paragraphs, lists and tables', () => {
    expect(ruleTextBlocks('Intro line\nsecond\n\n- a\n- b\n| x | y |\n| --- | --- |\n| 1 | 2 |')).toEqual([
      { kind: 'para', lines: ['Intro line', 'second'] },
      { kind: 'list', items: ['a', 'b'] },
      { kind: 'table', header: ['x', 'y'], rows: [['1', '2']] }
    ])
    expect(ruleTextBlocks('| a | b |\n| c | d |')).toEqual([{ kind: 'table', header: null, rows: [['a', 'b'], ['c', 'd']] }])
  })

  it('works out AC when the sheet follows the armor', () => {
    const rules = activeRules([], '5.5e')
    const sheet = { ...emptySheet(), armor: { ...emptySheet().armor, auto: true, kind: 'medium' as const, base: 14, maxDex: 2, shield: 2 } }
    const pc = { abilities: { str: 10, dex: 18, con: 10, int: 10, wis: 10, cha: 10 }, sheet, ac: 10 }
    expect(withArmorAc(pc, {}, '5.5e', rules)).toEqual({ ac: 18 })
    expect(withArmorAc(pc, { abilities: { ...pc.abilities, dex: 10 } }, '5.5e', rules).ac).toBe(16)
    const manual = { ...pc, sheet: { ...sheet, armor: { ...sheet.armor, auto: false } } }
    expect(withArmorAc(manual, { ac: 12 }, '5.5e', rules)).toEqual({ ac: 12 })
  })

  it('renames text but never ids, slugs or references', () => {
    const pairs = [{ from: 'Mithral', to: 'Glimmersteel', matchCase: false }]
    expect(renameDeep({ id: 'mithral-armor', slug: 'mithral', ref: 'item:5.2:mithral-armor', name: 'Mithral Armor', nested: [{ text: 'mithral links' }] }, pairs)).toEqual({
      id: 'mithral-armor',
      slug: 'mithral',
      ref: 'item:5.2:mithral-armor',
      name: 'Glimmersteel Armor',
      nested: [{ text: 'glimmersteel links' }]
    })
  })
})

describe('Claude prompts and schema', () => {
  it('describe house rules and every kind', () => {
    for (const k of HOUSE_RULE_KINDS) expect(HOUSE_RULE_SHAPES).toContain(`- ${k} (`)
    expect(CLAUDE_CHAT_PROMPT).toContain('"houseRules"')
    expect(DOCUMENT_ANALYSIS_SYSTEM).toContain('houseRules')
    const props = (ANALYSIS_JSON_SCHEMA as unknown as { properties: Record<string, { items: { properties: Record<string, unknown>; required: string[] } }> }).properties
    expect(Object.keys(props.houseRules!.items.properties)).toEqual(['kind', 'title', 'text', 'params', 'editions'])
    expect(props.houseRules!.items.required).toHaveLength(5)
  })

  it('house rules from the API (params as a JSON string) normalize', () => {
    const { bundle } = normalizeBundle({ houseRules: [{ kind: 'renown', title: 'Renown', text: 'Renown 4.', params: '{"threshold":4}', editions: [] }] })
    expect(bundle.houseRules[0]?.params).toEqual({ threshold: 4 })
  })
})
