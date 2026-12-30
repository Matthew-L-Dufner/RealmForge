/**
 * How Claude should write RealmForge bundles: the copy-paste prompt for Claude chat (maps,
 * NPCs, quests made in a conversation), the system prompt for the optional API analysis of
 * PDF/DOCX files, and the JSON schema that constrains the API's output.
 */
import { CRIT_MODES, defaultParams, ENCHANTMENT_EFFECTS, HOUSE_RULE_KINDS, HOUSE_RULE_META, INITIATIVE_GROUPINGS, REST_PRESETS } from './houseRules'
import { BUNDLE_EXTENSION } from './importBundle'
import { HOMEBREW_FIELD_KEYS } from './homebrew'
import { WIKI_TYPES } from './domain'

const CONVENTIONS = `Text fields named "content" or "notes" use light markdown:
- Blank lines separate paragraphs. "## Heading" / "### Heading" for headings.
- "- item" bullet lists, "1. item" numbered lists, **bold**, *italic*.
- "> text" is a boxed read-aloud passage for the players; ">! text" is a DM-only secret.
- [[Exact Name]] links to another entry by its exact name/title (any kind). Link generously: NPCs to their locations, quests to their givers and places.`

/** A kind's settings with lists cut to one example entry, so the prompts stay short and follow the catalogue. */
/** Example entries for list settings whose defaults rename nothing. */
const LIST_EXAMPLES: Partial<Record<(typeof HOUSE_RULE_KINDS)[number], Record<string, unknown>>> = {
  terms: { pairs: [{ from: '<standard name>', to: '<setting name>', matchCase: false }] },
  languages: { languages: [{ name: '<setting language>', family: '<group>', replaces: ['<standard language>'], notes: '<who speaks it>' }] }
}

function paramsExample(kind: (typeof HOUSE_RULE_KINDS)[number]): string {
  const p = { ...(defaultParams(kind) as unknown as Record<string, unknown>), ...LIST_EXAMPLES[kind] }
  const short = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Array.isArray(v) && v.length > 1 && typeof v[0] === 'object' ? [v[0]] : v]))
  return JSON.stringify(short)
}

/** The house rule kinds the app runs, each with its settings ("params"). */
export const HOUSE_RULE_SHAPES = [
  ...HOUSE_RULE_KINDS.map((k) => `- ${k} (${HOUSE_RULE_META[k].label}): ${paramsExample(k)}`),
  `Enchantment "effect" is one of ${ENCHANTMENT_EFFECTS.join(', ')}; scaling "legacy35" is "unified" or "every3"; naturalArmor "maxDex" null means uncapped.`,
  `professions: "ranks" are cumulative XP thresholds from rank 0 (XP 0) with a "bonus" each and "gate": true where a rank also needs a breakthrough; "gear" tiers have a "bonus" and the lowest "minRank"; "bookStart" null or { "penalty", "fieldHours" }; "unfamiliarBelow", "mentorCap" and study "capRank" null mean never. gathering: "tiers" have a search "dc", "pointsPerUnit" (used when "yield" is "points": units = gather total ÷ points), "minutesPerUnit" and "xpPerUnit"; "yield" "margin" gives 1 unit on a success and 1 more per "marginStep" over the DC; "outOfArea" lists DC penalties; "escalation" is +DC per earlier find in the same "escalationArea" ("cell" or "zone") until "respawnDays" (null = never); "pace" lists searches per day by travel pace; crits.nat20Tier is a tier id, nat20Gather { "units", "minutes" or null, "tiers": [] = every tier }, double20 { "units", "minutes" } or null. crafting: a project takes a recipe's work blocks of "blockMinutes" each ("workDayHours" of them per work day), times the "tierBlocks" multiplier of its material tier (a gathering tier id; "roundUp" or to the nearest); the check's DC is the recipe's, else the tier's DC ("dcFrom" "tier") or "baseDc" ("fixed"), plus the "complexity" level's "dc"; XP is "xpPerBlock" per block worked plus "successXp" on success; a failure gives back "failReturnPct" % of the materials; crits.reroll { "maxDc", "minutes" } lets a natural 1 on a check up to that DC be re-rolled once for more work (null = never), "nat1Ruins" loses the materials, "nat20Halves" halves the blocks; salvage "mundane"/"magic" are [min, max] percents of the materials kept and "blocks" the work.`,
  `critDamage "mode" is one of ${CRIT_MODES.join(', ')}; initiative "grouping" is one of ${INITIATIVE_GROUPINGS.join(', ')}; monsterHp and levelUpHp "mode" is average, rolled or max; flanking "mode" is advantage or bonus; resting "preset" is one of ${REST_PRESETS.join(', ')} (minutes used only for custom); levelling "mode" is xp or milestone and "split" even or full; encumbrance "mode" is standard or variant; exhaustion "mode" is "2014" or "2024"; concentration "max" null means no cap; tempHp "cap" null means temp HP stack without a cap; critHealing "threshold" is the natural d20 roll (2–20) that doubles healing (times "multiplier"); abilityMax "pcMax" (player characters) and "absoluteMax" (any creature) are numbers, null = no maximum ({"pcMax": null, "absoluteMax": null} for ability scores without a cap).`
].join('\n')

const ENTRY_SHAPES = `{
  "format": "realmforge", "version": 1, "name": "<adventure or set name>",
  "wiki": [ {
    "title": "...", "type": "location" | "faction" | "lore" | "deity" | "shop" | "item" | "spell" | "class" | "subclass" | "species" | "feat" | "recipe",
    "parent": "<title of the containing page, e.g. the town a tavern is in> or null",
    "fields": { /* optional, by type:
       location: kind (Region|City|Town|Village|Dungeon|Wilderness|Landmark|Building|Plane), region, population, ruler
       faction:  kind (Religious organization|Guild|Noble house|Government|Military order|Knightly order|Arcane order|Criminal organization|Secret society|Cult|Mercenary company|Merchant company|Adventuring company|Tribe or clan), leader, headquarters, alignment, goals
       lore:     category (History|Religion|Legend|Culture|Magic|Prophecy), era
       deity:    epithet (e.g. "The Lady of Tides"), rank (Greater deity|Lesser deity|Demigod|Saint|Primordial|Patron), alignment, domains, symbol (holy symbol), pantheon, realm, worshippers
       shop:     owner, location, prices (Cheap (×0.8)|Standard|Expensive (×1.5))
       item:     itemType (Armor|Potion|Ring|Rod|Scroll|Staff|Wand|Weapon|Wondrous Item), rarity (Common|Uncommon|Rare|Very Rare|Legendary|Artifact), attunement, value
       homebrew (the world's own rules content; the description goes in "content"):
       spell:    level ("Cantrip" or 1–9), school, castingTime, range, components, duration, concentration ("yes"), ritual ("yes"), classes, damage (types, e.g. "fire, radiant"), save
       class:    hitDie ("d8"), caster (Full caster|Half caster|Half caster (rounded up)|Third caster|Pact magic|None), spellAbility, primaryAbility, saves, armor, weapons, skills
       subclass: className (the class it belongs to), gainedAt (level), caster (for a subclass that gives a non-caster class spells, e.g. "Third caster")
       species:  size, speed, creatureType, darkvision, languages, abilityScores
       feat:     category, prerequisite, abilityIncrease, repeatable ("yes")
       recipe:   profession, materials ("2 iron ingot, 1 leather strip"; "1-2" ranges and "or" alternatives allowed), blocks (work blocks: "4", "2-6",
                 "3 hours", "2 work days", or per material tier "Common 2, Rare 4"), dc (a number is the check's DC; "+2" adds to it; per tier allowed),
                 complexity (a complexity level of the crafting rule), result ("2 iron ingot"; default 1 of the recipe), makes (items it covers, e.g.
                 "Longsword, Dagger"), tier (a material tier), rank (minimum profession rank) */ },
    "tags": ["..."],
    "content": "<markdown>",
    "inventory": [ { "name": "Rope (50 ft)", "price": "1 gp", "qty": "", "notes": "" } ]   // shops only
  } ],
  "creatures": [ {
    "name": "...", "kind": "npc" | "monster",
    "roleplay": { "role": "", "species": "", "status": "alive|dead|missing|unknown", "appearance": "", "personality": "",
                  "voice": "", "ideals": "", "bonds": "", "flaws": "", "motivation": "", "secrets": "" },
    "stats": null | {
      "size": "Medium", "type": "humanoid (elf)", "alignment": "neutral good",
      "ac": 15, "acNote": "leather armor", "hp": 27, "hpFormula": "5d8 + 5", "speed": "30 ft.",
      "abilities": { "str": 10, "dex": 14, "con": 12, "int": 10, "wis": 13, "cha": 11 },
      "saves": { "dex": 4 },                     // proficient saves only
      "skills": "Perception +3, Stealth +4", "vulnerabilities": "", "resistances": "", "immunities": "", "conditionImmunities": "",
      "senses": "darkvision 60 ft., passive Perception 13", "languages": "Common, Elvish", "cr": "1/2",
      "traits": [ { "name": "Keen Senses", "desc": "..." } ],
      "actions": [ { "name": "Multiattack", "desc": "..." }, { "name": "Shortsword", "desc": "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage." } ],
      "bonusActions": [], "reactions": [], "legendaryActions": [], "legendaryCount": 3,
      "d35": {                                   // 3.5e stat blocks only (omit for 5e); special abilities go in "traits"
        "init": 2, "touch": 12, "flatFooted": 14, "baseAttack": "+4", "grapple": "+6",
        "attack": "Claw +6 melee (1d4+2)", "fullAttack": "2 claws +6 melee (1d4+2) and bite +4 melee (1d6+1)",
        "space": "5 ft.", "reach": "5 ft.", "specialAttacks": "", "specialQualities": "Darkvision 60 ft.",
        "fort": 5, "ref": 6, "will": 4,          // null = no save
        "feats": "Multiattack", "environment": "Any", "organization": "Solitary", "treasure": "Standard",
        "advancement": "5–6 HD (Medium)", "levelAdjustment": "—", "nonabilities": ["con"], "description": ""
      }
    },
    "notes": "<markdown>", "tags": [],
    "portrait": "<image file name next to the bundle, e.g. Portraits/Mira.png>",   // optional; PNG, JPEG, WebP or GIF
    "overlay": { "id": "<a species adjustment overlay's id>", "level": 7, "variant": "<variant id> or null", "breed": "<breed id> or null", "archetype": "<archetype id> or null", "resourcePoints": 0 }   // optional
  } ],
  "quests": [ {
    "title": "...", "status": "rumor" | "active" | "on-hold" | "completed" | "failed",
    "summary": "<one-line hook>", "giver": "<NPC name> or null",
    "stages": [ { "text": "...", "hidden": false } ],   // hidden = DM-only stage
    "rewards": "50 gp each", "xp": 200, "notes": "<markdown>",
    "playerVisible": false   // true = already on the players' quest board
  } ],
  "tables": [ {
    "name": "Road Encounters", "dice": "1d6", "folder": "Encounters", "description": "",
    "entries": [ { "text": "{1d4} goblins", "weight": 2 }, { "text": "Roll on {@Weather}", "weight": 1 } ]   // weight = how many die faces; {2d6} rolls inline, {@Table name} rolls another table
  } ],
  "maps": [ {
    "name": "Phandalin", "parent": "<name of a larger map> or null",
    "layer": "world" | "region" | "local" | "place" | "site" or null,   // how close in the map is (site = building, dungeon, room); null = one closer in than its parent
    "footprint": { "x": 1200, "y": 640, "width": 180, "height": 135 } or null,   // where it sits on its parent map, in the parent's pixels: scrolling in there opens it
    "floorOf": "<name of the building's main floor> (optional)", "floor": 1, "floorName": "Loft",   // floors of a building: 0 = ground, 1 = up one, -1 = the first basement; the main floor has "floor" and no "floorOf"
    "align": { "x": 0, "y": 0, "scale": 1 } (optional),   // where a floor's image sits on its main floor's, in the main floor's pixels; leave out when the floors share one frame
    "image": { "svg": "<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"1600\\" height=\\"1200\\" viewBox=\\"0 0 1600 1200\\">…</svg>" },
    "grid": { "type": "square" | "hex" | "none", "size": 50, "visible": true, "distancePerCell": 5, "unit": "ft" } or null,
    "lighting": "day" | "dark" | "clock" (optional), "wallsBlockSight": true (optional),
    "walls": { "walls": [{ "points": [0, 0, 400, 0, 400, 300] }], "portals": [{ "bounds": [{ "x": 150, "y": 300 }, { "x": 200, "y": 300 }], "closed": true }], "lights": [{ "position": { "x": 100, "y": 100 }, "range": 300, "color": "#ffcc88" }] } (optional),
    "pins": [ { "x": 640, "y": 410, "title": "Stonehill Inn", "category": "location|quest|encounter|npc|shop|trap",
                "description": "", "playerVisible": true, "link": "<exact name of a wiki page, NPC, quest or map>",
                "layer": "<layer the marker shows at, e.g. region> or null (every zoom)",
                "from": "<first date it is there, e.g. 1352 or \"3 Highsun 1352\"> (optional)", "until": "<first date it is gone> (optional)",
                "era": "<name of a World History era it lasts for> (optional)",
                "versions": [ { "from": "<date>", "title": "<only the fields that change>", "removed": false } ] (optional) } ],
    "zones": [ { "name": "Wolf Woods", "points": [100,100, 400,80, 420,300, 90,320], "color": "#f59e0b",
                 "notes": "", "playerVisible": false, "table": "<name of a random table>",
                 "resources": [ { "name": "Silverleaf", "profession": "Herbalism", "tier": "<tier id or name of the gathering rule>", "respawnDays": null } ],
                 "from", "until", "era", "versions": as for pins (optional; versions may change "name", "points", "notes", "table"…) } ]
  } ],
  "encounters": [ {                                // prepared fights for the open campaign
    "name": "Goblin Ambush", "notes": "<markdown: tactics, terrain, treasure>",
    "creatures": [ { "name": "Goblin", "count": 4 }, { "name": "Bugbear", "count": 1 } ]   // names of creatures in this bundle, the world or the SRD
  } ],
  "events": [ { "title": "Greengrass festival", "year": 1492 or null, "month": "Greengrass" or 3, "day": 1, "yearly": true, "notes": "" } ],   // campaign calendar (with a world calendar, yearly ones become World History holidays)
  "calendar": {                                     // optional: the setting's own calendar (becomes the world calendar; "scope": "campaign" for the open campaign only; no time passes)
    "calendar": { "name": "...", "months": [ { "name": "...", "days": 30, "leapDays": 0, "intercalary": false } ],
                  "weekdays": ["..."], "weekMode": "continuous" | "perMonth", "leapRule": "none" | "every4" | "gregorian", "yearSuffix": "..." },
    "today": { "year": 1024, "monthIndex": 0, "day": 1, "minuteOfDay": 480 } or null   // monthIndex counts from 0
  },
  "history": [                                     // World History, shared by every campaign (dates in the world calendar)
    { "kind": "era", "title": "The Age of Ash", "year": 1201, "endYear": 1240, "content": "<markdown>" },   // endYear null = still going
    { "kind": "event", "title": "The Fall of Highkeep", "year": 1024, "month": "Mirtul" or null, "day": 15 or null, "content": "<markdown with [[links]]>" },
    { "kind": "event", "title": "The First Song", "era": "The Age of Ash", "year": null },   // known only by its era
    { "kind": "holiday", "title": "Midwinter", "month": "Hammer", "day": 1 }   // every year
  ],
  "handouts": [ { "title": "Letter from Sildar", "text": "<what the players read>", "notes": "<DM-only>", "campaignOnly": false },
                { "title": "Wanted poster", "image": "<image file name next to the bundle>" } ],
  "characters": [ {                                 // player characters for the open campaign
    "name": "...", "player": "...", "species": "Dwarf", "classes": "Cleric 3", "level": 3,
    "ac": 18, "hpMax": 27, "speed": 25, "abilities": { "str": 14, "dex": 8, "con": 15, "int": 10, "wis": 16, "cha": 12 },
    "passivePerception": 13, "spellSaveDc": 13, "senses": "darkvision 60 ft.", "notes": "<markdown>",
    "spells": [ "Sacred Flame", { "name": "Bless", "prepared": true } ],   // SRD names are matched to the compendium
    "professions": [ { "name": "Herbalism", "xp": 120, "gear": "<gear tier id>", "unlocked": [] } ],   // optional (professions house rule)
    "portrait": "<image file name next to the bundle>",   // optional
    "overlay": "<a species adjustment overlay's id>"   // optional; or { "id", "variant", "breed", "archetype", "resourcePoints", "abilityChoice": { "mode": "single" | "split", "primaryAbility": "WIS", "secondaryAbility": "CON", "levelBonusAbility": "STR" } }
  } ],
  "reactions": [ {                                  // lore reactions: the DM is notified when the two meet in play
    "source": "<exact name of the NPC, wiki page (place, faction…) or quest that reacts>",
    "sourceKind": "creature" | "wiki" | "quest" or null,
    "trigger": "character" | "item" | "spell" | "school" | "damage" | "class" | "species" | "trait",
    "target": "<the PC's name, or e.g. Holy Symbol of Bane, Animate Dead, Necromancy, fire, Paladin, Tiefling, Zhentarim>",
    "attitude": "friendly" | "wary" | "hostile" | "afraid" | "curious" | "other",
    "reaction": "<what they do, in a line or two>", "check": "<optional, e.g. DC 15 Persuasion to calm them>"
  } ],
  "houseRules": [ {                                 // house rules: RealmForge applies their settings in play
    "kind": "<a kind from the house rule list below; \"reference\" for a rule it should only show>",
    "title": "...", "text": "<the rule as written; '- ' lists and '| a | b |' table rows are kept>",
    "params": { },                                  // the kind's settings, as in the list below
    "editions": [ "3.5e", "5e", "5.5e" ]            // the game rules it applies to; [] = every campaign
  } ],
  "overlays": [ ]                                   // species adjustment overlays: full realmforge.species_overlay/1 definitions
                                                    // (RealmForge saves the JSON Schema from its Species Adjustments page)
}

House rule kinds and their settings:
${HOUSE_RULE_SHAPES}`

/** Prompt the DM pastes into a Claude chat to get an importable bundle. */
export const CLAUDE_CHAT_PROMPT = `I use RealmForge, an offline tabletop RPG campaign manager. When I ask you for a map, location, NPCs, monsters, quests or random tables, also give me a RealmForge import bundle: one JSON file I save as something${BUNDLE_EXTENSION} and import with "Import file".

Rules for the bundle:
- Output valid JSON only inside the file (no comments, no trailing commas). Omit sections you don't need.
- Use 5e (2024 or 2014) rules unless I ask for 3.5e; stat blocks use the "stats" shape below, with numbers as numbers. 3.5e stat blocks also fill "d35" (CR as printed, e.g. "1/3").
- Cross-reference by exact names: quest "giver", wiki "parent", pin "link", zone "table" and [[Name]] links in text.
- For maps, draw the map as a self-contained SVG in "image.svg" (no external images, fonts or scripts; give the <svg> explicit width and height in pixels, around 1200–2400 wide). Pin and zone coordinates are SVG pixels from the top-left. Put a pin on every important place and link it to its wiki page, NPC or quest. Use zones for areas with random encounters and link them to a table.
- When I already have the map images (I tell you their file names), don't draw them: give each map "image": { "file": "<file name>" } and I keep the images next to the bundle. A map entry without "image" updates my map of that name (its parent, layer, footprint and pins). Pin coordinates are pixels of that image.
- A map's file may also be an animated map: an MP4 or WebM video ("image": { "file": "Mill Race.webm" }) or an animated GIF. Pin coordinates are pixels of the video's picture. Don't name AVI, MKV or MOV files (they must be converted to MP4 or WebM first). A .dd2vtt or .uvtt file named like a video next to it gives that map its grid and walls, so don't repeat them.
- Walls and closed doors stop the party's sight: for a dungeon, cave or building interior, give the map "walls" with "walls" ([{ "points": [x1, y1, x2, y2, …] }] along each wall), "portals" (doors: { "bounds": [{ "x", "y" }, { "x", "y" }], "closed": true }) and "lights" (torches, braziers: { "position": { "x", "y" }, "range": <pixels>, "color": "#ffcc88" }), in the image's pixels. Set "lighting": "dark" for a dark place (only lights and the party's own sight show it), "day" for daylight, or "clock" for an outdoor map lit by the time of day.
- When I have portraits or handout pictures (I tell you their file names), give NPCs, monsters and player characters "portrait": "<file name>" and handouts "image": "<file name>". An NPC or character I already have, with just its name and "portrait", gets that portrait.
- Keep the DM's secrets in ">! " callouts or roleplay.secrets, and mark pins/zones the players shouldn't see with "playerVisible": false.
- When a place changes over the years (a village burns, a fort is built, a forest is cut down), give its pin or zone "from"/"until" dates in my world calendar, or "versions" from the date it changes, with only the fields that change; "removed": true ends it. Leave dates out for things that are always there.
- A building with several floors (a tavern with a cellar, a tower) is one map per floor: the main floor (usually the ground floor) gets "floor": 0 and the footprint on the town map; each other floor names it in "floorOf" with its own "floor" number and, if it has one, "floorName". Draw every floor in the same frame and pixel size so they line up, put a "Stairs up"/"Stairs down" pin on each floor with "link" to the floor it leads to, and place the stairs at the same spot on both floors.
- When I give you house rules (a rules document, or changes to the rules), add them as "houseRules": use the kind whose settings match each rule and fill in its params from my wording; a rule none of the kinds covers is "reference" with its text.
- Homebrew spells, classes, subclasses, species and feats are wiki entries of those types with the fields below; a homebrew class's caster type and hit die give characters spell slots and level-up hit points.
- Crafting recipes are wiki entries of type "recipe" (or a "recipes" array) with their profession, materials, work blocks, DC, complexity and result; the crafting rule (a "crafting" house rule) sets the block length, complexity levels, criticals and salvage, and the "professions" and "gathering" rules the mastery ranks, gear, study and resource tiers.
- Species adjustment overlays (a curse, a planar or spiritual change, a template laid over a species) follow the realmforge.species_overlay/1 JSON Schema, which I can give you: put each one in "overlays", or in its own .overlay.json file, and give characters and NPCs who have it an "overlay" with its id.
- When an NPC, place, faction or quest would react to a player character, an item they carry (a holy symbol, a stolen sword), magic they use (a spell, a school such as Necromancy, a damage type such as fire), their class, species or a trait (a background, a faction, a deity), add a lore reaction: RealmForge notifies me when the two meet in play.

${CONVENTIONS}

Shape (every field optional except names/titles):
${ENTRY_SHAPES}

Start by asking me what I'd like to create, or continue with what I've already described.`

/** System prompt for analyzing extracted document text with the Claude API. */
export const DOCUMENT_ANALYSIS_SYSTEM = `You convert text extracted from D&D 5e adventure documents (PDF or Word) into a structured RealmForge import bundle for a Dungeon Master.

Extract every distinct, reusable entry the text describes:
- creatures: every NPC and monster. Copy printed stat blocks faithfully into "stats" (numbers as numbers, actions verbatim). NPCs without a stat block get "stats": null. Fill "roleplay" from personality, appearance, ideals, bonds, flaws, motivations and secrets in the text; put backstory and DM guidance in "notes".
- quests: hooks, missions, jobs and adventure objectives, with giver (exact NPC name), stages (DM-only steps "hidden": true), rewards and XP; "playerVisible": true only for quests the players already know about.
- tables: every random/rollable table, with weights equal to the number of die faces each row covers.
- encounters: fights the text sets up ("4 goblins and a bugbear wait in ambush"), named after the place or situation, with each kind of foe and how many. Creature names must match the creatures you extract or standard 5e monsters.
- events: dated happenings (festivals, deadlines, a ritual on a given day) with month and day as the text gives them; year null when not stated.
- history: the setting's past as a timeline (World History): "event" entries for things that happened, dated as exactly as the text says (precision "day", "month" or "year"; "era" with the era's name in "era" when only the age is known; endYear for events that lasted years), "era" entries for ages, epochs and reigns with their first and last years (endYear null when still going), and "holiday" entries for days celebrated every year (month and day). Negative years are before year 0 (BC). Text about an entry goes in "content".
- wiki: locations (including keyed areas like "A1. Guard Room", nested under their dungeon/town via "parent"), factions and other groups (with their kind: religious organization, guild, noble house…), deities (gods, goddesses, saints and other divine beings, type deity, with domains, holy symbol, alignment and pantheon; their churches and orders are factions), shops (with inventory and prices), magic items (with itemType, rarity, attunement) and lore; and the homebrew spells, classes, subclasses, species and feats the text defines (types spell, class, subclass, species, feat, with their fields; the rules text goes in "content"); and crafting recipes (type recipe, one per recipe or table row: profession, materials, blocks, dc, complexity, result, makes, tier, rank).
- reactions: how an NPC, place, faction or quest reacts to a kind of character or what they carry or cast, when the text says so ("the priests attack anyone bearing the symbol of Bane", "the dryad flees from fire", "elves are refused entry"). "source" is the exact name of the NPC, wiki entry or quest; "trigger" is item, spell, school (of magic), damage (type), class, species or trait; "target" is what they react to; "check" a DC the text gives.
- houseRules: rule changes the text states (house rules, variant or setting rules). "kind" is the matching kind from the list below and "params" its settings as a JSON object written as a string, read from the text; a rule no kind covers is "reference" with "params": "{}". "text" is the rule as written. "editions" lists the game rules it is limited to ("3.5e", "5e", "5.5e"), or [] for all. Profession mastery, gear and study tables are one "professions" rule, resource tier and search tables one "gathering" rule, and work block, complexity, salvage and critical-result rules one "crafting" rule. A document that is a set of rules gives only houseRules (and the recipes it lists).

House rule kinds and their settings:
${HOUSE_RULE_SHAPES}

Rules:
- Use exact names from the text. Do not invent entries or facts; omit what isn't there.
- Preserve read-aloud/boxed text as "> " callouts and DM-only information as ">! " callouts.
- Link entries to each other with [[Exact Name]] in content/notes.
- The text may be one part of a longer document; extract what this part contains.

${CONVENTIONS}`

/* ------------------------------ JSON schema ------------------------------ */

const S = { type: 'string' } as const
const NS = { type: ['string', 'null'] } as const
const I = { type: 'integer' } as const
const NI = { type: ['integer', 'null'] } as const
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
})
const list = (items: unknown) => ({ type: 'array', items })
const enumOf = (values: string[]) => ({ type: 'string', enum: values })
const entry = obj({ name: S, desc: S })

/** Strict JSON schema for the API's structured output (maps excluded: documents have no SVG to give). */
export const ANALYSIS_JSON_SCHEMA = obj({
  format: enumOf(['realmforge']),
  version: { type: 'integer', enum: [1] },
  name: S,
  wiki: list(
    obj({
      title: S,
      type: enumOf([...WIKI_TYPES]),
      parent: NS,
      fields: obj(
        Object.fromEntries(
          [
            ...new Set([
              ...['kind', 'region', 'population', 'ruler', 'leader', 'headquarters', 'alignment', 'goals', 'category', 'era', 'owner', 'location', 'prices', 'itemType', 'rarity', 'attunement', 'value'],
              ...['epithet', 'rank', 'domains', 'symbol', 'pantheon', 'realm', 'worshippers'],
              ...Object.values(HOMEBREW_FIELD_KEYS).flat()
            ])
          ].map((k) => [k, NS])
        )
      ),
      tags: list(S),
      content: S,
      inventory: list(obj({ name: S, price: S, qty: S, notes: S }))
    })
  ),
  creatures: list(
    obj({
      name: S,
      kind: enumOf(['npc', 'monster']),
      roleplay: obj({
        role: S, species: S, status: enumOf(['alive', 'dead', 'missing', 'unknown']), appearance: S, personality: S,
        voice: S, ideals: S, bonds: S, flaws: S, motivation: S, secrets: S
      }),
      stats: {
        anyOf: [
          { type: 'null' },
          obj({
            size: S, type: S, alignment: S, ac: I, acNote: S, hp: I, hpFormula: S, speed: S,
            abilities: obj({ str: I, dex: I, con: I, int: I, wis: I, cha: I }),
            saves: obj({ str: NI, dex: NI, con: NI, int: NI, wis: NI, cha: NI }),
            skills: S, vulnerabilities: S, resistances: S, immunities: S, conditionImmunities: S, senses: S, languages: S, cr: S,
            traits: list(entry), actions: list(entry), bonusActions: list(entry), reactions: list(entry), legendaryActions: list(entry),
            legendaryCount: I
          })
        ]
      },
      notes: S,
      tags: list(S)
    })
  ),
  quests: list(
    obj({
      title: S,
      status: enumOf(['rumor', 'active', 'on-hold', 'completed', 'failed']),
      summary: S,
      giver: NS,
      stages: list(obj({ text: S, hidden: { type: 'boolean' } })),
      rewards: S,
      xp: NI,
      notes: S,
      playerVisible: { type: 'boolean' }
    })
  ),
  tables: list(obj({ name: S, dice: S, folder: S, description: S, entries: list(obj({ text: S, weight: I })) })),
  encounters: list(obj({ name: S, notes: S, creatures: list(obj({ name: S, count: I })) })),
  events: list(obj({ title: S, year: NI, month: S, day: I, yearly: { type: 'boolean' }, notes: S })),
  history: list(
    obj({
      kind: enumOf(['event', 'era', 'holiday']),
      title: S,
      precision: enumOf(['day', 'month', 'year', 'era']),
      year: NI,
      month: S,
      day: NI,
      endYear: NI,
      era: S,
      content: S
    })
  ),
  reactions: list(
    obj({
      source: S,
      sourceKind: { anyOf: [enumOf(['creature', 'wiki', 'quest']), { type: 'null' }] },
      trigger: enumOf(['item', 'spell', 'school', 'damage', 'class', 'species', 'trait']),
      target: S,
      attitude: enumOf(['friendly', 'wary', 'hostile', 'afraid', 'curious', 'other']),
      reaction: S,
      check: S
    })
  ),
  houseRules: list(obj({ kind: enumOf([...HOUSE_RULE_KINDS]), title: S, text: S, params: S, editions: list(enumOf(['3.5e', '5e', '5.5e'])) }))
})
