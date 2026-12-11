import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { notesToBundle, obsidianToMarkdown, parseFrontMatter } from '../src/renderer/lib/notesImport'
import { readNotesFolder } from '../src/main/ipc/importer'
import { markdownLinkNames } from '../src/shared/markdown'

describe('notes folder import', () => {
  it('parses front matter', () => {
    const { data, body } = parseFrontMatter('---\ntype: npc\ntags: [villain, "red"]\naliases:\n  - Glass\n---\n# Hi')
    expect(data).toEqual({ type: 'npc', tags: ['villain', 'red'], aliases: ['Glass'] })
    expect(body).toBe('# Hi')
  })

  it('rewrites Obsidian markdown', () => {
    const md = obsidianToMarkdown(
      'See [[World/Phandalin#Inns|the inn]] and [[Glasstaff]]. ![[map.png]] ![[Lore]]\n> [!warning] Danger\n- [ ] find the cave\n%%secret%% ==bold== [site](https://x.y) #todo'
    )
    expect(md).toContain('[[Phandalin|the inn]]')
    expect(md).toContain('[[Glasstaff]]')
    expect(md).not.toContain('map.png')
    expect(md).toContain('[[Lore]]')
    expect(md).toContain('> Danger')
    expect(md).toContain('- find the cave')
    expect(md).not.toContain('secret')
    expect(md).toContain('**bold**')
    expect(md).toContain('site')
    expect(md).not.toContain('https')
    expect(md).not.toContain('#todo')
  })

  it('turns a vault into a bundle', () => {
    const notes = [
      { path: 'Phandalin/Phandalin.md', text: '# Phandalin\nA frontier town. Run by [[Harbin Wester]].' },
      { path: 'Phandalin/Stonehill Inn.md', text: '---\ntype: shop\n---\nA modest inn.' },
      { path: 'NPCs/Harbin Wester.md', text: '---\nrole: Townmaster\nrace: human\n---\nA fat, pompous old fool.' },
      {
        path: 'Bestiary/Nothic.md',
        text: '## Nothic\n*Medium aberration, neutral evil*\n**Armor Class** 15 (natural armor)\n**Hit Points** 45 (6d8 + 18)\n**Speed** 30 ft.\n\nSTR DEX CON INT WIS CHA\n14 (+2) 16 (+3) 16 (+3) 13 (+1) 10 (+0) 8 (-1)\n\n**Challenge** 2 (450 XP)\n\n### Actions\n***Claw.*** Melee Weapon Attack: +4 to hit.'
      },
      { path: 'Quests/Find Cragmaw Castle.md', text: '---\nstatus: active\ngiver: "[[Harbin Wester]]"\n---\nFind the castle of King Grol.\n\n- [x] Talk to Harbin\n- [ ] Reach the castle' },
      { path: 'Lore/The Forge of Spells.md', text: 'Built by the Phandelver Pact. #lore' },
      { path: 'Factions/Lords Alliance.md', text: 'tags: none' },
      { path: 'Other/Phandalin.md', text: 'duplicate' }
    ]
    const { bundle, warnings } = notesToBundle(notes, 'Vault')
    expect(warnings.some((w) => w.includes('Two notes are called “Phandalin”'))).toBe(true)
    const wiki = Object.fromEntries(bundle.wiki.map((w) => [w.title, w]))
    expect(wiki['Phandalin']!.type).toBe('lore')
    expect(wiki['Stonehill Inn']).toMatchObject({ type: 'shop', parent: 'Phandalin' })
    expect(wiki['The Forge of Spells']!.type).toBe('lore')
    expect(wiki['Lords Alliance']!.type).toBe('faction')
    expect(markdownLinkNames(wiki['Phandalin']!.content)).toEqual(['Harbin Wester'])
    expect(wiki['Phandalin']!.content.startsWith('A frontier town')).toBe(true)
    const harbin = bundle.creatures.find((c) => c.name === 'Harbin Wester')!
    expect(harbin).toMatchObject({ kind: 'npc', stats: null })
    expect(harbin.roleplay).toMatchObject({ role: 'Townmaster', species: 'human' })
    const nothic = bundle.creatures.find((c) => c.name === 'Nothic')!
    expect(nothic.kind).toBe('monster')
    expect(nothic.stats).toMatchObject({ ac: 15, hp: 45, cr: '2' })
    const quest = bundle.quests[0]!
    expect(quest).toMatchObject({ title: 'Find Cragmaw Castle', status: 'active', giver: 'Harbin Wester', summary: 'Find the castle of King Grol.' })
    expect(quest.stages.map((s) => s.text)).toEqual(['Talk to Harbin', 'Reach the castle'])
  })

  it('reads a folder on disk, skipping hidden folders', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-notes-'))
    try {
      fs.mkdirSync(path.join(dir, '.obsidian'))
      fs.writeFileSync(path.join(dir, '.obsidian', 'app.md'), 'x')
      fs.mkdirSync(path.join(dir, 'NPCs'))
      fs.writeFileSync(path.join(dir, 'NPCs', 'Sildar.md'), 'A knight.')
      fs.writeFileSync(path.join(dir, 'image.png'), 'x')
      fs.writeFileSync(path.join(dir, 'Home.md'), 'Start here.')
      const res = readNotesFolder(dir)
      expect(res.kind).toBe('notes')
      if (res.kind !== 'notes') return
      expect(res.notes.map((n) => n.path)).toEqual(['Home.md', 'NPCs/Sildar.md'])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
