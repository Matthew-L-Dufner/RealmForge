/**
 * Converts the 5e-bits/5e-database spell and magic item JSON (SRD 5.1 / 5.2, CC-BY-4.0) into the
 * compact compendium bundled with the app (src/renderer/data/compendium-*.json).
 *
 * Usage: node scripts/build-compendium.mjs <edition 5.1|5.2> <Spells.json> <Magic-Items.json> <out.json>
 * Source: https://github.com/5e-bits/5e-database (src/2014/en and src/2024/en)
 */
import fs from 'node:fs'

const [, , edition, spellsIn, itemsIn, output] = process.argv
if (!['5.1', '5.2'].includes(edition) || !spellsIn || !itemsIn || !output) {
  console.error('Usage: node scripts/build-compendium.mjs <5.1|5.2> <Spells.json> <Magic-Items.json> <out.json>')
  process.exit(1)
}

/** Ids stay within `[a-z0-9-]` ("stone-of-good-luck-(luckstone)" → "stone-of-good-luck-luckstone"). */
const slug = (index) => String(index).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** Paragraphs separated by a blank line; table rows stay on consecutive lines. */
function text(v) {
  const parts = Array.isArray(v) ? v : String(v ?? '').split(/\n\s*/)
  const out = []
  for (const raw of parts) {
    const p = String(raw).replace(/\s+$/g, '').replace(/^\s+/g, '')
    if (!p) continue
    const prev = out[out.length - 1]
    // Consecutive table rows form one block.
    if (p.startsWith('|') && prev?.split('\n').pop()?.startsWith('|')) out[out.length - 1] = `${prev}\n${p}`
    else out.push(p)
  }
  return out.join('\n\n')
}

function spell(s) {
  const comps = (s.components ?? []).join(', ')
  return {
    slug: slug(s.index),
    name: s.name,
    level: s.level,
    school: s.school?.name ?? '',
    castingTime: s.casting_time ?? '',
    range: s.range ?? '',
    components: s.material ? `${comps} (${s.material.replace(/\.$/, '')})` : comps,
    duration: s.duration ?? '',
    concentration: !!s.concentration,
    ritual: !!s.ritual,
    classes: (s.classes ?? []).map((c) => c.name),
    desc: text(s.desc ?? s.description),
    higherLevel: text(s.higher_level)
  }
}

const CATEGORY = {
  'Wondrous Items': 'Wondrous Item',
  Weapons: 'Weapon',
  Rings: 'Ring',
  Potions: 'Potion',
  Wands: 'Wand',
  Staffs: 'Staff'
}

function item(m) {
  const lines = text(m.desc).split('\n\n')
  // The first paragraph is the item line: "Wondrous item, rare (requires attunement)" (5.1)
  // or "Armor (Any Medium or Heavy, Except Hide Armor)" (5.2).
  const subtitle = lines[0] ?? ''
  const att = /\(requires attunement( by [^)]+)?\)/i.exec(subtitle)
  let attunement = edition === '5.2' ? (m.attunement ? 'requires attunement' : '') : att ? att[0].slice(1, -1) : ''
  if (edition === '5.2' && m.attunement && m['limited-to']) attunement = `requires attunement by a ${m['limited-to']}`
  const category = CATEGORY[m.equipment_category?.name] ?? m.equipment_category?.name ?? 'Wondrous Item'
  return {
    slug: slug(m.index),
    name: m.name,
    category,
    rarity: m.rarity?.name === 'Rarity Varies' ? 'Varies' : (m.rarity?.name ?? ''),
    attunement,
    subtitle,
    desc: lines.slice(1).join('\n\n'),
    variants: (m.variants ?? []).map((v) => slug(v.index))
  }
}

const byName = (a, b) => a.name.localeCompare(b.name)
const spells = JSON.parse(fs.readFileSync(spellsIn, 'utf8')).map(spell).sort(byName)
const items = JSON.parse(fs.readFileSync(itemsIn, 'utf8')).map(item).sort(byName)
fs.writeFileSync(output, JSON.stringify({ edition, spells, items }))
console.log(`${spells.length} spells, ${items.length} magic items → ${output} (${(fs.statSync(output).size / 1024).toFixed(0)} KB)`)
