/**
 * DM quick reference for 3.5e campaigns: short summaries of the System Reference Document 3.5.
 *
 * Open Game Content: the text of this file is derived from the SRD 3.5 and is Open Game Content
 * under the Open Game License v1.0a (see data/SRD-NOTICE.md and data/OGL-1.0a.txt).
 * Pure data + search so it can be unit-tested.
 */
import type { RuleSection } from './rulesReference'

const ABILITY = { Str: 'Str', Dex: 'Dex', Con: 'Con', Int: 'Int', Wis: 'Wis', Cha: 'Cha' } as const

/** The SRD 3.5 skill list: key ability, trained only, armor check penalty. */
export const SKILLS_35: { name: string; ability: keyof typeof ABILITY | 'None'; trainedOnly?: boolean; armorCheck?: boolean }[] = [
  { name: 'Appraise', ability: 'Int' },
  { name: 'Balance', ability: 'Dex', armorCheck: true },
  { name: 'Bluff', ability: 'Cha' },
  { name: 'Climb', ability: 'Str', armorCheck: true },
  { name: 'Concentration', ability: 'Con' },
  { name: 'Craft', ability: 'Int' },
  { name: 'Decipher Script', ability: 'Int', trainedOnly: true },
  { name: 'Diplomacy', ability: 'Cha' },
  { name: 'Disable Device', ability: 'Int', trainedOnly: true },
  { name: 'Disguise', ability: 'Cha' },
  { name: 'Escape Artist', ability: 'Dex', armorCheck: true },
  { name: 'Forgery', ability: 'Int' },
  { name: 'Gather Information', ability: 'Cha' },
  { name: 'Handle Animal', ability: 'Cha', trainedOnly: true },
  { name: 'Heal', ability: 'Wis' },
  { name: 'Hide', ability: 'Dex', armorCheck: true },
  { name: 'Intimidate', ability: 'Cha' },
  { name: 'Jump', ability: 'Str', armorCheck: true },
  { name: 'Knowledge', ability: 'Int', trainedOnly: true },
  { name: 'Listen', ability: 'Wis' },
  { name: 'Move Silently', ability: 'Dex', armorCheck: true },
  { name: 'Open Lock', ability: 'Dex', trainedOnly: true },
  { name: 'Perform', ability: 'Cha' },
  { name: 'Profession', ability: 'Wis', trainedOnly: true },
  { name: 'Ride', ability: 'Dex' },
  { name: 'Search', ability: 'Int' },
  { name: 'Sense Motive', ability: 'Wis' },
  { name: 'Sleight of Hand', ability: 'Dex', trainedOnly: true, armorCheck: true },
  { name: 'Speak Language', ability: 'None', trainedOnly: true },
  { name: 'Spellcraft', ability: 'Int', trainedOnly: true },
  { name: 'Spot', ability: 'Wis' },
  { name: 'Survival', ability: 'Wis' },
  { name: 'Swim', ability: 'Str', armorCheck: true },
  { name: 'Tumble', ability: 'Dex', trainedOnly: true, armorCheck: true },
  { name: 'Use Magic Device', ability: 'Cha', trainedOnly: true },
  { name: 'Use Rope', ability: 'Dex' }
]

function skillText(s: (typeof SKILLS_35)[number]): string {
  const parts = [s.ability === 'None' ? 'No key ability' : `Key ability ${s.ability}`]
  if (s.trainedOnly) parts.push('trained only')
  if (s.armorCheck) parts.push(s.name === 'Swim' ? 'double armor check penalty' : 'armor check penalty')
  return `${parts.join(' · ')}.`
}

export const RULE_SECTIONS_35: RuleSection[] = [
  {
    id: 'conditions',
    title: 'Conditions',
    entries: [
      { name: 'Ability damaged', text: 'Lost ability points return at 1 per day. Str 0: helpless. Dex 0: paralyzed. Con 0: dead. Int, Wis or Cha 0: unconscious.' },
      { name: 'Ability drained', text: 'Permanent loss; only magic restores it. Same effects at 0 as ability damage.' },
      {
        name: 'Blinded',
        text: '–2 AC and loses Dex bonus to AC, moves at half speed, –4 on Search and most Str- and Dex-based skill checks. Checks that need sight fail. All opponents have total concealment (50% miss chance) against it.'
      },
      {
        name: 'Confused',
        text: 'Roll d% each turn: 01–10 attack the caster, 11–20 act normally, 21–50 babble, 51–70 flee from the caster, 71–100 attack the nearest creature. Attacks back anyone who attacks it.'
      },
      { name: 'Cowering', text: 'Frozen in fear, takes no actions. –2 AC and loses Dex bonus to AC.' },
      { name: 'Dazed', text: 'Can take no actions, but has no penalty to AC. Usually lasts 1 round.' },
      { name: 'Dazzled', text: '–1 on attack rolls, Search and Spot checks.' },
      { name: 'Dead', text: 'Hit points at –10 or lower, Con 0, or killed outright. Only magic brings it back.' },
      { name: 'Deafened', text: '–4 on initiative, fails Listen checks, 20% spell failure for spells with verbal components.' },
      {
        name: 'Disabled',
        text: 'At 0 hp (or stable and conscious below 0). One move or standard action per round, half speed. A standard action (or other strenuous action) deals 1 damage afterwards.'
      },
      { name: 'Dying', text: 'At –1 to –9 hp: unconscious, no actions. Each round 10% chance to become stable, otherwise loses 1 hp. Dead at –10.' },
      {
        name: 'Energy drained',
        text: 'Each negative level: –1 on attack rolls, saves, skill and ability checks, –5 hp, –1 effective level; casters lose a spell or slot of their highest level. As many negative levels as Hit Dice: dead.'
      },
      {
        name: 'Entangled',
        text: 'Half speed, can’t run or charge, –2 on attack rolls, –4 Dex. Casting needs a Concentration check (DC 15 + spell level).'
      },
      { name: 'Exhausted', text: 'Half speed, –6 Str and Dex. After 1 hour of complete rest it becomes fatigued.' },
      {
        name: 'Fascinated',
        text: 'Stands or sits quietly, taking no actions. –4 on reactive skill checks (Listen, Spot). A potential threat allows a new save; an obvious threat breaks the effect. An ally can shake it free as a standard action.'
      },
      { name: 'Fatigued', text: 'Can’t run or charge, –2 Str and Dex. Anything that would cause fatigue makes it exhausted. 8 hours of complete rest removes it.' },
      { name: 'Flat-footed', text: 'Hasn’t acted yet this combat: loses Dex bonus to AC and can’t make attacks of opportunity.' },
      { name: 'Frightened', text: 'Flees from the source of fear if it can; –2 on attack rolls, saves, skill and ability checks.' },
      { name: 'Grappling', text: 'Limited actions, threatens no squares, loses Dex bonus to AC against opponents it isn’t grappling.' },
      {
        name: 'Helpless',
        text: 'Paralyzed, held, bound, asleep or unconscious. Treated as Dex 0 (–5). Melee attacks against it get +4. Can be killed with a coup de grace.'
      },
      { name: 'Incorporeal', text: 'Harmed only by other incorporeal creatures, +1 or better magic weapons, spells, spell-like or supernatural effects.' },
      { name: 'Invisible', text: '+2 on attack rolls against sighted opponents, ignores their Dex bonus to AC. Has total concealment.' },
      { name: 'Nauseated', text: 'Can’t attack, cast spells, concentrate or do anything needing attention. Only a single move action per turn.' },
      {
        name: 'Panicked',
        text: 'Drops what it holds and flees at top speed on a random path; –2 on saves, skill and ability checks. Cowers if cornered.'
      },
      { name: 'Paralyzed', text: 'Can’t move or act; effective Str and Dex 0 and helpless, but can take purely mental actions. Flying creatures fall.' },
      { name: 'Petrified', text: 'Turned to stone; considered unconscious.' },
      { name: 'Pinned', text: 'Held immobile (but not helpless) in a grapple. –4 AC against melee and loses Dex bonus to AC.' },
      {
        name: 'Prone',
        text: 'On the ground. –4 on melee attack rolls, can’t use ranged weapons except crossbows. +4 AC against ranged, –4 AC against melee. Standing up is a move action that provokes.'
      },
      { name: 'Shaken', text: '–2 on attack rolls, saves, skill and ability checks.' },
      { name: 'Sickened', text: '–2 on attack rolls, weapon damage rolls, saves, skill and ability checks.' },
      { name: 'Stable', text: 'No longer dying but still unconscious at negative hp. Each hour 10% chance to wake up (then disabled), otherwise loses 1 hp.' },
      { name: 'Staggered', text: 'Only a single move or standard action per round. Happens when nonlethal damage equals current hp.' },
      {
        name: 'Stunned',
        text: 'Drops everything held, can’t take actions, –2 AC and loses Dex bonus to AC.'
      },
      { name: 'Turned', text: 'Undead affected by a turning check flee for 10 rounds (1 minute); cower if they can’t flee.' },
      { name: 'Unconscious', text: 'Knocked out and helpless. Happens at –1 to –9 hp, or when nonlethal damage exceeds current hp.' }
    ]
  },
  {
    id: 'actions',
    title: 'Actions',
    entries: [
      { name: 'The round', text: 'A round is 6 seconds. Each turn: a standard action and a move action, or two move actions, or one full-round action; plus free actions and one 5-foot step.' },
      { name: 'Standard actions', text: 'Attack (single), cast a spell (1 standard action), activate a magic item, use a special ability, total defense (+4 dodge AC), aid another, start/complete a full-round action.' },
      { name: 'Move actions', text: 'Move your speed, draw or sheathe a weapon, ready or loose a shield, pick up or retrieve a stored item, open a door, stand up (provokes), mount or dismount, direct a spell.' },
      { name: 'Full-round actions', text: 'Full attack (iterative attacks, a 5-foot step allowed), cast a 1-round spell, charge, run (×4 speed, ×3 in heavy armor; lose Dex bonus to AC), withdraw (double move; the first square doesn’t provoke), coup de grace.' },
      { name: 'Free actions', text: 'Drop an item, drop prone, speak, cease concentrating on a spell, cast a quickened spell (one per round).' },
      { name: '5-foot step', text: 'Once per round, if you move no other distance. Doesn’t provoke attacks of opportunity. Not in difficult terrain or darkness you can’t see through.' },
      { name: 'Delay', text: 'Take no action now and act later in the round; your initiative becomes the count at which you act.' },
      { name: 'Ready', text: 'Standard action: prepare a standard, move or free action for a trigger before your next turn. Your initiative moves to just before the triggering action.' },
      { name: 'Initiative', text: '1d20 + Dex modifier (+4 with Improved Initiative). Ties: higher modifier goes first. Flat-footed until you first act.' },
      { name: 'Surprise round', text: 'Only creatures aware of their opponents act, taking one standard or move action each. Unaware combatants are flat-footed.' }
    ]
  },
  {
    id: 'combat',
    title: 'Combat',
    entries: [
      { name: 'Attack roll', text: '1d20 + base attack bonus + Str modifier (melee) or Dex modifier (ranged) + size modifier. Natural 20 always hits (threatens a critical), natural 1 always misses.' },
      { name: 'Critical hits', text: 'A roll in the threat range threatens a critical: roll again to confirm against the same AC. On a confirmed critical, multiply the damage (extra dice such as sneak attack aren’t multiplied).' },
      { name: 'Iterative attacks', text: 'With a full attack, a base attack bonus of +6, +11 and +16 gives a second, third and fourth attack, each at –5 from the previous one.' },
      { name: 'Armor Class', text: '10 + armor + shield + Dex modifier + size modifier + natural armor + deflection + other bonuses. Touch AC ignores armor, shield and natural armor. Flat-footed AC drops the Dex bonus.' },
      {
        name: 'Attacks of opportunity',
        text: 'One per round (more with Combat Reflexes) when an opponent leaves a threatened square, casts a spell, makes a ranged attack, or uses most other distracting actions in a square you threaten. Moving out of the first square of a withdraw or a 5-foot step doesn’t provoke.'
      },
      { name: 'Cover', text: '+4 AC and +2 on Reflex saves. Improved cover doubles that. No attacks of opportunity against a target with cover. Soft cover (creatures) gives +4 AC against ranged only.' },
      { name: 'Concealment', text: '20% miss chance. Total concealment: 50% miss chance, you must guess the square, no attacks of opportunity.' },
      { name: 'Flanking', text: '+2 on melee attacks when an ally threatens the opponent from the opposite side. Rogues sneak attack flanked opponents.' },
      { name: 'Higher ground', text: '+1 on melee attack rolls.' },
      { name: 'Charge', text: 'Full-round action: move up to double speed in a straight line (at least 10 ft, clear path), +2 on the attack roll, –2 AC until your next turn.' },
      { name: 'Aid another', text: 'Standard action: attack roll against AC 10; your ally gets +2 on its next attack against that opponent or +2 AC against its next attack.' },
      { name: 'Grapple', text: 'Grapple check: 1d20 + base attack bonus + Str modifier + special size modifier (–16 Fine … 0 Medium … +16 Colossal). Start: touch attack (provokes), then opposed grapple checks. Pinned for 1 round on a won check.' },
      { name: 'Trip', text: 'Melee touch attack (provokes unless Improved Trip), then opposed Str check (Str or Dex for the defender), +4 per size larger, +4 for extra legs or stability. Loser can try to trip you back.' },
      { name: 'Bull rush', text: 'Move into the defender’s space (provokes), opposed Str checks (+4 per size category larger than Medium, +2 charging). Win: push back 5 ft plus 5 ft per 5 points beaten.' },
      { name: 'Disarm', text: 'Melee attack (provokes unless Improved Disarm), then opposed attack rolls (+4 two-handed weapon, –4 light weapon, +4 per size larger). If you fail, the defender can try to disarm you.' },
      { name: 'Sunder', text: 'Attack an opponent’s held weapon or shield (provokes unless Improved Sunder) with opposed attack rolls, then deal damage to the object (hardness applies).' },
      { name: 'Overrun', text: 'Standard action during a move: the defender may avoid you; otherwise opposed Str checks (Str or Dex), +4 per size larger. Win: defender knocked prone.' },
      { name: 'Feint', text: 'Standard action (move action with Improved Feint): Bluff against Sense Motive (+ base attack bonus). Success: target loses its Dex bonus to AC against your next melee attack.' },
      { name: 'Two-weapon fighting', text: 'Primary / off hand: –6 / –10. Light off-hand weapon: –4 / –8. Two-Weapon Fighting feat: –4 / –8, or –2 / –2 with a light off-hand weapon.' },
      { name: 'Coup de grace', text: 'Full-round action against a helpless foe (provokes): automatic critical hit; survivors make a Fort save (DC 10 + damage) or die.' }
    ]
  },
  {
    id: 'modifiers',
    title: 'Attack and AC modifiers',
    entries: [
      { name: 'Attacker is…', text: 'Dazzled –1 · Entangled –2 · Flanking +2 (melee) · Invisible +2 (defender loses Dex bonus) · On higher ground +1 (melee) · Prone –4 (melee; ranged only with a crossbow) · Shaken or frightened –2 · Squeezing –4.' },
      { name: 'Defender is…', text: 'Behind cover +4 · Blinded –2 · Cowering –2 · Flat-footed 0 (no Dex) · Grappling 0 (no Dex) · Helpless –4 melee / 0 ranged (Dex 0) · Kneeling or sitting –2 melee / +2 ranged · Pinned –4 melee / 0 ranged · Prone –4 melee / +4 ranged · Squeezing –4 · Stunned –2 (no Dex).' },
      { name: 'Size modifier', text: 'Attack and AC: Fine +8 · Diminutive +4 · Tiny +2 · Small +1 · Medium 0 · Large –1 · Huge –2 · Gargantuan –4 · Colossal –8. Grapple: Fine –16 · Diminutive –12 · Tiny –8 · Small –4 · Medium 0 · Large +4 · Huge +8 · Gargantuan +12 · Colossal +16.' },
      { name: 'Circumstance', text: 'Favorable conditions: +2 bonus (or –2 to the DC). Unfavorable: –2 penalty (or +2 to the DC).' }
    ]
  },
  {
    id: 'injury',
    title: 'Injury and healing',
    entries: [
      { name: '0 hp', text: 'Disabled: one move or standard action per round, half speed; a standard action deals 1 damage afterwards.' },
      { name: '–1 to –9 hp', text: 'Dying: unconscious, loses 1 hp each round unless stabilized (10% each round). DC 15 Heal check or any healing stabilizes.' },
      { name: '–10 hp', text: 'Dead.' },
      { name: 'Massive damage', text: 'A single attack dealing 50 damage or more (not nonlethal): Fort save DC 15 or die.' },
      { name: 'Natural healing', text: 'A night’s rest: 1 hp per character level and 1 point to each damaged ability. Full bed rest for a day: twice that.' },
      { name: 'Nonlethal damage', text: 'When it equals current hp: staggered. When it exceeds current hp: unconscious. Heals 1 hp per character level per hour.' },
      { name: 'Temporary hit points', text: 'Lost first; they don’t stack with themselves, and disappear when the effect ends.' }
    ]
  },
  {
    id: 'saves-spells',
    title: 'Saves and spells',
    entries: [
      { name: 'Saving throws', text: '1d20 + base save + ability modifier: Fortitude (Con), Reflex (Dex), Will (Wis). Natural 20 always succeeds, natural 1 always fails.' },
      { name: 'Save DC', text: '10 + spell level + the caster’s key ability modifier (Int for wizards, Wis for clerics and druids, Cha for sorcerers and bards).' },
      { name: 'Concentration: damage', text: 'Damaged while casting: Concentration check DC 10 + damage dealt + spell level. Continuous damage: DC 10 + half the last damage + spell level.' },
      { name: 'Concentration: defensive', text: 'Casting defensively avoids attacks of opportunity: DC 15 + spell level. Failure loses the spell.' },
      { name: 'Concentration: other', text: 'Entangled 15 · Grappling or pinned 20 · Vigorous motion 10 · Violent motion 15 · Distracting spell: its save DC. Add the spell level when casting.' },
      { name: 'Spell resistance', text: 'Caster level check (1d20 + caster level) must equal or beat the creature’s SR for the spell to affect it.' },
      { name: 'Damage reduction', text: 'DR X/type: ignore X damage from each weapon attack unless the weapon is of that type (magic, silver, cold iron, adamantine, good, evil…). DR X/— can’t be bypassed.' },
      { name: 'Energy resistance', text: 'Ignore that much damage of the energy type from each attack.' },
      { name: 'Turn undead', text: 'Standard action, 3 + Cha modifier times per day. Turning check 1d20 + Cha modifier sets the maximum HD (level –4 to level +4); turning damage 2d6 + level + Cha modifier HD of the nearest undead within 60 ft. Twice the undead’s HD in levels destroys them.' }
    ]
  },
  {
    id: 'skills',
    title: 'Skills',
    entries: [
      { name: 'Skill check', text: '1d20 + ranks + key ability modifier + other modifiers. A natural 20 or 1 isn’t an automatic success or failure.' },
      { name: 'Take 10', text: 'When not threatened or distracted, count the roll as 10.' },
      { name: 'Take 20', text: 'With plenty of time (20 times as long) and no penalty for failure, count the roll as 20.' },
      { name: 'Aid another (skills)', text: 'DC 10 check to give an ally +2 on the same skill check.' },
      { name: 'Synergy', text: '5 or more ranks in some skills give +2 on related ones (e.g. Bluff → Diplomacy, Intimidate, Sleight of Hand; Tumble → Balance, Jump).' },
      { name: 'Difficulty classes', text: 'Very easy 0 · Easy 5 · Average 10 · Tough 15 · Challenging 20 · Formidable 25 · Heroic 30 · Nearly impossible 40.' },
      { name: 'Opposed checks', text: 'Bluff vs Sense Motive · Disguise vs Spot · Hide vs Spot · Move Silently vs Listen · Sleight of Hand vs Spot · Use Rope vs Escape Artist · Forgery vs Forgery · Intimidate vs level check.' },
      ...SKILLS_35.map((s) => ({ name: s.name, text: skillText(s) }))
    ]
  },
  {
    id: 'movement',
    title: 'Movement and environment',
    entries: [
      { name: 'Diagonals', text: 'The first diagonal counts as 5 ft, the second as 10 ft, alternating.' },
      { name: 'Difficult terrain', text: 'Each square costs 2 squares of movement (diagonals 3). No running or charging across it.' },
      { name: 'Squeezing', text: 'Moving through a space at least half as wide as your own: each square costs double, –4 on attack rolls and –4 AC.' },
      { name: 'Falling', text: '1d6 per 10 ft fallen, up to 20d6. A deliberate jump: the first 1d6 is nonlethal; a DC 15 Jump or Tumble check avoids the first 10 ft and makes the next 10 ft nonlethal. Into water: the first 20 ft deal no damage, the next 20 ft nonlethal.' },
      { name: 'Light', text: 'Torch: bright 20 ft, shadowy 40 ft. Lantern (hooded): 30/60 ft. Sunrod: 30/60 ft. Shadowy illumination gives concealment.' },
      { name: 'Hustle and forced march', text: 'Hustle for 1 hour without harm; a second hour deals 1 nonlethal damage, doubling each further hour, and fatigues. Each hour of walking beyond 8: Con check DC 10 + 2 per extra hour or 1d6 nonlethal and fatigued.' },
      { name: 'Suffocation and drowning', text: 'Hold breath for 2 × Con rounds, then Con checks DC 10 (+1 each round). Failure: unconscious (0 hp), then dying, then dead.' }
    ]
  }
]

/** 3.5e sections whose entries match every word of the query; empty sections are dropped. */
export function searchRules35(query: string): RuleSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return RULE_SECTIONS_35.map((s) => ({
    ...s,
    entries: s.entries.filter((e) => {
      if (!words.length) return true
      const hay = `${s.title} ${e.name} ${e.text}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  })).filter((s) => s.entries.length > 0)
}
