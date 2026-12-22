import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CharacterRecord, LootItemRecord } from '../src/shared/domain'
import {
  CLIENT_MESSAGE_MAX,
  addressKind,
  cleanPlayerName,
  frameAssetPaths,
  inviteLink,
  isGameAssetPath,
  parseAddress,
  parseInvite,
  readClientMessage,
  readHostMessage,
  type GameInvite
} from '../src/shared/gameProtocol'
import { BLANK_FRAME, type PlayerFrame } from '../src/shared/playerView'
import { emptySheet } from '../src/shared/pcSheet'
import { emptySpellcasting } from '../src/shared/spellcasting'
import { MessageReader, RateLimit, WireError, encodeMessage } from '../src/main/services/gameWire'
import { HostIdentityStore, certFromText, certToText, checkHostIdentity, createHostIdentity } from '../src/main/services/hostIdentity'
import { HostDataStore, JoinedGamesStore } from '../src/main/services/gameStores'
import { buildPlayerSheet } from '../src/renderer/lib/playerSheet'

const CODE = 'AAAAAAAAAAAAAAAAAAAAAA'
const CERT = certToText(createHostIdentity().cert)
const invite: GameInvite = {
  v: 1,
  game: 'The Salt Road',
  character: 'Brindle',
  addresses: [
    { host: '192.168.1.20', port: 47610 },
    { host: '100.101.102.103', port: 47610 }
  ],
  code: CODE,
  cert: CERT
}

describe('invite links', () => {
  it('round-trips and is found inside a pasted chat message', () => {
    const link = inviteLink(invite)
    expect(link.startsWith('realmforge://join?')).toBe(true)
    expect(parseInvite(link)).toEqual(invite)
    expect(parseInvite(`hey, join with this: ${link} see you at 7`)).toEqual(invite)
    expect(parseInvite(`<${link}>`)).toEqual(invite)
  })

  it('accepts IPv6 addresses and carries the certificate whole', () => {
    const v6 = { ...invite, addresses: [{ host: 'fd7a:115c:a1e0::1', port: 47610 }] }
    const parsed = parseInvite(inviteLink(v6))
    expect(parsed?.addresses).toEqual([{ host: 'fd7a:115c:a1e0::1', port: 47610 }])
    expect(parsed?.cert).toBe(CERT)
    expect(certFromText(parsed?.cert)).toContain('BEGIN CERTIFICATE')
    expect(inviteLink(invite).length).toBeLessThan(800)
  })

  it('refuses links with a bad code, certificate or addresses, and host names', () => {
    const link = inviteLink(invite)
    expect(parseInvite(link.replace(CODE, 'short'))).toBeNull()
    expect(parseInvite(link.replace(CERT, 'XY'))).toBeNull()
    expect(parseInvite(link.replace(/&cert=[^&]+/, ''))).toBeNull()
    expect(parseInvite(link.replace(/at=[^&]+/, 'at=evil.example.com%3A443'))).toBeNull()
    expect(parseInvite(link.replace(/at=[^&]+/, 'at=192.168.1.20%3A80'))).toBeNull()
    expect(parseInvite('https://example.com/?code=x')).toBeNull()
    expect(parseInvite(42)).toBeNull()
  })

  it('cleans the names shown before joining', () => {
    const odd = parseInvite(inviteLink({ ...invite, game: 'Salt\u202eRoad\u0007', character: '' }))
    expect(odd?.game).toBe('SaltRoad')
    expect(odd?.character).toBe('?')
    expect(cleanPlayerName('  Pip\n ')).toBe('Pip')
    expect(cleanPlayerName('x'.repeat(100))).toHaveLength(40)
  })

  it('reads addresses and labels networks', () => {
    expect(parseAddress('10.0.0.5:5000')).toEqual({ host: '10.0.0.5', port: 5000 })
    expect(parseAddress('[::1]:5000')).toEqual({ host: '::1', port: 5000 })
    expect(parseAddress('10.0.0.5:99999')).toBeNull()
    expect(parseAddress('300.0.0.1:5000')).toBeNull()
    expect(addressKind('100.70.1.2', 'IPv4')).toBe('private')
    expect(addressKind('192.168.0.4', 'IPv4')).toBe('home')
    expect(addressKind('172.20.0.4', 'IPv4')).toBe('home')
    expect(addressKind('127.0.0.1', 'IPv4')).toBe('loopback')
    expect(addressKind('8.8.8.8', 'IPv4')).toBe('other')
    expect(addressKind('fd7a:115c:a1e0:ab12::1', 'IPv6')).toBe('private')
  })
})

describe('messages', () => {
  it('accepts a hello with exactly one credential', () => {
    expect(readClientMessage({ t: 'hello', v: 1, name: 'Pip', invite: CODE })).toEqual({ t: 'hello', v: 1, name: 'Pip', invite: CODE })
    const device = { id: 'dev-12345', secret: 'b'.repeat(43) }
    expect(readClientMessage({ t: 'hello', v: 1, name: 'Pip', device })).toMatchObject({ device })
    expect(readClientMessage({ t: 'hello', v: 1, name: 'Pip' })).toBeNull()
    expect(readClientMessage({ t: 'hello', v: 1, name: 'Pip', invite: CODE, device })).toBeNull()
    expect(readClientMessage({ t: 'hello', v: '1', name: 'Pip', invite: CODE })).toBeNull()
    expect(readClientMessage({ t: 'hello', v: 1, name: 'Pip', invite: 'x' })).toBeNull()
  })

  it('only lets players ask for world files under maps, tokens or handouts', () => {
    expect(readClientMessage({ t: 'asset', path: 'maps/a.png' })).toEqual({ t: 'asset', path: 'maps/a.png' })
    for (const p of ['world.db', 'backups/x.rfworld', 'maps/../world.db', '../maps/a.png', 'maps\\a.png', 'C:/maps/a.png', 'maps/', 'maps//a.png'])
      expect(isGameAssetPath(p)).toBe(false)
    expect(readClientMessage({ t: 'shell', cmd: 'x' })).toBeNull()
    expect(readClientMessage(null)).toBeNull()
  })

  it('checks what the host sends', () => {
    expect(readHostMessage({ t: 'frame', frame: BLANK_FRAME, you: null, controls: null, shared: [] })).toEqual({ t: 'frame', frame: BLANK_FRAME, you: null, controls: null, shared: [] })
    expect(readHostMessage({ t: 'frame', frame: { scene: { kind: 'evil' } }, you: null, controls: null, shared: [] })).toBeNull()
    expect(readHostMessage({ t: 'refused', reason: 'version' })).toEqual({ t: 'refused', reason: 'version' })
    expect(readHostMessage({ t: 'refused', reason: 'other' })).toBeNull()
    expect(readHostMessage({ t: 'asset', path: 'maps/a.png', seq: 0, last: true, size: 3, data: 'YWJj' })).toMatchObject({ size: 3 })
    expect(readHostMessage({ t: 'asset', path: 'maps/a.png', seq: 0, last: true, size: 3, data: '<script>' })).toBeNull()
  })

  it('lists only the files a frame shows', () => {
    const frame: PlayerFrame = {
      ...BLANK_FRAME,
      scene: { kind: 'handout', id: 'h', title: 'Letter', imagePath: 'handouts/l.png', text: '' },
      party: [{ id: 'p', name: 'Pip', portraitPath: 'tokens/p.png', hp: { current: 1, max: 1, temp: 0 }, health: 'unhurt', conditions: [], concentration: null }]
    }
    expect(frameAssetPaths(frame).sort()).toEqual(['handouts/l.png', 'tokens/p.png'])
  })
})

describe('wire framing', () => {
  it('splits and joins messages across chunks', () => {
    const r = new MessageReader(1024)
    const bytes = Buffer.concat([encodeMessage({ a: 1 }), encodeMessage({ b: 'two' })])
    const out: unknown[] = []
    for (let i = 0; i < bytes.length; i += 3) out.push(...r.push(bytes.subarray(i, i + 3)))
    expect(out).toEqual([{ a: 1 }, { b: 'two' }])
    expect(r.buffered).toBe(0)
  })

  it('refuses oversized, empty and non-JSON messages before reading them', () => {
    const big = Buffer.alloc(4)
    big.writeUInt32BE(CLIENT_MESSAGE_MAX + 1)
    expect(() => new MessageReader(CLIENT_MESSAGE_MAX).push(big)).toThrow(WireError)
    expect(() => new MessageReader(100).push(Buffer.alloc(4))).toThrow(WireError)
    const bad = Buffer.from('xxxx')
    const head = Buffer.alloc(4)
    head.writeUInt32BE(4)
    expect(() => new MessageReader(100).push(Buffer.concat([head, bad]))).toThrow(WireError)
  })

  it('limits the message rate', () => {
    let t = 0
    const rl = new RateLimit(3, 1, () => t)
    expect([rl.take(), rl.take(), rl.take(), rl.take()]).toEqual([true, true, true, false])
    t = 1000
    expect(rl.take()).toBe(true)
    expect(rl.take()).toBe(false)
  })
})

/** Stands in for the OS keychain: reversible, but not plain text. */
const testCipher = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from(Buffer.from(s, 'utf8').toString('base64').split('').reverse().join(''), 'utf8'),
  decryptString: (b: Buffer) => Buffer.from(b.toString('utf8').split('').reverse().join(''), 'base64').toString('utf8')
}
const noCipher = { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-game-'))

describe('host identity', () => {
  it('makes a self-signed certificate the TLS stack accepts', () => {
    const id = createHostIdentity()
    const x = new crypto.X509Certificate(id.cert)
    expect(x.verify(x.publicKey)).toBe(true)
    expect(x.checkPrivateKey(crypto.createPrivateKey(id.key))).toBe(true)
    expect(x.fingerprint256.replace(/:/g, '')).toBe(id.fingerprint)
    expect(x.subject).toContain('RealmForge')
    expect(Date.parse(x.validTo)).toBeGreaterThan(Date.now() + 19 * 365 * 24 * 3600 * 1000)
    expect(checkHostIdentity(id)?.fingerprint).toBe(id.fingerprint)
    expect(checkHostIdentity({ key: createHostIdentity().key, cert: id.cert })).toBeNull()
    // Valid from long before it is made, for players whose clock runs behind.
    expect(Date.parse(x.validFrom)).toBeLessThanOrEqual(Date.UTC(2020, 0, 1))
  })

  it('reads only a whole certificate from an invite', () => {
    const id = createHostIdentity()
    const text = certToText(id.cert)
    expect(new crypto.X509Certificate(certFromText(text)!).fingerprint256.replace(/:/g, '')).toBe(id.fingerprint)
    expect(certFromText(text.slice(0, -8))).toBeNull()
    expect(certFromText(`${text}AAAA`)).toBeNull()
    expect(certFromText('A'.repeat(500))).toBeNull()
    expect(certFromText(42)).toBeNull()
  })

  it('keeps the identity encrypted on disk, or in memory without OS encryption', () => {
    const dir = tmp()
    const file = path.join(dir, 'game-host.bin')
    const a = new HostIdentityStore(file, testCipher).get()
    expect(fs.readFileSync(file).toString('utf8')).not.toContain('PRIVATE KEY')
    expect(new HostIdentityStore(file, testCipher).get().fingerprint).toBe(a.fingerprint)
    const memFile = path.join(dir, 'none.bin')
    const m = new HostIdentityStore(memFile, noCipher)
    expect(m.get().fingerprint).toBe(m.get().fingerprint)
    expect(fs.existsSync(memFile)).toBe(false)
  })
})

describe('stores', () => {
  it('keeps pairings per world and campaign, outside the world', () => {
    const file = path.join(tmp(), 'game-hosting.json')
    const s = new HostDataStore(file)
    const data = s.get('w1', 'c1')
    data.devices.push({ id: 'dev-12345', name: 'Pip', characterId: 'pc1', secretHash: 'a'.repeat(64), pairedAt: 1, lastSeen: null })
    data.askEveryTime = true
    s.save('w1', 'c1', data)
    expect(s.get('w1', 'c1').devices).toHaveLength(1)
    expect(s.get('w1', 'c1').askEveryTime).toBe(true)
    expect(s.get('w1', 'c2').devices).toHaveLength(0)
    s.forget('w1', 'c1')
    expect(s.get('w1', 'c1').devices).toHaveLength(0)
  })

  it('stores a joined game with its secret encrypted', () => {
    const file = path.join(tmp(), 'joined-games.json')
    const s = new JoinedGamesStore(file, testCipher)
    const secret = 'S'.repeat(43)
    const g = s.put({ game: 'The Salt Road', character: 'Brindle', addresses: invite.addresses, cert: CERT, device: { id: 'dev-12345', secret }, name: 'Pip', lastJoined: 5 })
    expect(fs.readFileSync(file, 'utf8')).not.toContain(secret)
    expect(new JoinedGamesStore(file, testCipher).get(g.id)?.device.secret).toBe(secret)
    // The same game and character replaces the old entry.
    s.put({ game: 'The Salt Road', character: 'Brindle', addresses: invite.addresses, cert: CERT, device: { id: 'dev-99999', secret }, name: 'Pip', lastJoined: 6 })
    expect(s.list()).toHaveLength(1)
    s.remove(g.id)
    expect(s.list()).toHaveLength(0)
    const mem = new JoinedGamesStore(path.join(tmp(), 'x.json'), noCipher)
    mem.put({ game: 'G', character: 'C', addresses: invite.addresses, cert: CERT, device: { id: 'dev-12345', secret }, name: '', lastJoined: 0 })
    expect(mem.list()).toHaveLength(1)
  })
})

describe('a player’s own sheet', () => {
  const pc = {
    id: 'pc1', campaignId: 'c1', name: 'Brindle', player: 'Sam', species: 'Halfling', classes: 'Wizard 3', level: 3,
    ac: 12, hpMax: 16, hpCurrent: 0, hpTemp: 0, speed: 25, initiativeBonus: 2, passivePerception: 11, passiveInsight: 11,
    passiveInvestigation: 14, spellSaveDc: 13, senses: '', abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 },
    xp: 900, coins: { pp: 0, gp: 12, ep: 0, sp: 3, cp: 0 }, inspiration: false, exhaustion: 0, conditions: ['Prone'],
    notes: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'DM SECRET: cursed by the lich' }] }] },
    portraitPath: 'tokens/b.png',
    spellcasting: { ...emptySpellcasting(), slots: [4, 2, 0, 0, 0, 0, 0, 0, 0], used: [1, 0, 0, 0, 0, 0, 0, 0, 0], spells: [{ ref: null, name: 'Shield', level: 1, prepared: true, concentration: false }] },
    sheet: { ...emptySheet(), languages: ['Common'], deathSaves: { success: 1, fail: 2, stable: false, optionUsed: false } },
    overlay: null, sortOrder: 0, createdAt: 0, updatedAt: 0
  } as unknown as CharacterRecord
  const loot = [
    { id: 'l1', ownerId: 'pc1', name: 'Rope', qty: 1, attuned: false, notes: 'DM SECRET: trapped', sortOrder: 0 },
    { id: 'l2', ownerId: 'pc2', name: 'Other PC item', qty: 1, attuned: false, notes: '', sortOrder: 0 },
    { id: 'l3', ownerId: null, name: 'Stash gem', qty: 1, attuned: false, notes: '', sortOrder: 0 }
  ] as unknown as LootItemRecord[]

  it('has the character in full but no notes and only what they carry', () => {
    const s = buildPlayerSheet(pc, loot, { xpMode: 'xp', deathSaves: true })
    expect(JSON.stringify(s)).not.toContain('DM SECRET')
    expect(s.items).toEqual([{ name: 'Rope', qty: 1, attuned: false }])
    expect(s.slots).toEqual([{ level: 1, max: 4, used: 1 }, { level: 2, max: 2, used: 0 }])
    expect(s.deathSaves).toEqual({ success: 1, fail: 2, stable: false })
    expect(s.xp).toBe(900)
    expect('player' in s).toBe(false)
  })

  it('follows milestone XP and secret death saves', () => {
    const s = buildPlayerSheet(pc, loot, { xpMode: 'milestone', deathSaves: false })
    expect(s.xp).toBeNull()
    expect(s.deathSaves).toBeNull()
  })
})
