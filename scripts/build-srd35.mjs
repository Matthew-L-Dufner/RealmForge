/**
 * Converts the D&D 3.5 System Reference Document (Open Game Content under the OGL 1.0a) from the
 * Markdown edition at https://github.com/olimot/srd-v3.5-md into the data bundled with the app:
 *
 *   src/renderer/data/srd-3.5.json         monsters with 3.5e stat blocks (`SrdMonster[]`, `stats.d35`)
 *   src/renderer/data/compendium-3.5.json  spells and magic items (`Compendium`, edition "3.5")
 *
 * Both outputs are Open Game Content (see src/renderer/data/SRD-NOTICE.md and OGL-1.0a.txt).
 *
 * Usage: node scripts/build-srd35.mjs <srd-v3.5-md folder> <output folder>
 */
import fs from 'node:fs'
import path from 'node:path'

const [, , srcDir, outDir] = process.argv
if (!srcDir || !outDir) {
  console.error('Usage: node scripts/build-srd35.mjs <srd-v3.5-md folder> <output folder>')
  process.exit(1)
}

const read = (rel) => fs.readFileSync(path.join(srcDir, ...rel.split('/')), 'utf8').replace(/\r\n/g, '\n')
const slugify = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/* --------------------------------- Text ---------------------------------- */

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }

/** Removes HTML tags, repeating until none are left (so nested input such as `<<b>script>` can't leave a tag behind). */
function stripTags(s) {
  let prev
  do {
    prev = s
    s = s.replace(/<[^<>]*>/g, '')
  } while (s !== prev)
  return s
}

/** Inline HTML / markdown → plain text (emphasis markers and escapes removed). */
function plain(s) {
  return stripTags(
    String(s)
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<sup>(.*?)<\/sup>/gi, '$1')
  )
    .replace(/&[a-z#0-9]+;/gi, (e) => ENTITIES[e.toLowerCase()] ?? e)
    .replace(/\\([[\]*_#()|.+-])/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/(^|[\s(“"'—–/-])_(?=\S)([^_]*?\S)_(?=$|[\s).,;:!?”"'—–/-])/g, '$1$2')
    .replace(/(^|[\s(“"'—–/-])_(?=\S)([^_]*?\S)_(?=$|[\s).,;:!?”"'—–/-])/g, '$1$2')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** `<table>` → rows of cell texts (colspans repeated so columns line up). */
function tableRows(html) {
  const rows = []
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = []
    for (const c of tr[1].matchAll(/<(th|td)([^>]*)>([\s\S]*?)<\/\1>/gi)) {
      const span = Number(/colspan="(\d+)"/i.exec(c[2])?.[1] ?? 1)
      const text = plain(c[3])
      for (let i = 0; i < span; i++) cells.push({ tag: c[1].toLowerCase(), text: i ? '' : text })
    }
    rows.push(cells)
  }
  return rows
}

/** A prose table as a markdown table (the app's text renderer understands `| a | b |`). */
function markdownTable(html) {
  const caption = /<caption>([\s\S]*?)<\/caption>/i.exec(html)?.[1]
  const rows = tableRows(html).map((r) => r.map((c) => c.text.replace(/\|/g, '/')))
  const width = Math.max(0, ...rows.map((r) => r.length))
  if (!width) return ''
  const lines = rows.map((r) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`)
  lines.splice(1, 0, `| ${Array.from({ length: width }, () => '---').join(' | ')} |`)
  return (caption ? `##### ${plain(caption).replace(/^Table:\s*/, '')}\n\n` : '') + lines.join('\n')
}

/** A file as blocks: headings, tables and paragraphs. */
function blocks(md) {
  const out = []
  for (const raw of md.split(/\n\s*\n/)) {
    const para = raw.trim()
    if (!para) continue
    const h = /^(#{1,6})\s+(.*)$/.exec(para)
    if (h && !para.includes('\n')) out.push({ type: 'h', level: h[1].length, text: plain(h[2]) })
    else if (/^<table/i.test(para)) out.push({ type: 'table', html: para })
    else out.push({ type: 'p', raw: para.replace(/\n/g, ' ') })
  }
  return out
}

const num = (s) => {
  const m = /[+–−-]?\s*\d+/.exec(String(s ?? ''))
  return m ? Number(m[0].replace(/\s/g, '').replace(/[–−]/, '-')) : null
}

/* -------------------------------- Monsters ------------------------------- */

const SIZES = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal']
const SIZE_RE = new RegExp(`^(${SIZES.join('|')})\\b`)
const ABIL = { Str: 'str', Dex: 'dex', Con: 'con', Int: 'int', Wis: 'wis', Cha: 'cha' }
const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha']
const STAT_LABELS = new Set([
  'Hit Dice', 'Initiative', 'Speed', 'Armor Class', 'Base Attack/Grapple', 'Attack', 'Full Attack', 'Space/Reach',
  'Special Attacks', 'Special Qualities', 'Saves', 'Abilities', 'Skills', 'Feats', 'Environment', 'Organization',
  'Challenge Rating', 'Treasure', 'Alignment', 'Advancement', 'Level Adjustment'
])

function parseAbilities(text) {
  const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }
  const nonabilities = []
  for (const m of text.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha)\s+(\d+|—|-)/g)) {
    const key = ABIL[m[1]]
    if (/^\d+$/.test(m[2])) abilities[key] = Number(m[2])
    else {
      abilities[key] = 0
      nonabilities.push(key)
    }
  }
  return { abilities, nonabilities: ABILITY_KEYS.filter((k) => nonabilities.includes(k)) }
}

function parseSave(text, name) {
  const m = new RegExp(`${name}\\s*([+–−-]\\s*\\d+|—)`).exec(text)
  return m && m[1] !== '—' ? num(m[1]) : null
}

/** One column of a stat block table → a 3.5e stat block. */
function statBlock(get, typeLine) {
  const sizeType = typeLine.replace(/\s+/g, ' ').trim()
  const size = SIZE_RE.exec(sizeType)?.[1] ?? 'Medium'
  const hd = get('Hit Dice')
  const hpMatch = /\((\d[\d,]*)\s*hp\)/.exec(hd)
  const formula = hd.replace(/\s*\([^)]*hp\)\s*$/, '').replace(/[–−]/g, '-').replace(/\s+/g, '')
  const acText = get('Armor Class')
  const acMatch = /^(\d+)\s*(?:\(([^)]*)\))?/.exec(acText)
  // One source table runs the Attack row into Base Attack/Grapple ("+10/+26 Attack:Morningstar …").
  const merged = /^(.*?)\s*Attack:\s*(.*)$/.exec(get('Base Attack/Grapple'))
  const [bab = '', grapple = ''] = (merged ? merged[1] : get('Base Attack/Grapple')).split('/').map((s) => s.trim())
  const attack = get('Attack') || merged?.[2]?.trim() || ''
  const [space = '', reach = ''] = get('Space/Reach').split('/').map((s) => s.trim())
  const saves = get('Saves')
  const { abilities, nonabilities } = parseAbilities(get('Abilities'))
  return {
    size,
    type: sizeType.slice(size.length).trim() || sizeType,
    alignment: get('Alignment'),
    ac: acMatch ? Number(acMatch[1]) : 10,
    acNote: acMatch?.[2]?.trim() ?? '',
    hp: hpMatch ? Number(hpMatch[1].replace(/,/g, '')) : 1,
    hpFormula: formula,
    speed: get('Speed'),
    abilities,
    saves: {},
    skills: get('Skills'),
    vulnerabilities: '',
    resistances: '',
    immunities: '',
    conditionImmunities: '',
    senses: '',
    languages: '',
    cr: get('Challenge Rating').replace(/½/g, '1/2').replace(/\s+/g, ' ').trim(),
    traits: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    legendaryCount: 0,
    d35: {
      hitDice: hd,
      init: num(get('Initiative')) ?? 0,
      touch: num(/touch\s*(\d+)/.exec(acText)?.[1]) ?? 10,
      flatFooted: num(/flat-footed\s*(\d+)/.exec(acText)?.[1]) ?? 10,
      baseAttack: bab,
      grapple,
      attack,
      fullAttack: get('Full Attack'),
      space,
      reach,
      specialAttacks: get('Special Attacks').replace(/^—$/, ''),
      specialQualities: get('Special Qualities').replace(/^—$/, ''),
      fort: parseSave(saves, 'Fort'),
      ref: parseSave(saves, 'Ref'),
      will: parseSave(saves, 'Will'),
      feats: get('Feats').replace(/^—$/, ''),
      environment: get('Environment'),
      organization: get('Organization'),
      treasure: get('Treasure'),
      advancement: get('Advancement'),
      levelAdjustment: get('Level Adjustment'),
      nonabilities,
      description: ''
    }
  }
}

/** Lines a chapter states once for all its creatures instead of in each table. */
const CHAPTER_DEFAULTS = {
  'monsters-animals.md': { Alignment: 'Always neutral', Treasure: 'None' },
  'monsters-vermin.md': { Alignment: 'Always neutral', Treasure: 'None' }
}

/** Lines a source table puts in the wrong column. */
const D35_FIXES = {
  // The tiger and hybrid attacks sit in an unlabelled row, shifted one column to the left.
  'Weretiger, Tiger Form': { attack: 'Claw +11 melee (1d8+7)' },
  'Weretiger, Hybrid Form': { attack: 'Claw +11 melee (1d8+7)' },
  // The xorn table has no Base Attack/Grapple row. Outsiders' base attack equals their HD; grapple
  // adds Str and the size modifier. This matches the printed bite bonus (BAB + Str + size).
  'Minor Xorn': { baseAttack: '+3', grapple: '+1' },
  'Average Xorn': { baseAttack: '+7', grapple: '+10' },
  'Elder Xorn': { baseAttack: '+15', grapple: '+26' }
}

/** Monsters of one stat table: one per column. */
function monstersFromTable(html, heading, defaults = {}) {
  const rows = tableRows(html)
  const labelled = new Map()
  const headerRows = []
  for (const r of rows) {
    const first = r[0]
    if (!first) continue
    // Labels are usually `<th>Saves:</th>`, sometimes `<td>Saves:</td>` or without the colon.
    const label = first.text.replace(/:$/, '').trim()
    if (STAT_LABELS.has(label)) labelled.set(label, r.slice(1).map((c) => c.text))
    else if (first.text === '') headerRows.push(r.slice(1))
  }
  if (!labelled.has('Hit Dice')) return []
  const columns = labelled.get('Hit Dice').length
  const names = headerRows.find((r) => r.some((c) => c.tag === 'th'))?.map((c) => c.text)
  const typeRow = headerRows.find((r) => r.every((c) => c.tag === 'td') && SIZE_RE.test(r[0]?.text ?? ''))?.map((c) => c.text)
  const nameRow = headerRows.find((r) => r.every((c) => c.tag === 'td') && r[0]?.text && !SIZE_RE.test(r[0].text))?.map((c) => c.text)
  const out = []
  for (let i = 0; i < columns; i++) {
    const get = (label) => (labelled.get(label)?.[i] ?? '').trim() || defaults[label] || ''
    const name = names?.[i] || nameRow?.[i] || heading
    if (!name) continue
    out.push({ name, stats: statBlock(get, typeRow?.[i] ?? '') })
  }
  return out
}

/** Bold-led paragraphs ("**Freeze (Ex):** …") are special abilities; the rest is description. */
function monsterText(list) {
  const traits = []
  const description = []
  let skipLevel = 0
  for (const b of list) {
    if (b.type === 'h') {
      if (skipLevel && b.level > skipLevel) continue
      skipLevel = /as Characters|Training an?\b|Society|Sample Lair/i.test(b.text) ? b.level : 0
      if (!skipLevel) description.push(`##### ${b.text}`)
      continue
    }
    if (skipLevel) continue
    if (b.type === 'table') {
      description.push(markdownTable(b.html))
      continue
    }
    const m = /^\*\*(.+?):?\*\*:?\s*([\s\S]*)$/.exec(b.raw)
    if (m && m[1].length < 80) traits.push({ name: plain(m[1]).replace(/:$/, ''), desc: plain(m[2]) })
    else description.push(plain(b.raw))
  }
  // Drop headings with nothing under them.
  const desc = description.filter((p, i) => !(p.startsWith('#####') && (i === description.length - 1 || description[i + 1].startsWith('#####'))))
  return { traits, description: desc.join('\n\n') }
}

function buildMonsters() {
  const files = fs.readdirSync(path.join(srcDir, 'monsters')).filter((f) => /^monsters-.*\.md$/.test(f) && f !== 'monsters-as-races.md')
  const out = []
  for (const f of files.sort()) {
    const list = blocks(read(`monsters/${f}`))
    const headings = []
    for (let i = 0; i < list.length; i++) {
      const b = list[i]
      if (b.type === 'h') {
        while (headings.length && headings[headings.length - 1].level >= b.level) headings.pop()
        headings.push(b)
        continue
      }
      if (b.type !== 'table' || !/<th>Hit Dice:<\/th>/.test(b.html)) continue
      const heading = headings[headings.length - 1]
      const level = heading?.level ?? 1
      // Text after the table until the next stat table or a heading at the creature's level or above.
      const rest = []
      for (let j = i + 1; j < list.length; j++) {
        const n = list[j]
        if (n.type === 'h' && n.level <= level) break
        if (n.type === 'table' && /<th>Hit Dice:<\/th>/.test(n.html)) break
        rest.push(n)
      }
      const { traits, description } = monsterText(rest)
      for (const m of monstersFromTable(b.html, heading?.text ?? '', CHAPTER_DEFAULTS[f])) {
        m.stats.traits = traits
        m.stats.d35.description = description
        Object.assign(m.stats.d35, D35_FIXES[m.name])
        out.push(m)
      }
    }
  }
  // Unique slugs ("Goblin, 1st-Level Warrior" → "goblin-1st-level-warrior").
  const seen = new Map()
  const result = []
  for (const m of out) {
    let slug = slugify(m.name)
    const n = (seen.get(slug) ?? 0) + 1
    seen.set(slug, n)
    if (n > 1) slug = `${slug}-${n}`
    result.push({ slug, name: m.name, stats: m.stats })
  }
  return result.sort((a, b) => a.name.localeCompare(b.name))
}

/* --------------------------------- Spells -------------------------------- */

const CLASS_ABBR = {
  Brd: ['Bard'],
  Clr: ['Cleric'],
  Drd: ['Druid'],
  Pal: ['Paladin'],
  Rgr: ['Ranger'],
  'Sor/Wiz': ['Sorcerer', 'Wizard'],
  Sor: ['Sorcerer'],
  Wiz: ['Wizard']
}
const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation', 'Universal']

function buildSpells() {
  const files = fs.readdirSync(path.join(srcDir, 'spells')).filter((f) => /^spells-.*\.md$/.test(f))
  const spells = []
  for (const f of files.sort()) {
    let cur = null
    const finish = () => {
      if (!cur) return
      const fields = cur.fields
      const classLevels = {}
      const domains = []
      for (const part of (fields.Level ?? '').split(',')) {
        const m = /^\s*(.+?)\s+(\d)\s*$/.exec(part)
        if (!m) continue
        const lvl = Number(m[2])
        const cls = CLASS_ABBR[m[1]]
        if (cls) for (const c of cls) classLevels[c] = Math.min(classLevels[c] ?? 9, lvl)
        else domains.push(`${m[1]} ${lvl}`)
      }
      const levels = Object.values(classLevels)
      const schoolLine = cur.school
      const school = SCHOOLS.find((s) => schoolLine.startsWith(s)) ?? schoolLine.split(/[\s([]/)[0] ?? ''
      const targetKey = Object.keys(fields).find((k) => /^(Target|Targets|Area|Effect)/.test(k))
      spells.push({
        slug: slugify(cur.name),
        name: cur.name,
        level: levels.length ? Math.min(...levels) : Number(/\d/.exec(fields.Level ?? '')?.[0] ?? 0),
        school,
        castingTime: fields['Casting Time'] ?? '',
        range: fields.Range ?? '',
        components: fields.Components ?? '',
        duration: fields.Duration ?? '',
        concentration: /concentration/i.test(fields.Duration ?? ''),
        ritual: false,
        classes: Object.keys(classLevels).sort(),
        desc: cur.desc.join('\n\n'),
        higherLevel: '',
        classLevels,
        levelText: fields.Level ?? '',
        domains,
        schoolText: schoolLine,
        targetLabel: targetKey ?? '',
        target: targetKey ? fields[targetKey] : '',
        save: fields['Saving Throw'] ?? '',
        sr: fields['Spell Resistance'] ?? ''
      })
      cur = null
    }
    for (const b of blocks(read(`spells/${f}`))) {
      if (b.type === 'h') {
        finish()
        if (b.level === 2) cur = { name: b.text, school: '', fields: {}, desc: [] }
        continue
      }
      if (!cur) continue
      if (b.type === 'table') {
        cur.desc.push(markdownTable(b.html))
        continue
      }
      const field = /^\*\*([A-Za-z ]+?):\*\*\s*([\s\S]*)$/.exec(b.raw)
      if (field && !cur.desc.length) cur.fields[field[1].trim()] = plain(field[2])
      else if (!cur.school && !cur.desc.length && !Object.keys(cur.fields).length && SCHOOLS.some((s) => plain(b.raw).startsWith(s))) cur.school = plain(b.raw)
      else cur.desc.push(plain(b.raw))
    }
    finish()
  }
  const seen = new Set()
  // "Greater (Spell Name)" and the like explain naming, they are not spells.
  return spells.filter((s) => s.slug && s.levelText && !seen.has(s.slug) && seen.add(s.slug)).sort((a, b) => a.name.localeCompare(b.name))
}

/* ------------------------------ Magic items ------------------------------ */

const ITEM_SECTIONS = [
  [/^Magic Armor and Shield Special Ability Descriptions/, 'Armor Special Ability'],
  [/^Specific Armors/, 'Armor'],
  [/^Specific Shields/, 'Shield'],
  [/^Magic Weapon Special Ability Descriptions/, 'Weapon Special Ability'],
  [/^Specific Weapons/, 'Weapon'],
  [/^Ring Descriptions/, 'Ring'],
  [/^Rod Descriptions/, 'Rod'],
  [/^Staff Descriptions/, 'Staff'],
  [/^Wondrous Item Descriptions/, 'Wondrous Item'],
  [/^Specific Cursed Items/, 'Cursed Item'],
  [/^(Minor|Major) Artifact Descriptions/, 'Artifact']
]

const AURA_RE = /^(Faint|Moderate|Strong|Overwhelming|No aura)\b/

/** Names that read better with an article ("Ring of the Ram"). */
const ITEM_NAMES = { 'Ring of Ram': 'Ring of the Ram', 'Staff of Woodlands': 'Staff of the Woodlands' }

function itemName(name, category) {
  const full = fullItemName(name, category)
  return ITEM_NAMES[full] ?? full
}

function fullItemName(name, category) {
  if (category === 'Ring' && !/\brings?\b/i.test(name)) return `Ring of ${name}`
  if (category === 'Rod' && !/\brods?\b/i.test(name)) return `Rod of ${name}`
  if (category === 'Staff' && !/\bstaff(s|ves)?\b/i.test(name)) return `Staff of ${name}`
  return name
}

/** "Faint conjuration; CL 5th; Craft Wondrous Item, _x_; Price 1,000 gp; Weight 1 lb." */
function auraFields(text) {
  const parts = plain(text).split(/;\s*/)
  const get = (re) => parts.find((p) => re.test(p))
  const price = get(/^(Market )?Price\b/)?.replace(/^(Market )?Price:?\s*/, '').replace(/\.$/, '') ?? ''
  const cl = /CL\s*(\d+)/.exec(text)
  return {
    aura: parts[0] ?? '',
    casterLevel: cl ? Number(cl[1]) : null,
    construction: get(/^(Craft|Forge|Brew|Scribe|creator)/) ?? '',
    price,
    priceGp: (() => {
      const m = /([\d,]+)\s*gp/.exec(price)
      return m ? Number(m[1].replace(/,/g, '')) : 0
    })(),
    weight: get(/^Weight\b/)?.replace(/^Weight:?\s*/, '').replace(/\.$/, '') ?? ''
  }
}

function buildItems() {
  const files = fs.readdirSync(path.join(srcDir, 'magic-items')).filter((f) => /^magic-items-(ii|iii|iv|v|vi)-.*\.md$/.test(f))
  const items = []
  for (const f of files.sort()) {
    let category = null
    let cur = null
    const finish = () => {
      if (cur) {
        const name = itemName(cur.name, cur.category)
        const info = cur.aura ? auraFields(cur.aura) : { aura: '', casterLevel: null, construction: '', price: '', priceGp: 0, weight: '' }
        items.push({
          slug: slugify(name),
          name,
          category: cur.category,
          rarity: '',
          attunement: '',
          subtitle: [cur.category, info.aura && `${info.aura}${info.casterLevel ? `, CL ${info.casterLevel}` : ''}`].filter(Boolean).join(' · '),
          desc: cur.desc.join('\n\n'),
          variants: [],
          ...info
        })
      }
      cur = null
    }
    for (const b of blocks(read(`magic-items/${f}`))) {
      if (b.type === 'h') {
        finish()
        const hit = ITEM_SECTIONS.find(([re]) => re.test(b.text))
        if (hit) category = hit[1]
        else if (b.level <= 2 || /Descriptions|^Specific|Artifacts/.test(b.text)) category = null
        if (/^Potion Descriptions/.test(b.text)) category = 'Potion'
        continue
      }
      if (!category) continue
      if (b.type === 'table') {
        if (category === 'Potion') {
          // "Cure light wounds (potion) | 50 gp" rows of the potion table.
          for (const r of tableRows(b.html)) {
            const cells = r.map((c) => c.text)
            const price = cells[4]
            const m = /^(.*?)\s*\((potion|oil)\)\s*$/i.exec(cells[3] ?? '')
            if (!m || !price || !/gp/.test(price)) continue
            const spell = m[1].trim()
            const kind = m[2].toLowerCase() === 'oil' ? 'Oil' : 'Potion'
            const name = `${kind} of ${spell.replace(/\b\w/g, (c) => c.toUpperCase())}`
            items.push({
              slug: slugify(name),
              name,
              category: 'Potion',
              rarity: '',
              attunement: '',
              subtitle: `${kind} · random roll ${[cells[0], cells[1], cells[2]].map((c, i) => (c && c !== '—' ? `${['minor', 'medium', 'major'][i]} ${c}` : '')).filter(Boolean).join(', ')}`,
              desc: `Drinking this ${kind.toLowerCase()} (or applying it, for an oil) has the effect of the spell ${spell}.`,
              variants: [],
              aura: '',
              casterLevel: null,
              construction: 'Brew Potion',
              price,
              priceGp: Number(/([\d,]+)\s*gp/.exec(price)?.[1].replace(/,/g, '') ?? 0),
              weight: ''
            })
          }
        } else if (cur) cur.desc.push(markdownTable(b.html))
        continue
      }
      const entry = /^\*\*([^*]{2,80}?):\*\*\s*([\s\S]*)$/.exec(b.raw)
      if (entry && category !== 'Potion') {
        finish()
        cur = { name: plain(entry[1]), category, desc: entry[2] ? [plain(entry[2])] : [], aura: '' }
        continue
      }
      if (!cur) continue
      if (AURA_RE.test(b.raw) && /(CL\s*\d+|Price)/.test(b.raw)) {
        cur.aura = b.raw
        finish()
        continue
      }
      cur.desc.push(plain(b.raw))
    }
    finish()
  }
  const seen = new Set()
  return items.filter((i) => i.slug && !seen.has(i.slug) && seen.add(i.slug)).sort((a, b) => a.name.localeCompare(b.name))
}

/* --------------------------------- Output -------------------------------- */

/**
 * Text that names a book (Product Identity under the OGL) is rewritten: the SRD 3.5 still has one
 * page reference to a core rulebook. The build fails if any such title is left.
 */
const TEXT_FIXES = [[/\s*\(after that, refer to the drowning rules on page 304 of the Dungeon Master\s*['’]s Guide\)/g, ' (after that, it begins to drown)']]
const PRODUCT_IDENTITY = /Dungeons\s*&\s*Dragons|\bD&D\b|Dungeon Master|Player['’]s Handbook|Monster Manual|Wizards of the Coast|d20 System/i
const clean = (json) => {
  const out = TEXT_FIXES.reduce((s, [re, to]) => s.replace(re, to), json)
  const left = PRODUCT_IDENTITY.exec(out)
  if (left) throw new Error(`Product Identity left in the SRD text: ${out.slice(Math.max(0, left.index - 60), left.index + 60)}`)
  return out
}

const monsters = buildMonsters()
const spells = buildSpells()
const items = buildItems()
fs.writeFileSync(path.join(outDir, 'srd-3.5.json'), clean(JSON.stringify(monsters)))
fs.writeFileSync(path.join(outDir, 'compendium-3.5.json'), clean(JSON.stringify({ edition: '3.5', spells, items })))
console.log(`${monsters.length} monsters, ${spells.length} spells, ${items.length} magic items`)
