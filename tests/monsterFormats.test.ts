import { describe, expect, it } from 'vitest'
import { convertMonsterFile, fiveToolsText, homebreweryToText, htmlToText, looksLikeHomebrewery } from '../src/shared/monsterFormats'
import { analyzeDocument } from '../src/renderer/lib/docAnalyzer'
import { textToBlocks } from '../src/main/services/importFiles'

const fiveGoblin = {
  monster: [
    {
      name: 'Goblin',
      source: 'MM',
      size: ['S'],
      type: { type: 'humanoid', tags: ['goblinoid'] },
      alignment: ['N', 'E'],
      ac: [{ ac: 15, from: ['{@item leather armor|phb}', '{@item shield|phb}'] }],
      hp: { average: 7, formula: '2d6' },
      speed: { walk: 30 },
      str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8,
      skill: { stealth: '+6' },
      senses: ['darkvision 60 ft.'],
      passive: 9,
      languages: ['Common', 'Goblin'],
      cr: '1/4',
      trait: [{ name: 'Nimble Escape', entries: ['The goblin can take the Disengage or Hide action as a bonus action on each of its turns.'] }],
      action: [
        {
          name: 'Scimitar',
          entries: ['{@atk mw} {@hit 4} to hit, reach 5 ft., one target. {@h}5 ({@damage 1d6 + 2}) slashing damage.']
        }
      ],
      immune: ['poison', { immune: ['bludgeoning', 'piercing'], note: 'from nonmagical attacks' }],
      conditionImmune: ['poisoned']
    }
  ]
}

describe('5etools', () => {
  it('strips tags', () => {
    expect(fiveToolsText('{@atk mw} {@hit 4} to hit. {@h}5 ({@damage 1d6 + 2}) damage, {@dc 13} {@condition poisoned}')).toBe(
      'Melee Weapon Attack: +4 to hit. Hit: 5 (1d6 + 2) damage, DC 13 poisoned'
    )
    expect(fiveToolsText('{@actSave con} {@dc 12}. {@actSaveFail} Poisoned. {@creature goblin|MM|goblins}')).toBe(
      'Constitution Saving Throw: DC 12. Failure: Poisoned. goblins'
    )
  })

  it('converts a monster', () => {
    const res = convertMonsterFile(fiveGoblin, 'bestiary')!
    expect(res.format).toBe('5etools')
    const g = res.bundle.creatures[0]!
    expect(g.name).toBe('Goblin')
    expect(g.stats).toMatchObject({
      size: 'Small',
      type: 'humanoid (goblinoid)',
      alignment: 'neutral evil',
      ac: 15,
      acNote: 'leather armor, shield',
      hp: 7,
      hpFormula: '2d6',
      speed: '30 ft.',
      cr: '1/4',
      languages: 'Common, Goblin',
      conditionImmunities: 'poisoned'
    })
    expect(g.stats!.abilities.dex).toBe(14)
    expect(g.stats!.senses).toContain('passive Perception 9')
    expect(g.stats!.immunities).toBe('poison, bludgeoning, piercing from nonmagical attacks')
    expect(g.stats!.actions[0]!.desc).toBe('Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.')
  })
})

describe('Foundry', () => {
  const actor = {
    name: 'Bandit Captain',
    type: 'npc',
    system: {
      abilities: { str: { value: 15 }, dex: { value: 16, proficient: 1 }, con: { value: 14 }, int: { value: 14 }, wis: { value: 11, proficient: 1 }, cha: { value: 14 } },
      attributes: { ac: { flat: 15, calc: 'flat' }, hp: { value: 65, max: 65, formula: '10d8 + 20' }, movement: { walk: 30, fly: 0 }, senses: { darkvision: 0 } },
      details: { cr: 2, alignment: 'any non-lawful', type: { value: 'humanoid', subtype: 'any race' }, biography: { value: '<p>Leads <b>bandits</b>.</p>' } },
      traits: { size: 'med', languages: { value: ['common'], custom: 'Thieves cant' }, di: { value: [] }, dr: { value: [] }, dv: { value: [] }, ci: { value: [] } },
      skills: { ath: { value: 1 }, dec: { value: 1 }, prc: { value: 0 } }
    },
    items: [
      { name: 'Scimitar', type: 'weapon', system: { description: { value: '<p>Melee Weapon Attack: +5 to hit.</p>' }, activation: { type: 'action' } } },
      { name: 'Parry', type: 'feat', system: { description: { value: '<p>Adds 2 to its AC.</p>' }, activation: { type: 'reaction' } } },
      { name: 'Cunning', type: 'feat', system: { description: { value: 'Clever.' } } },
      { name: 'Gold', type: 'loot', system: {} }
    ]
  }

  it('converts an actor', () => {
    const res = convertMonsterFile([actor])!
    expect(res.format).toBe('foundry')
    const c = res.bundle.creatures[0]!
    expect(c.stats).toMatchObject({ size: 'Medium', type: 'humanoid (any race)', ac: 15, hp: 65, cr: '2', speed: '30 ft.', languages: 'common, Thieves cant' })
    expect(c.stats!.saves).toMatchObject({ dex: 5, wis: 2 })
    expect(c.stats!.skills).toBe('Athletics +4, Deception +4')
    expect(c.stats!.actions.map((a) => a.name)).toEqual(['Scimitar'])
    expect(c.stats!.reactions.map((a) => a.name)).toEqual(['Parry'])
    expect(c.stats!.traits.map((a) => a.name)).toEqual(['Cunning'])
  })

  it('strips html', () => {
    expect(htmlToText('<p>Deal [[/r 2d6]] &amp; @UUID[x]{Poisoned}</p>')).toBe('Deal 2d6 & Poisoned')
  })
})

describe('Improved Initiative', () => {
  const block = {
    Id: 'abc',
    Name: 'Orc',
    Source: 'MM',
    Type: 'Medium humanoid (orc), chaotic evil',
    HP: { Value: 15, Notes: '(2d8 + 6)' },
    AC: { Value: 13, Notes: '(hide armor)' },
    InitiativeModifier: 1,
    Speed: ['30 ft.'],
    Abilities: { Str: 16, Dex: 12, Con: 16, Int: 7, Wis: 11, Cha: 10 },
    DamageVulnerabilities: [],
    DamageResistances: [],
    DamageImmunities: [],
    ConditionImmunities: [],
    Saves: [],
    Skills: [{ Name: 'Intimidation', Modifier: 2 }],
    Senses: ['darkvision 60 ft.', 'passive Perception 10'],
    Languages: ['Common', 'Orc'],
    Challenge: '1/2',
    Traits: [{ Name: 'Aggressive', Content: 'Bonus action move.', Usage: '' }],
    Actions: [{ Name: 'Greataxe', Content: 'Melee Weapon Attack: +5 to hit.', Usage: '' }],
    Reactions: [],
    LegendaryActions: []
  }

  it('reads stat blocks, including localStorage-style string values', () => {
    const res = convertMonsterFile({ 'ImprovedInitiative.Creatures.abc': JSON.stringify(block), Creatures: ['abc'] })!
    expect(res.format).toBe('improved-initiative')
    const o = res.bundle.creatures[0]!
    expect(o.stats).toMatchObject({ size: 'Medium', type: 'humanoid (orc)', alignment: 'chaotic evil', ac: 13, acNote: 'hide armor', hp: 15, hpFormula: '2d8 + 6', cr: '1/2', skills: 'Intimidation +2' })
    expect(o.stats!.abilities.str).toBe(16)
  })

  it('leaves ordinary bundles alone', () => {
    expect(convertMonsterFile({ format: 'realmforge-bundle', creatures: [{ name: 'X' }] })).toBeNull()
  })
})

describe('Homebrewery', () => {
  const v3 = `{{monster,frame
## Goblin
*Small humanoid (goblinoid), neutral evil*
___
**Armor Class** :: 15 (leather armor, shield)
**Hit Points** :: 7 (2d6)
**Speed** :: 30 ft.
___
|STR|DEX|CON|INT|WIS|CHA|
|:---:|:---:|:---:|:---:|:---:|:---:|
|8 (-1)|14 (+2)|10 (+0)|10 (+0)|8 (-1)|8 (-1)|
___
**Skills** :: Stealth +6
**Senses** :: darkvision 60 ft., passive Perception 9
**Languages** :: Common, Goblin
**Challenge** :: 1/4 (50 XP)
___
***Nimble Escape.*** The goblin can take the Disengage or Hide action as a bonus action on each of its turns.
### Actions
***Scimitar.*** *Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 5 (1d6 + 2) slashing damage.
}}`

  it('reads a stat block through the offline analyzer', () => {
    expect(looksLikeHomebrewery(v3)).toBe(true)
    expect(looksLikeHomebrewery('# Just notes\n\nNothing here.')).toBe(false)
    const { bundle } = analyzeDocument(textToBlocks(homebreweryToText(v3)), 'brew')
    const g = bundle.creatures.find((c) => c.name === 'Goblin')!
    expect(g.stats).toMatchObject({ size: 'Small', ac: 15, hp: 7, cr: '1/4' })
    expect(g.stats!.abilities.dex).toBe(14)
    expect(g.stats!.traits[0]!.name).toBe('Nimble Escape')
    expect(g.stats!.actions[0]!.name).toBe('Scimitar')
  })
})

describe('htmlToText hardening', () => {
  it('leaves no tags and decodes entities once', () => {
    expect(htmlToText('<scr<script>ipt>alert(1)</script>')).not.toMatch(/[<>]/)
    expect(htmlToText('a &amp;lt; b')).toBe('a &lt; b')
    expect(htmlToText('1 &lt; 2')).toBe('1 < 2')
  })
})
