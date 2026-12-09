/**
 * Converts the 5e-bits/5e-database monster JSON (SRD 5.1 / 5.2, CC-BY-4.0) into the
 * compact `SrdMonster[]` format bundled with the app (src/renderer/data/srd-*.json).
 *
 * Usage: node scripts/build-srd.mjs <5e-SRD-Monsters.json> <out.json>
 * Source: https://github.com/5e-bits/5e-database (src/2014/en and src/2024/en)
 */
import fs from 'node:fs'

const [, , input, output] = process.argv
if (!input || !output) {
  console.error('Usage: node scripts/build-srd.mjs <in.json> <out.json>')
  process.exit(1)
}

const ABIL = { STR: 'str', DEX: 'dex', CON: 'con', INT: 'int', WIS: 'wis', CHA: 'cha' }

const fmtCr = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr))
const fmtMod = (n) => (n >= 0 ? `+${n}` : `${n}`)
const fmtFormula = (s) => (s ?? '').replace(/\s*([+-])\s*/g, ' $1 ').trim()
const list = (arr) => (arr ?? []).map((x) => (typeof x === 'string' ? x : x.name)).join(', ')

function acNote(ac) {
  switch (ac.type) {
    case 'natural':
      return 'natural armor'
    case 'armor':
      return (ac.armor ?? []).map((a) => a.name.toLowerCase()).join(', ')
    case 'spell':
      return ac.spell ? `with ${ac.spell.name.toLowerCase()}` : ''
    case 'condition':
      return ac.condition ? `while ${ac.condition.name.toLowerCase()}` : ''
    default:
      return ac.desc ?? ''
  }
}

function speed(sp) {
  const parts = []
  if (sp.walk) parts.push(sp.walk)
  for (const k of ['burrow', 'climb', 'fly', 'swim']) {
    if (sp[k]) parts.push(`${k} ${sp[k]}${k === 'fly' && sp.hover ? ' (hover)' : ''}`)
  }
  return parts.join(', ') || '0 ft.'
}

function senses(s) {
  const parts = []
  for (const [k, v] of Object.entries(s)) {
    if (k === 'passive_perception') continue
    parts.push(`${k} ${v}`)
  }
  if (s.passive_perception != null) parts.push(`passive Perception ${s.passive_perception}`)
  return parts.join(', ')
}

function usageSuffix(u) {
  if (!u) return ''
  if (u.type === 'per day') return ` (${u.times}${u.times_in_lair ? `, or ${u.times_in_lair} in Lair` : ''}/Day)`
  if (u.type === 'recharge on roll') return u.min_value >= 6 ? ' (Recharge 6)' : ` (Recharge ${u.min_value}–6)`
  if (u.type === 'recharge after rest') {
    const rests = (u.rest_types ?? []).map((r) => r[0].toUpperCase() + r.slice(1))
    return ` (Recharges after a ${rests.join(' or ')} Rest)`
  }
  return ''
}

const entries = (arr) =>
  (arr ?? []).map((a) => {
    const suffix = usageSuffix(a.usage)
    const name = suffix && !a.name.includes('(') ? a.name + suffix : a.name
    return { name, desc: (a.desc ?? '').trim() }
  })

function convert(m) {
  const saves = {}
  const skills = []
  for (const p of m.proficiencies ?? []) {
    const n = p.proficiency.name
    if (n.startsWith('Saving Throw: ')) saves[ABIL[n.slice(14)]] = p.value
    else if (n.startsWith('Skill: ')) skills.push(`${n.slice(7)} ${fmtMod(p.value)}`)
  }
  const ac = m.armor_class[0] ?? { value: 10 }
  return {
    slug: m.index,
    name: m.name,
    stats: {
      size: m.size,
      type: m.subtype ? `${m.type} (${m.subtype})` : m.type,
      alignment: m.alignment,
      ac: ac.value,
      acNote: acNote(ac),
      hp: m.hit_points,
      hpFormula: fmtFormula(m.hit_points_roll || m.hit_dice),
      speed: speed(m.speed),
      abilities: {
        str: m.strength,
        dex: m.dexterity,
        con: m.constitution,
        int: m.intelligence,
        wis: m.wisdom,
        cha: m.charisma
      },
      saves,
      skills: skills.join(', '),
      vulnerabilities: list(m.damage_vulnerabilities),
      resistances: list(m.damage_resistances),
      immunities: list(m.damage_immunities),
      conditionImmunities: list(m.condition_immunities),
      senses: senses(m.senses ?? {}),
      languages: m.languages || '—',
      cr: fmtCr(m.challenge_rating),
      traits: entries(m.special_abilities),
      actions: entries(m.actions),
      bonusActions: entries(m.bonus_actions),
      reactions: entries(m.reactions),
      legendaryActions: entries(m.legendary_actions),
      legendaryCount: 3
    }
  }
}

const data = JSON.parse(fs.readFileSync(input, 'utf8'))
const out = data.map(convert).sort((a, b) => a.name.localeCompare(b.name))
fs.writeFileSync(output, JSON.stringify(out))
console.log(`${out.length} monsters → ${output} (${(fs.statSync(output).size / 1024).toFixed(0)} KB)`)
