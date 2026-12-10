import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyRoleplay } from '@shared/domain'
import { emptyBundle } from '@shared/importBundle'
import { fromReview, kindOptions, reviewSummary, toReview, type ExistingNames } from '@renderer/lib/importReview'
import { SecretStore, type SecretCipher } from '../src/main/services/secretStore'

const none = (): ExistingNames => ({ wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set() })

function sample() {
  const b = emptyBundle('Doc')
  b.wiki.push({ title: 'Sildar Hallwinter', type: 'lore', parent: null, fields: {}, tags: ['ally'], content: 'A knight of the **Lords’ Alliance**.', inventory: [] })
  b.creatures.push({ name: 'Goblin', kind: 'monster', roleplay: emptyRoleplay(), stats: null, notes: 'Sneaky.', tags: [] })
  b.tables.push({ name: 'Rumors', dice: 'd4', folder: '', description: '', entries: [{ text: 'A', weight: 2 }, { text: 'B', weight: 2 }] })
  return b
}

describe('import review rows', () => {
  it('round-trips a bundle and converts changed kinds', () => {
    const items = toReview(sample(), [{ name: 'Sildar Hallwinter', kind: 'lore', confidence: 'low', reason: 'no keywords' }], none())
    expect(items.map((i) => i.kind)).toEqual(['monster', 'lore', 'table'])
    expect(items[1]!.confidence).toBe('low')

    // The DM decides the lore page is really an NPC, and renames the monster.
    items[1] = { ...items[1]!, kind: 'npc' }
    items[0] = { ...items[0]!, name: 'Goblin Boss' }
    const out = fromReview(items, 'Doc')
    expect(out.wiki).toHaveLength(0)
    expect(out.creatures.map((c) => [c.name, c.kind])).toEqual([
      ['Goblin Boss', 'monster'],
      ['Sildar Hallwinter', 'npc']
    ])
    expect(out.creatures[1]!.notes).toContain('Lords’ Alliance')
    expect(out.creatures[1]!.tags).toEqual(['ally'])
    expect(out.tables[0]!.entries).toHaveLength(2)
  })

  it('unticks entries that already exist and skips unticked/unnamed rows', () => {
    const existing = none()
    existing.creature.add('goblin')
    const items = toReview(sample(), [], existing)
    expect(items[0]!.exists).toBe(true)
    expect(items[0]!.include).toBe(false)
    items[2] = { ...items[2]!, name: '  ' }
    const out = fromReview(items, 'Doc')
    expect(out.creatures).toHaveLength(0)
    expect(out.tables).toHaveLength(0)
    expect(out.wiki.map((w) => w.title)).toEqual(['Sildar Hallwinter'])
  })

  it('turns a page into a quest with a summary from its first sentence', () => {
    const items = toReview(sample(), [], none())
    items[1] = { ...items[1]!, kind: 'quest', text: 'Rescue Sildar from the goblins. He was taken on the road.' }
    const q = fromReview(items, 'Doc').quests[0]!
    expect(q.title).toBe('Sildar Hallwinter')
    expect(q.summary).toBe('Rescue Sildar from the goblins.')
    expect(q.status).toBe('rumor')
  })

  it('limits kind options for tables and maps, and summarises rows', () => {
    expect(kindOptions('table')).toEqual(['table'])
    expect(kindOptions('npc')).toContain('location')
    const items = toReview(sample(), [], none())
    expect(reviewSummary(items[2]!)).toBe('d4 · 2 entries')
  })
})

describe('SecretStore', () => {
  const fake = (available: boolean): SecretCipher => ({
    isEncryptionAvailable: () => available,
    encryptString: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
    decryptString: (d) => Buffer.from([...d].map((b) => b ^ 0x5a)).toString()
  })

  it('stores the key encrypted and forgets it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-secret-'))
    const file = path.join(dir, 'key.bin')
    const store = new SecretStore(file, fake(true))
    expect(store.get()).toBeNull()
    expect(store.set('sk-ant-test-123456789')).toEqual({ persisted: true })
    expect(fs.readFileSync(file).toString()).not.toContain('sk-ant')
    expect(new SecretStore(file, fake(true)).get()).toBe('sk-ant-test-123456789')
    store.set(null)
    expect(fs.existsSync(file)).toBe(false)
    expect(store.get()).toBeNull()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('keeps the key in memory only when OS encryption is unavailable', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-secret-'))
    const file = path.join(dir, 'key.bin')
    const store = new SecretStore(file, fake(false))
    expect(store.set('sk-ant-test-123456789')).toEqual({ persisted: false })
    expect(store.get()).toBe('sk-ant-test-123456789')
    expect(store.persisted).toBe(false)
    expect(fs.existsSync(file)).toBe(false)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
