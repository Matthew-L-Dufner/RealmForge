/**
 * Monster (and NPC) stat blocks from other tools, read offline into an import bundle:
 *   - 5etools JSON (`{ "monster": [...] }`, also the 5etools homebrew collection),
 *   - Foundry VTT dnd5e actor exports (one actor, an array, or a compendium dump),
 *   - Improved Initiative exports (its "Export" file, or a list of stat blocks).
 *
 * Each converter builds the loosely-typed bundle shape and `normalizeBundle()` cleans it, so
 * these files get the same validation as any other bundle.
 */
import { normalizeBundle, type NormalizeResult } from './importBundle'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const numOr = (v: unknown, fallback: number) => {
  const n = typeof v === 'string' ? Number(v.replace(/[+\s]/g, '')) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback
}
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n))
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export type MonsterFormat = '5etools' | 'foundry' | 'improved-initiative'

export const MONSTER_FORMAT_LABEL: Record<MonsterFormat, string> = {
  '5etools': '5etools',
  foundry: 'Foundry VTT',
  'improved-initiative': 'Improved Initiative'
}

/** Recognises a monster file from another tool and converts it; null when it isn't one. */
export function convertMonsterFile(raw: unknown, name = ''): (NormalizeResult & { format: MonsterFormat }) | null {
  const fivee = fiveToolsMonsters(raw)
  if (fivee) return finish(fivee, name, '5etools')
  const foundry = foundryActors(raw)
  if (foundry) return finish(foundry, name, 'foundry')
  const ii = improvedInitiative(raw)
  if (ii) return finish(ii, name, 'improved-initiative')
  return null
}

function finish(creatures: Obj[], name: string, format: MonsterFormat) {
  const res = normalizeBundle({ name, creatures })
  return { ...res, format }
}

/* --------------------------------- 5etools -------------------------------- */

const SIZES: Record<string, string> = { T: 'Tiny', S: 'Small', M: 'Medium', L: 'Large', H: 'Huge', G: 'Gargantuan' }
const ALIGN: Record<string, string> = { L: 'lawful', N: 'neutral', C: 'chaotic', G: 'good', E: 'evil', U: 'unaligned', A: 'any alignment' }
const ABILITY_WORD: Record<string, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }

const ATK: Record<string, string> = {
  mw: 'Melee Weapon Attack:',
  rw: 'Ranged Weapon Attack:',
  'mw,rw': 'Melee or Ranged Weapon Attack:',
  ms: 'Melee Spell Attack:',
  rs: 'Ranged Spell Attack:',
  'ms,rs': 'Melee or Ranged Spell Attack:',
  m: 'Melee Attack Roll:',
  r: 'Ranged Attack Roll:',
  'm,r': 'Melee or Ranged Attack Roll:'
}

/** Turns 5etools `{@tag ...}` markup into plain stat block text. */
export function fiveToolsText(s: string): string {
  let out = s
  // Inner tags first: repeat until nothing changes (tags can nest).
  for (let i = 0; i < 5; i++) {
    const next = out.replace(/\{@(\w+)\s*([^{}]*)\}/g, (_m, tag: string, body: string) => {
      const b = body.trim()
      const first = b.split('|')[0]!.trim()
      switch (tag) {
        case 'atk':
        case 'atkr':
          return ATK[b.replace(/\s/g, '')] ?? 'Attack:'
        case 'hit':
          return signed(numOr(b, 0))
        case 'h':
          return 'Hit: '
        case 'm':
          return 'Miss: '
        case 'hom':
          return 'Hit or Miss: '
        case 'dc':
          return `DC ${first}`
        case 'recharge':
          return b ? `(Recharge ${b}–6)` : '(Recharge 6)'
        case 'actSave':
          return `${ABILITY_WORD[b.toLowerCase()] ?? cap(b)} Saving Throw:`
        case 'actSaveFail':
          return b ? `Failure by ${b} or More:` : 'Failure:'
        case 'actSaveSuccess':
          return 'Success:'
        case 'actSaveSuccessOrFail':
          return 'Failure or Success:'
        case 'actTrigger':
          return 'Trigger:'
        case 'actResponse':
          return 'Response:'
        case 'chance':
          return `${first} percent`
        default:
          // {@spell fireball}, {@condition poisoned}, {@damage 2d6 + 3}, {@creature goblin|MM|goblins}
          return b.split('|').length >= 3 && b.split('|')[2] ? b.split('|')[2]!.trim() : first
      }
    })
    if (next === out) break
    out = next
  }
  return out.replace(/\s+/g, ' ').trim()
}

/** 5etools entries (strings, lists, nested entries) → plain text. */
function entriesText(v: unknown): string {
  if (typeof v === 'string') return fiveToolsText(v)
  if (Array.isArray(v)) return v.map(entriesText).filter(Boolean).join(' ')
  if (!isObj(v)) return ''
  if (Array.isArray(v.items)) return v.items.map((i) => (isObj(i) && i.name ? `${text(i.name)} ${entriesText(i.entries ?? i.entry)}` : entriesText(i))).join(' ')
  const inner = entriesText(v.entries ?? v.entry)
  return v.name ? `${text(v.name)}. ${inner}` : inner
}

function fiveToolsEntries(list: unknown) {
  return arr(list)
    .filter(isObj)
    .map((e) => ({ name: fiveToolsText(text(e.name)), desc: entriesText(e.entries) }))
}

/** Damage/condition lists: ["fire", {"resist": ["bludgeoning"], "note": "from nonmagical attacks"}]. */
function damageList(v: unknown, key: string): string {
  return arr(v)
    .map((x) => {
      if (typeof x === 'string') return x
      if (!isObj(x)) return ''
      if (x.special) return text(x.special)
      const inner = damageList(x[key], key)
      return [x.preNote, inner, x.note].map(text).filter(Boolean).join(' ')
    })
    .filter(Boolean)
    .join(', ')
}

function fiveToolsMonsters(raw: unknown): Obj[] | null {
  const list = isObj(raw) && Array.isArray(raw.monster) ? raw.monster : Array.isArray(raw) && raw.some((m) => isObj(m) && 'str' in m && 'cr' in m) ? raw : null
  if (!list) return null
  return list.filter(isObj).map((m) => {
    const typeObj = isObj(m.type) ? m.type : null
    const tags = typeObj ? arr(typeObj.tags).map((t) => (isObj(t) ? text(t.tag) : text(t))).filter(Boolean) : []
    const type = typeObj ? `${text(typeObj.type)}${tags.length ? ` (${tags.join(', ')})` : ''}` : text(m.type)
    const align = arr(m.alignment).map((a) => (typeof a === 'string' ? (ALIGN[a] ?? a) : '')).filter(Boolean)
    const ac0 = arr(m.ac)[0]
    const hp = isObj(m.hp) ? m.hp : {}
    const speed = isObj(m.speed) ? m.speed : {}
    const speedText = Object.entries(speed)
      .filter(([k]) => k !== 'canHover' && k !== 'choose')
      .map(([k, v]) => {
        const ft = isObj(v) ? `${text(v.number)} ft. ${text(v.condition)}`.trim() : `${text(v)} ft.`
        return k === 'walk' ? ft : `${k} ${ft}`
      })
      .join(', ')
    const save = isObj(m.save) ? m.save : {}
    const skill = isObj(m.skill) ? m.skill : {}
    const cr = isObj(m.cr) ? text(m.cr.cr) : text(m.cr)
    const senses = [...arr(m.senses).map(text), m.passive !== undefined ? `passive Perception ${text(m.passive)}` : ''].filter(Boolean).join(', ')
    const legendary = fiveToolsEntries(m.legendary)
    return {
      name: text(m.name),
      kind: 'monster',
      tags: [text(m.source)].filter(Boolean),
      stats: {
        size: SIZES[text(arr(m.size)[0])] ?? 'Medium',
        type,
        alignment: align.join(' ') || 'unaligned',
        ac: isObj(ac0) ? ac0.ac : ac0,
        acNote: isObj(ac0) ? arr(ac0.from).map((f) => fiveToolsText(text(f))).join(', ') : '',
        hp: hp.average,
        hpFormula: text(hp.formula),
        speed: speedText,
        abilities: { str: m.str, dex: m.dex, con: m.con, int: m.int, wis: m.wis, cha: m.cha },
        saves: Object.fromEntries(Object.entries(save).map(([k, v]) => [k, numOr(v, 0)])),
        skills: Object.entries(skill)
          .filter(([k]) => k !== 'other')
          .map(([k, v]) => `${k.replace(/\b\w/g, (c) => c.toUpperCase())} ${text(v)}`)
          .join(', '),
        vulnerabilities: damageList(m.vulnerable, 'vulnerable'),
        resistances: damageList(m.resist, 'resist'),
        immunities: damageList(m.immune, 'immune'),
        conditionImmunities: damageList(m.conditionImmune, 'conditionImmune'),
        senses,
        languages: arr(m.languages).map(text).join(', ') || '—',
        cr,
        traits: fiveToolsEntries(m.trait),
        actions: fiveToolsEntries(m.action),
        bonusActions: fiveToolsEntries(m.bonus),
        reactions: fiveToolsEntries(m.reaction),
        legendaryActions: legendary,
        legendaryCount: legendary.length ? numOr(m.legendaryActions, 3) : 3
      }
    }
  })
}

/* -------------------------------- Foundry VTT ------------------------------- */

const FOUNDRY_SIZES: Record<string, string> = { tiny: 'Tiny', sm: 'Small', med: 'Medium', lg: 'Large', huge: 'Huge', grg: 'Gargantuan' }
const FOUNDRY_SKILLS: Record<string, string> = {
  acr: 'Acrobatics', ani: 'Animal Handling', arc: 'Arcana', ath: 'Athletics', dec: 'Deception', his: 'History', ins: 'Insight',
  itm: 'Intimidation', inv: 'Investigation', med: 'Medicine', nat: 'Nature', prc: 'Perception', prf: 'Performance', per: 'Persuasion',
  rel: 'Religion', slt: 'Sleight of Hand', ste: 'Stealth', sur: 'Survival'
}
const SKILL_ABILITY: Record<string, string> = {
  acr: 'dex', ani: 'wis', arc: 'int', ath: 'str', dec: 'cha', his: 'int', ins: 'wis', itm: 'cha', inv: 'int', med: 'wis',
  nat: 'int', prc: 'wis', prf: 'cha', per: 'cha', rel: 'int', slt: 'dex', ste: 'dex', sur: 'wis'
}

/** HTML from Foundry descriptions → plain text. */
export function htmlToText(html: string): string {
  let s = html.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n')
  // Strip tags until none are left, so nested fragments like "<scr<script>ipt>" can't survive.
  for (let prev = ''; prev !== s; ) {
    prev = s
    s = s.replace(/<[^<>]*>/g, '')
  }
  // Whatever angle brackets remain are not markup; the result is plain text.
  s = s.replace(/[<>]/g, '')
  // Decode entities in one pass so "&amp;lt;" becomes "&lt;", not "<".
  const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }
  s = s.replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_m, e: string) => ENTITIES[e]!)
  return s
    .replace(/\[\[\/r(?:oll)?\s*([^\]]+)\]\]/g, '$1')
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

const crString = (v: unknown) => {
  const n = numOr(v, NaN)
  if (!Number.isFinite(n)) return text(v)
  return n === 0.125 ? '1/8' : n === 0.25 ? '1/4' : n === 0.5 ? '1/2' : String(Math.round(n))
}

function foundryActors(raw: unknown): Obj[] | null {
  const isActor = (a: unknown): a is Obj => isObj(a) && (a.type === 'npc' || a.type === 'character') && (isObj(a.system) || isObj(a.data))
  const list = isActor(raw) ? [raw] : Array.isArray(raw) && raw.some(isActor) ? raw.filter(isActor) : null
  if (!list) return null
  return list.map((a) => {
    const sys = (isObj(a.system) ? a.system : a.data) as Obj
    const abilities = isObj(sys.abilities) ? sys.abilities : {}
    const score = (k: string) => numOr(isObj(abilities[k]) ? (abilities[k] as Obj).value : undefined, 10)
    const mod = (k: string) => Math.floor((score(k) - 10) / 2)
    const attr = isObj(sys.attributes) ? sys.attributes : {}
    const details = isObj(sys.details) ? sys.details : {}
    const traits = isObj(sys.traits) ? sys.traits : {}
    const ac = isObj(attr.ac) ? attr.ac : {}
    const hp = isObj(attr.hp) ? attr.hp : {}
    const move = isObj(attr.movement) ? attr.movement : {}
    const sensesObj = isObj(attr.senses) ? attr.senses : {}
    const cr = crString(details.cr)
    const pb = Math.max(2, Math.ceil(Math.max(1, numOr(details.cr, 1)) / 4) + 1)
    const typeObj = isObj(details.type) ? details.type : null
    const type = typeObj ? `${text(typeObj.value)}${typeObj.subtype ? ` (${text(typeObj.subtype)})` : ''}` : text(details.type)
    const traitList = (k: string) => {
      const t = isObj(traits[k]) ? (traits[k] as Obj) : {}
      return [...arr(t.value).map(text), ...text(t.custom).split(';')].map((x) => x.trim()).filter(Boolean).join(', ')
    }
    const speed = Object.entries(move)
      .filter(([k, v]) => ['walk', 'burrow', 'climb', 'fly', 'swim'].includes(k) && numOr(v, 0) > 0)
      .map(([k, v]) => (k === 'walk' ? `${text(v)} ft.` : `${k} ${text(v)} ft.`))
      .join(', ')
    const senses = [
      ...Object.entries(sensesObj)
        .filter(([k, v]) => ['darkvision', 'blindsight', 'tremorsense', 'truesight'].includes(k) && numOr(v, 0) > 0)
        .map(([k, v]) => `${k} ${text(v)} ft.`),
      text(sensesObj.special)
    ].filter(Boolean)
    const skillsObj = isObj(sys.skills) ? sys.skills : {}
    const prc = isObj(skillsObj.prc) ? numOr((skillsObj.prc as Obj).value, 0) : 0
    senses.push(`passive Perception ${10 + mod('wis') + Math.round(prc * pb)}`)
    const skills = Object.entries(skillsObj)
      .filter(([, v]) => isObj(v) && numOr(v.value, 0) > 0)
      .map(([k, v]) => `${FOUNDRY_SKILLS[k] ?? k} ${signed(mod(SKILL_ABILITY[k] ?? 'dex') + Math.round(numOr((v as Obj).value, 1) * pb))}`)
      .join(', ')
    const saves = Object.fromEntries(
      Object.entries(abilities)
        .filter(([, v]) => isObj(v) && numOr(v.proficient, 0) > 0)
        .map(([k]) => [k, mod(k) + pb])
    )

    const groups: Record<'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions', { name: string; desc: string }[]> = {
      traits: [],
      actions: [],
      bonusActions: [],
      reactions: [],
      legendaryActions: []
    }
    for (const it of arr(a.items).filter(isObj)) {
      const isys = (isObj(it.system) ? it.system : isObj(it.data) ? it.data : {}) as Obj
      // Spells stay in the descriptions of the Spellcasting trait; loot and equipment are skipped.
      if (it.type !== 'weapon' && it.type !== 'feat') continue
      const desc = htmlToText(text(isObj(isys.description) ? (isys.description as Obj).value : ''))
      const activation = isObj(isys.activation) ? text((isys.activation as Obj).type) : ''
      // Newer dnd5e versions keep activation in activities.
      const activityType = Object.values(isObj(isys.activities) ? isys.activities : {})
        .map((x) => (isObj(x) && isObj(x.activation) ? text((x.activation as Obj).type) : ''))
        .find(Boolean)
      const act = activation || activityType || (it.type === 'weapon' ? 'action' : '')
      const entry = { name: text(it.name), desc: desc || weaponText(isys) }
      if (act === 'action') groups.actions.push(entry)
      else if (act === 'bonus') groups.bonusActions.push(entry)
      else if (act === 'reaction') groups.reactions.push(entry)
      else if (act === 'legendary') groups.legendaryActions.push(entry)
      else groups.traits.push(entry)
    }
    const res = isObj(sys.resources) ? sys.resources : {}
    const legact = isObj(res.legact) ? numOr(res.legact.max, 3) : 3
    const bio = isObj(details.biography) ? htmlToText(text(details.biography.value)) : ''
    return {
      name: text(a.name),
      kind: a.type === 'character' ? 'npc' : 'monster',
      notes: bio,
      stats: {
        size: FOUNDRY_SIZES[text(traits.size)] ?? 'Medium',
        type: type || 'humanoid',
        alignment: text(details.alignment) || 'unaligned',
        ac: numOr(ac.flat ?? ac.value, 10),
        acNote: text(ac.calc) === 'natural' ? 'natural armor' : '',
        hp: numOr(hp.max ?? hp.value, 1),
        hpFormula: text(hp.formula),
        speed: speed || '30 ft.',
        abilities: Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((k) => [k, score(k)])),
        saves,
        skills,
        vulnerabilities: traitList('dv'),
        resistances: traitList('dr'),
        immunities: traitList('di'),
        conditionImmunities: traitList('ci'),
        senses: senses.join(', '),
        languages: traitList('languages') || '—',
        cr,
        ...groups,
        legendaryCount: legact
      }
    }
  })
}

/** A short attack line for weapons without a description. */
function weaponText(sys: Obj): string {
  const dmg = isObj(sys.damage) ? sys.damage : {}
  const parts = arr(dmg.parts)
    .map((p) => (Array.isArray(p) ? `${text(p[0]).replace(/\s*\+\s*@mod/g, '')} ${text(p[1])}`.trim() : ''))
    .filter(Boolean)
  return parts.length ? `Hit: ${parts.join(' plus ')} damage.` : ''
}

/* ---------------------------- Improved Initiative --------------------------- */

const II_ABILITY: Record<string, string> = { Str: 'str', Dex: 'dex', Con: 'con', Int: 'int', Wis: 'wis', Cha: 'cha' }

function isIiStatBlock(v: unknown): v is Obj {
  return isObj(v) && isObj(v.Abilities) && isObj(v.HP) && typeof v.Name === 'string'
}

function improvedInitiative(raw: unknown): Obj[] | null {
  const found: Obj[] = []
  const visit = (v: unknown, depth: number) => {
    if (depth > 3) return
    if (isIiStatBlock(v)) return void found.push(v)
    if (typeof v === 'string' && v.startsWith('{') && v.includes('"Abilities"')) {
      try {
        visit(JSON.parse(v), depth + 1)
      } catch {
        /* not a stat block */
      }
      return
    }
    if (Array.isArray(v)) for (const x of v) visit(x, depth + 1)
    else if (isObj(v)) for (const x of Object.values(v)) visit(x, depth + 1)
  }
  visit(raw, 0)
  if (!found.length) return null
  const seen = new Set<string>()
  return found
    .filter((s) => {
      const k = text(s.Id) || text(s.Name)
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .map((s) => {
      const ab = s.Abilities as Obj
      const hp = s.HP as Obj
      const ac = isObj(s.AC) ? s.AC : {}
      const typeLine = text(s.Type)
      // "Medium humanoid (goblinoid), neutral evil"
      const tm = /^(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([^,]+?)(?:,\s*(.+))?$/i.exec(typeLine.trim())
      const list = (v: unknown) => arr(v).map(text).filter(Boolean).join(', ')
      const mods = (v: unknown) =>
        arr(v)
          .filter(isObj)
          .map((x) => `${text(x.Name)} ${signed(numOr(x.Modifier, 0))}`)
          .join(', ')
      const entries = (v: unknown) =>
        arr(v)
          .filter(isObj)
          .map((x) => ({ name: text(x.Name) + (text(x.Usage) ? ` (${text(x.Usage)})` : ''), desc: text(x.Content) }))
      return {
        name: text(s.Name),
        kind: s.Player ? 'npc' : 'monster',
        notes: text(s.Description),
        tags: [text(s.Source)].filter(Boolean),
        stats: {
          size: tm?.[1] ?? 'Medium',
          type: tm?.[2] ?? typeLine,
          alignment: tm?.[3] ?? 'unaligned',
          ac: numOr(ac.Value, 10),
          acNote: text(ac.Notes).replace(/^\(|\)$/g, ''),
          hp: numOr(hp.Value, 1),
          hpFormula: text(hp.Notes).replace(/^\(|\)$/g, ''),
          speed: list(s.Speed) || '30 ft.',
          abilities: Object.fromEntries(Object.entries(II_ABILITY).map(([k, key]) => [key, numOr(ab[k], 10)])),
          saves: Object.fromEntries(
            arr(s.Saves)
              .filter(isObj)
              .map((x) => [II_ABILITY[text(x.Name).slice(0, 3)] ?? text(x.Name).toLowerCase(), numOr(x.Modifier, 0)])
          ),
          skills: mods(s.Skills),
          vulnerabilities: list(s.DamageVulnerabilities),
          resistances: list(s.DamageResistances),
          immunities: list(s.DamageImmunities),
          conditionImmunities: list(s.ConditionImmunities),
          senses: list(s.Senses),
          languages: list(s.Languages) || '—',
          cr: text(s.Challenge),
          traits: entries(s.Traits),
          actions: entries(s.Actions),
          bonusActions: entries(s.BonusActions),
          reactions: entries(s.Reactions),
          legendaryActions: entries(s.LegendaryActions),
          legendaryCount: 3
        }
      }
    })
}

/* -------------------------------- Homebrewery ------------------------------- */

/** True when markdown holds Homebrewery stat blocks (`{{monster` or legacy `> ## Name` / `___`). */
export function looksLikeHomebrewery(md: string): boolean {
  return /\{\{\s*monster/i.test(md) || (/^>\s*##\s+\S/m.test(md) && /^>\s*\|\s*STR\s*\|/im.test(md))
}

/**
 * Rewrites Homebrewery stat block markup into the plain printed layout the offline analyzer reads:
 * drops `{{monster}}` fences, `>` quote marks, `___` rules, `**` / `*` emphasis and `::` separators,
 * and turns the ability table into "STR DEX CON INT WIS CHA" + a scores line.
 */
export function homebreweryToText(md: string): string {
  const out: string[] = []
  for (const raw of md.replace(/\r\n?/g, '\n').split('\n')) {
    let l = raw.replace(/^\s*>\s?/, '')
    if (/^\s*\{\{[^}]*$/.test(l) || /^\s*\}\}\s*$/.test(l)) {
      out.push('')
      continue
    }
    l = l.replace(/^\s*\{\{[^}\s]*\s*/, '').replace(/\}\}\s*$/, '')
    if (/^\s*(_{3,}|-{3,}|\*{3,})\s*$/.test(l)) continue // rules
    if (/^\s*\|?\s*:?-{2,}/.test(l)) continue // table alignment row
    if (/^\s*\|/.test(l)) {
      out.push(
        l
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean)
          .join(' ')
      )
      continue
    }
    l = l
      .replace(/^\s*[-*]\s+(?=\*\*)/, '') // "- **Armor Class** 15"
      .replace(/\s*::\s*/g, ' ')
      .replace(/\*{1,3}([^*]+?)\*{1,3}/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
    // "### Actions" stays a heading; "## Goblin" too.
    out.push(l)
  }
  return out.join('\n')
}
