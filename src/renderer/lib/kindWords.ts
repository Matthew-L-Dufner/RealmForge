/**
 * Words that name a kind of entry: folder names in a notes vault ("NPCs", "Magic Items"), front matter types and
 * group headings in a document ("Bestiary", "Locations"). Pure, shared by the notes and document importers.
 */
export type HomebrewKind = 'spell' | 'class' | 'subclass' | 'species' | 'feat' | 'recipe'
export type NoteKind = 'location' | 'faction' | 'lore' | 'deity' | 'shop' | 'item' | 'npc' | 'monster' | 'quest' | 'rules' | HomebrewKind

const KIND_WORDS: [RegExp, NoteKind][] = [
  [/^(npcs?|characters?|people|persons?|cast|nonplayer.*|non-player.*)$/, 'npc'],
  [/^(monsters?|bestiary|creatures?|enemies|foes|stat ?blocks?)$/, 'monster'],
  [/^(quests?|adventures?|missions?|hooks?|plot ?hooks?|jobs?)$/, 'quest'],
  [/^(locations?|places?|regions?|settlements?|cities|city|towns?|villages?|dungeons?|geography|map ?notes?|areas?|realms?|planes?|landmarks?|buildings?)$/, 'location'],
  [/^(deit(?:y|ies)|gods?|goddess(?:es)?|the gods|pantheons?|divinities|divine beings?|saints?|demigods?|patrons?)$/, 'deity'],
  [
    /^(factions?|organi[sz]ations?|guilds?|groups?|religions?|religious (?:orders?|organi[sz]ations?)|churches|faiths?|temples|priesthoods?|cults?|houses?|noble houses?|dynast(?:y|ies)|orders?|knightly orders?|knighthoods?|gangs?|syndicates?|criminal organi[sz]ations?|secret societ(?:y|ies)|mercenar(?:y|ies)|mercenary companies|tribes?|clans?|governments?)$/,
    'faction'
  ],
  [/^(shops?|stores?|merchants?|markets?|taverns?|inns?)$/, 'shop'],
  [/^(items?|magic ?items?|artifacts?|artefacts?|treasures?|equipment|loot|gear|weapons?|armou?r)$/, 'item'],
  [/^(lore|history|notes?|sessions?|session ?notes?|journal|timeline|events?|legends?|myths?|world)$/, 'lore'],
  [/^((?:homebrew |custom )?(?:spells?|spellbook|cantrips?))$/, 'spell'],
  [/^((?:homebrew |custom )?(?:subclass(?:es)?|archetypes?))$/, 'subclass'],
  [/^((?:homebrew |custom )?(?:class(?:es)?))$/, 'class'],
  [/^((?:homebrew |custom )?(?:species|races?|ancestr(?:y|ies)|lineages?|heritages?|peoples))$/, 'species'],
  [/^((?:homebrew |custom )?(?:feats?))$/, 'feat'],
  [/^((?:crafting )?(?:recipes?|schematics?|blueprints?|formulae|formulas?|patterns?)|crafting)$/, 'recipe'],
  [/^(rules?|house ?rules?|homebrew( rules?)?|mechanics|variant rules?|table rules?|custom rules?)$/, 'rules']
]

const clean = (word: string) => word.toLowerCase().replace(/^#/, '').replace(/[_-]+/g, ' ').replace(/^\d+[\s.)-]*/, '').trim()

export function kindOfWord(word: string): NoteKind | null {
  const w = clean(word)
  for (const [re, kind] of KIND_WORDS) if (re.test(w)) return kind
  return null
}

/** Words that also say which kind of place, group, deity or lore: "Religions" → a religious organization. */
const FIELD_WORDS: [RegExp, NoteKind, Record<string, string>][] = [
  [/^(religions?|religious (?:orders?|organi[sz]ations?)|churches|faiths?|temples|priesthoods?)$/, 'faction', { kind: 'Religious organization' }],
  [/^guilds?$/, 'faction', { kind: 'Guild' }],
  [/^(houses?|noble houses?|dynast(?:y|ies))$/, 'faction', { kind: 'Noble house' }],
  [/^cults?$/, 'faction', { kind: 'Cult' }],
  [/^(knightly orders?|knighthoods?)$/, 'faction', { kind: 'Knightly order' }],
  [/^(gangs?|syndicates?|criminal organi[sz]ations?)$/, 'faction', { kind: 'Criminal organization' }],
  [/^secret societ(?:y|ies)$/, 'faction', { kind: 'Secret society' }],
  [/^(mercenar(?:y|ies)|mercenary companies)$/, 'faction', { kind: 'Mercenary company' }],
  [/^(tribes?|clans?)$/, 'faction', { kind: 'Tribe or clan' }],
  [/^governments?$/, 'faction', { kind: 'Government' }],
  [/^(regions?|realms?)$/, 'location', { kind: 'Region' }],
  [/^(cities|city)$/, 'location', { kind: 'City' }],
  [/^towns?$/, 'location', { kind: 'Town' }],
  [/^villages?$/, 'location', { kind: 'Village' }],
  [/^dungeons?$/, 'location', { kind: 'Dungeon' }],
  [/^planes?$/, 'location', { kind: 'Plane' }],
  [/^landmarks?$/, 'location', { kind: 'Landmark' }],
  [/^buildings?$/, 'location', { kind: 'Building' }],
  [/^saints?$/, 'deity', { rank: 'Saint' }],
  [/^demigods?$/, 'deity', { rank: 'Demigod' }],
  [/^patrons?$/, 'deity', { rank: 'Patron' }],
  [/^history$/, 'lore', { category: 'History' }],
  [/^(legends?|myths?)$/, 'lore', { category: 'Legend' }]
]

/** The page fields a folder, tag or group heading word gives an entry of `kind` (none when the word names another kind). */
export function fieldsOfWord(word: string, kind: NoteKind): Record<string, string> {
  const w = clean(word)
  for (const [re, k, fields] of FIELD_WORDS) if (k === kind && re.test(w)) return { ...fields }
  return {}
}
