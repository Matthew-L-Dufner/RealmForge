/**
 * Words that name a kind of entry: folder names in a notes vault ("NPCs", "Magic Items"), front matter types and
 * group headings in a document ("Bestiary", "Locations"). Pure, shared by the notes and document importers.
 */
export type HomebrewKind = 'spell' | 'class' | 'subclass' | 'species' | 'feat'
export type NoteKind = 'location' | 'faction' | 'lore' | 'shop' | 'item' | 'npc' | 'monster' | 'quest' | 'rules' | HomebrewKind

const KIND_WORDS: [RegExp, NoteKind][] = [
  [/^(npcs?|characters?|people|persons?|cast|nonplayer.*|non-player.*)$/, 'npc'],
  [/^(monsters?|bestiary|creatures?|enemies|foes|stat ?blocks?)$/, 'monster'],
  [/^(quests?|adventures?|missions?|hooks?|plot ?hooks?|jobs?)$/, 'quest'],
  [/^(locations?|places?|regions?|settlements?|cities|city|towns?|villages?|dungeons?|geography|map ?notes?|areas?|realms?)$/, 'location'],
  [/^(factions?|organi[sz]ations?|guilds?|groups?|religions?|deities|gods|churches|cults?|houses?)$/, 'faction'],
  [/^(shops?|stores?|merchants?|markets?|taverns?|inns?)$/, 'shop'],
  [/^(items?|magic ?items?|artifacts?|artefacts?|treasures?|equipment|loot|gear|weapons?|armou?r)$/, 'item'],
  [/^(lore|history|notes?|sessions?|session ?notes?|journal|timeline|events?|legends?|myths?|world)$/, 'lore'],
  [/^((?:homebrew |custom )?(?:spells?|spellbook|cantrips?))$/, 'spell'],
  [/^((?:homebrew |custom )?(?:subclass(?:es)?|archetypes?))$/, 'subclass'],
  [/^((?:homebrew |custom )?(?:class(?:es)?))$/, 'class'],
  [/^((?:homebrew |custom )?(?:species|races?|ancestr(?:y|ies)|lineages?|heritages?|peoples))$/, 'species'],
  [/^((?:homebrew |custom )?(?:feats?))$/, 'feat'],
  [/^(rules?|house ?rules?|homebrew( rules?)?|mechanics|variant rules?|table rules?|custom rules?)$/, 'rules']
]

export function kindOfWord(word: string): NoteKind | null {
  const w = word.toLowerCase().replace(/^#/, '').replace(/[_-]+/g, ' ').replace(/^\d+[\s.)-]*/, '').trim()
  for (const [re, kind] of KIND_WORDS) if (re.test(w)) return kind
  return null
}
