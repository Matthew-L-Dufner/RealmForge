/**
 * DM quick reference: short summaries of SRD 5.1 (2014) and SRD 5.2 (2024) rules,
 * paraphrased from the System Reference Documents (CC-BY-4.0, see data/SRD-NOTICE.md).
 * Pure data + search so it can be unit-tested.
 */

export type RulesEdition = '2014' | '2024'

/** What the quick reference shows: one 5e edition, both, or the 3.5e reference (rulesReference35). */
export type QuickRefEdition = RulesEdition | 'both' | '3.5e'

export interface RuleEntry {
  name: string
  text: string
  /** Only applies to this edition; undefined = the same in both. */
  edition?: RulesEdition
}

export interface RuleSection {
  id: string
  title: string
  entries: RuleEntry[]
}

export const RULE_SECTIONS: RuleSection[] = [
  {
    id: 'conditions',
    title: 'Conditions',
    entries: [
      { name: 'Blinded', text: 'Can’t see; automatically fails checks that need sight. Attacks against it have advantage; its attacks have disadvantage.' },
      { name: 'Charmed', text: 'Can’t attack the charmer or target it with harmful abilities or magic. The charmer has advantage on ability checks to interact with it socially.' },
      { name: 'Deafened', text: 'Can’t hear; automatically fails checks that need hearing.' },
      { name: 'Frightened', text: 'Disadvantage on ability checks and attack rolls while the source of fear is in sight. Can’t willingly move closer to the source.' },
      {
        name: 'Grappled',
        text: 'Speed 0 and can’t benefit from bonuses to speed. Ends if the grappler is incapacitated or the target is moved out of reach. Escape: Athletics or Acrobatics check against the grappler’s Athletics.',
        edition: '2014'
      },
      {
        name: 'Grappled',
        text: 'Speed 0. Disadvantage on attacks against anyone but the grappler. The grappler can drag or carry it (each foot costs 1 extra foot). Escape: action, Athletics or Acrobatics check against DC 8 + grappler’s Str mod + PB.',
        edition: '2024'
      },
      { name: 'Incapacitated', text: 'Can’t take actions or reactions.', edition: '2014' },
      {
        name: 'Incapacitated',
        text: 'Can’t take actions, bonus actions or reactions, and can’t speak. Concentration ends. Disadvantage on initiative.',
        edition: '2024'
      },
      {
        name: 'Invisible',
        text: 'Can’t be seen without magic or a special sense; counts as heavily obscured for hiding. Attacks against it have disadvantage; its attacks have advantage.',
        edition: '2014'
      },
      {
        name: 'Invisible',
        text: 'Advantage on initiative. Unaffected by effects that need the target to be seen, unless the source can see it. Attacks against it have disadvantage; its attacks have advantage (not against creatures that can see it).',
        edition: '2024'
      },
      { name: 'Paralyzed', text: 'Incapacitated, can’t move or speak. Automatically fails Str and Dex saves. Attacks against it have advantage; hits from within 5 ft are critical hits.' },
      {
        name: 'Petrified',
        text: 'Turned to stone (weight ×10, stops aging). Incapacitated, can’t move or speak, unaware. Attacks against it have advantage; fails Str and Dex saves; resistance to all damage; immune to poison.'
      },
      { name: 'Poisoned', text: 'Disadvantage on attack rolls and ability checks.' },
      {
        name: 'Prone',
        text: 'Can only crawl unless it stands up (costs half its speed). Disadvantage on attack rolls. Attacks against it have advantage within 5 ft, otherwise disadvantage.'
      },
      { name: 'Restrained', text: 'Speed 0. Attacks against it have advantage; its attacks have disadvantage. Disadvantage on Dex saves.' },
      { name: 'Stunned', text: 'Incapacitated, can’t move, speaks only falteringly. Fails Str and Dex saves. Attacks against it have advantage.' },
      {
        name: 'Unconscious',
        text: 'Incapacitated, can’t move or speak, unaware. Drops what it holds and falls prone. Fails Str and Dex saves. Attacks against it have advantage; hits from within 5 ft are critical hits.'
      },
      {
        name: 'Exhaustion',
        text: 'Levels stack: 1 disadvantage on ability checks · 2 speed halved · 3 disadvantage on attacks and saves · 4 HP maximum halved · 5 speed 0 · 6 death. A long rest with food and drink removes 1 level.',
        edition: '2014'
      },
      {
        name: 'Exhaustion',
        text: 'Each level: −2 to every d20 test and −5 ft. speed. Level 6 is death. A long rest removes 1 level.',
        edition: '2024'
      }
    ]
  },
  {
    id: 'actions',
    title: 'Actions in combat',
    entries: [
      { name: 'Attack', text: 'Make one weapon or unarmed attack (more with Extra Attack). Grapple and Shove replace an attack.' },
      { name: 'Dash', text: 'Gain extra movement equal to your speed this turn.' },
      { name: 'Disengage', text: 'Your movement doesn’t provoke opportunity attacks this turn.' },
      { name: 'Dodge', text: 'Until your next turn, attacks against you have disadvantage if you can see the attacker, and you have advantage on Dex saves. Lost if incapacitated or your speed is 0.' },
      { name: 'Help', text: 'Give an ally advantage on their next ability check, or on their next attack against a creature within 5 ft of you.' },
      { name: 'Hide', text: 'Dex (Stealth) check, contested by the passive Perception of anyone who might notice you. You must be unseen and unheard to stay hidden.', edition: '2014' },
      {
        name: 'Hide',
        text: 'While heavily obscured or behind three-quarters or total cover, and out of sight of enemies: DC 15 Dex (Stealth). On a success you have the Invisible condition until you make noise, attack, cast a spell with a verbal component, or are found.',
        edition: '2024'
      },
      { name: 'Influence', text: 'Cha (Deception, Intimidation, Performance, Persuasion) or Wis (Animal Handling) check to change a creature’s attitude.', edition: '2024' },
      { name: 'Magic', text: 'Cast a spell with a casting time of an action, use a magic item, or use a magical feature.', edition: '2024' },
      { name: 'Cast a Spell', text: 'Cast a spell with a casting time of 1 action.', edition: '2014' },
      { name: 'Ready', text: 'Choose a trigger and an action (or move); when the trigger happens before your next turn, take it with your reaction. Readied spells need concentration.' },
      { name: 'Search', text: 'Look for something: Wis (Perception) or Int (Investigation).', edition: '2014' },
      { name: 'Search', text: 'Wis check: Insight, Medicine, Perception or Survival.', edition: '2024' },
      { name: 'Study', text: 'Int check: Arcana, History, Investigation, Nature or Religion.', edition: '2024' },
      { name: 'Use an Object', text: 'Interact with a second object, or one that needs an action.', edition: '2014' },
      { name: 'Utilize', text: 'Use a nonmagical object that needs an action.', edition: '2024' },
      { name: 'Opportunity attack', text: 'When a hostile creature you can see leaves your reach, use your reaction for one melee attack against it.' },
      {
        name: 'Grapple / Shove',
        text: 'Replaces one attack. Athletics check contested by the target’s Athletics or Acrobatics. Shove: knock prone or push 5 ft. Target at most one size larger.',
        edition: '2014'
      },
      {
        name: 'Grapple / Shove',
        text: 'Unarmed Strike option. Target makes a Str or Dex save (its choice) against DC 8 + your Str mod + PB. Shove: push 5 ft or knock prone. Target at most one size larger; you need a free hand to grapple.',
        edition: '2024'
      },
      { name: 'Two-weapon fighting', text: 'After attacking with a light melee weapon, attack with a different light weapon as a bonus action (no ability modifier to its damage unless negative).' }
    ]
  },
  {
    id: 'combat',
    title: 'Cover, death & concentration',
    entries: [
      { name: 'Half cover', text: '+2 AC and Dex saves (low wall, furniture, another creature).' },
      { name: 'Three-quarters cover', text: '+5 AC and Dex saves (portcullis, arrow slit, thick tree trunk).' },
      { name: 'Total cover', text: 'Can’t be targeted directly by attacks or spells.' },
      {
        name: 'Death saving throws',
        text: 'At 0 HP, roll a d20 at the start of each turn: 10+ success, 9 or less failure; three successes stabilise, three failures die. A 1 counts as two failures; a 20 regains 1 HP. Damage at 0 HP is a failure (a critical hit is two).'
      },
      { name: 'Massive damage', text: 'If damage reduces you to 0 HP and the remainder equals or exceeds your HP maximum, you die outright.' },
      { name: 'Stabilising', text: 'DC 10 Wis (Medicine) check as an action (or a healer’s kit). A stable creature regains 1 HP after 1d4 hours.' },
      {
        name: 'Concentration',
        text: 'Taking damage: Con save DC 10 or half the damage, whichever is higher (max DC 30 in 2024). Ends if you cast another concentration spell, are incapacitated or die.'
      },
      { name: 'Surprise', text: 'Surprised creatures can’t move or act on their first turn and can’t react until that turn ends.', edition: '2014' },
      { name: 'Surprise', text: 'Surprised creatures have disadvantage on initiative.', edition: '2024' },
      { name: 'Creature sizes', text: 'Tiny 2½ ft · Small 5 ft · Medium 5 ft · Large 10 ft · Huge 15 ft · Gargantuan 20 ft square.' }
    ]
  },
  {
    id: 'checks',
    title: 'Difficulty classes',
    entries: [
      { name: 'Typical DCs', text: 'Very easy 5 · Easy 10 · Medium 15 · Hard 20 · Very hard 25 · Nearly impossible 30.' },
      { name: 'Passive check', text: '10 + all modifiers that normally apply (+5 for advantage, −5 for disadvantage).' },
      { name: 'Group check', text: 'Everyone rolls; the group succeeds if at least half succeed.' }
    ]
  },
  {
    id: 'exploration',
    title: 'Travel & exploration',
    entries: [
      { name: 'Fast pace', text: '400 ft/minute · 4 miles/hour · 30 miles/day. −5 to passive Perception.', edition: '2014' },
      { name: 'Fast pace', text: '400 ft/minute · 4 miles/hour · 30 miles/day. Disadvantage on Perception and Survival checks.', edition: '2024' },
      { name: 'Normal pace', text: '300 ft/minute · 3 miles/hour · 24 miles/day.', edition: '2014' },
      { name: 'Normal pace', text: '300 ft/minute · 3 miles/hour · 24 miles/day. Disadvantage on Stealth checks.', edition: '2024' },
      { name: 'Slow pace', text: '200 ft/minute · 2 miles/hour · 18 miles/day. The group can move stealthily.', edition: '2014' },
      { name: 'Slow pace', text: '200 ft/minute · 2 miles/hour · 18 miles/day. Advantage on Perception and Survival checks.', edition: '2024' },
      {
        name: 'Forced march',
        text: 'Past 8 hours of travel in a day, each extra hour: Con save DC 10 + 1 per hour past 8, or gain 1 level of Exhaustion.'
      },
      { name: 'Difficult terrain', text: 'Every foot of movement costs 1 extra foot (half distance when travelling).' },
      {
        name: 'Short rest',
        text: 'At least 1 hour of light activity. Spend Hit Dice to heal: roll each, add Con mod.'
      },
      {
        name: 'Long rest',
        text: '8 hours (sleep at least 6). Regain all HP and half your Hit Dice. Once per 24 hours; needs at least 1 HP to start.',
        edition: '2014'
      },
      {
        name: 'Long rest',
        text: '8 hours (sleep at least 6). Regain all HP and all spent Hit Dice, and reduce Exhaustion by 1. Once per 16 hours.',
        edition: '2024'
      }
    ]
  },
  {
    id: 'vision',
    title: 'Light & vision',
    entries: [
      { name: 'Bright light', text: 'Normal vision.' },
      { name: 'Dim light', text: 'Lightly obscured: disadvantage on Perception checks that rely on sight.' },
      { name: 'Darkness', text: 'Heavily obscured: creatures are effectively Blinded when trying to see into it.' },
      { name: 'Darkvision', text: 'Within range, dim light counts as bright and darkness as dim (in shades of grey).' },
      { name: 'Blindsight', text: 'Perceive surroundings without sight within range.' },
      { name: 'Truesight', text: 'See in darkness, see invisible creatures, spot illusions and shapechangers, and see into the Ethereal Plane, within range.' },
      {
        name: 'Light sources',
        text: 'Candle 5 ft bright + 5 ft dim · Torch 20 + 20 · Lamp 15 + 30 · Hooded lantern 30 + 30 (5 ft dim when lowered) · Bullseye lantern 60-ft cone + 60.'
      }
    ]
  },
  {
    id: 'hazards',
    title: 'Hazards',
    entries: [
      { name: 'Falling', text: '1d6 bludgeoning per 10 ft fallen, up to 20d6; land prone unless you take no damage.' },
      {
        name: 'Suffocation',
        text: 'Hold breath for 1 + Con mod minutes (min 30 s). Then survive Con mod rounds (min 1), and drop to 0 HP at the start of the next turn.',
        edition: '2014'
      },
      {
        name: 'Suffocation',
        text: 'Hold breath for 1 + Con mod minutes (min 30 s). Out of breath: gain 1 Exhaustion level at the end of each turn; all of it goes once you can breathe.',
        edition: '2024'
      },
      { name: 'Jumping', text: 'Long jump: Str score in feet with a 10-ft run-up, half standing. High jump: 3 + Str mod feet with a run-up, half standing.' },
      {
        name: 'Improvised damage',
        text: '1d10 coals, falling bookcase, poison needle · 2d10 lightning strike, fire pit · 4d10 collapsing tunnel rubble, vat of acid · 10d10 crushing walls, whirling blades, wading through lava · 18d10 submerged in lava · 24d10 crushed by a god.'
      },
      {
        name: 'Trap damage by level',
        text: 'Setback / dangerous / deadly — levels 1–4: 1d10 / 2d10 / 4d10 · 5–10: 2d10 / 4d10 / 10d10 · 11–16: 4d10 / 10d10 / 18d10 · 17–20: 10d10 / 18d10 / 24d10. Save DC 10–11 / 12–15 / 16–20; attack +3–5 / +6–8 / +9–12.'
      }
    ]
  },
  {
    id: 'objects',
    title: 'Objects',
    entries: [
      { name: 'Object AC', text: 'Cloth, paper, rope 11 · Crystal, glass, ice 13 · Wood, bone 15 · Stone 17 · Iron, steel 19 · Mithral 21 · Adamantine 23.' },
      {
        name: 'Object HP',
        text: 'Fragile / resilient — Tiny (bottle, lock) 2 / 5 · Small (chest, lute) 3 / 10 · Medium (barrel, chandelier) 4 / 18 · Large (cart, window) 5 / 27.'
      },
      { name: 'Objects and damage', text: 'Objects are immune to poison and psychic damage. Big objects (walls, ships) are tracked per section.' }
    ]
  }
]

/** Entries of every section that match the query and edition filter; empty sections are dropped. */
export function searchRules(query: string, edition: RulesEdition | 'both' = 'both'): RuleSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return RULE_SECTIONS.map((s) => ({
    ...s,
    entries: s.entries.filter((e) => {
      if (edition !== 'both' && e.edition && e.edition !== edition) return false
      if (!words.length) return true
      const hay = `${s.title} ${e.name} ${e.text}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  })).filter((s) => s.entries.length > 0)
}
