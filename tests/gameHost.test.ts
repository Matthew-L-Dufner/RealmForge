import net from 'node:net'
import tls from 'node:tls'
import { afterEach, describe, expect, it } from 'vitest'
import { BLANK_FRAME, type PlayerFrame } from '../src/shared/playerView'
import {
  CLIENT_MESSAGE_MAX,
  DEFAULT_CONTROLS,
  GAME_PROTOCOL_VERSION,
  parseInvite,
  type ActStatus,
  type DeviceCredential,
  type HostActionRequest,
  type JoinStatus,
  type PlayerControlsView,
  type PlayerSheet,
  type SharedView
} from '../src/shared/gameProtocol'
import { GameClient, pinnedTls } from '../src/main/services/gameClient'
import { ACT_REFUSED, GameHost, emptyHostGameData, withShared, type GameHostOptions, type HostTiming, type JoinRequest } from '../src/main/services/gameHost'
import { MessageReader, encodeMessage } from '../src/main/services/gameWire'
import { certToText, createHostIdentity } from '../src/main/services/hostIdentity'

/**
 * A DM's host and players' clients in one process, over real TLS on 127.0.0.1. Synthetic
 * characters only.
 */
const identity = createHostIdentity()
const otherIdentity = createHostIdentity()
const LOCAL = '127.0.0.1'

const characters = [
  { id: 'pc1', name: 'Brindle' },
  { id: 'pc2', name: 'Valdorn' }
]
const sheetOf = (id: string): PlayerSheet =>
  ({
    id,
    name: characters.find((c) => c.id === id)!.name,
    hp: { current: 10, max: 10, temp: 0 },
    abilities: {},
    slots: [],
    spells: [],
    items: [{ name: `${id} gear`, qty: 1, attuned: false }],
    conditions: [],
    portraitPath: id === 'pc1' ? 'tokens/pc1.png' : null
  }) as unknown as PlayerSheet

const mapFrame: PlayerFrame = {
  ...BLANK_FRAME,
  scene: {
    kind: 'map', mapId: 'm1', name: 'Mill Ford', imagePath: 'maps/mill.png', width: 10, height: 10,
    grid: { gridType: 'none', gridVisible: false, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0 },
    fog: { enabled: false, shapes: [] }, pins: [], showPinLabels: false, party: null, tokens: [], combat: [], areas: [], measure: null, view: null
  }
}
const files: Record<string, Buffer> = {
  'maps/mill.png': Buffer.alloc(500_000, 7),
  'tokens/pc1.png': Buffer.from('portrait'),
  'maps/secret.png': Buffer.from('dm only')
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, LOCAL, () => {
      const port = (s.address() as net.AddressInfo).port
      s.close(() => resolve(port))
    })
  })
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(check: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await wait(10)
  }
}

interface Setup {
  host: GameHost
  port: number
  requests: JoinRequest[]
  data: ReturnType<typeof emptyHostGameData>
  frame: { current: PlayerFrame }
  now: { t: number }
  saves: number
}

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c()
})

async function startHost(
  opts: {
    autoAllow?: boolean
    handshakeMs?: number
    timing?: Partial<HostTiming>
  } & Partial<Pick<GameHostOptions, 'onAction' | 'onActionGone' | 'sharedViews' | 'actionsBlocked'>> = {}
): Promise<Setup> {
  const port = await freePort()
  const requests: JoinRequest[] = []
  const frame = { current: mapFrame }
  const now = { t: Date.now() }
  const s: Setup = { host: null as unknown as GameHost, port, requests, data: emptyHostGameData(port), frame, now, saves: 0 }
  s.host = new GameHost({
    identity,
    game: 'The Salt Road',
    data: s.data,
    save: () => {
      s.saves++
    },
    characters: () => characters,
    view: (id) => ({ frame: frame.current, you: sheetOf(id) }),
    readAsset: async (p) => files[p] ?? null,
    onChange: () => undefined,
    onJoinRequest: (r) => {
      requests.push(r)
      if (opts.autoAllow) setTimeout(() => s.host.decide(r.id, true), 5)
    },
    now: () => now.t,
    onAction: opts.onAction,
    onActionGone: opts.onActionGone,
    sharedViews: opts.sharedViews,
    actionsBlocked: opts.actionsBlocked,
    timing: { handshakeMs: opts.handshakeMs ?? 2000, pingMs: 60_000, ...opts.timing }
  })
  await s.host.start([LOCAL], port)
  cleanups.push(() => s.host.stop())
  return s
}

interface Player {
  client: GameClient
  statuses: JoinStatus[]
  frames: { frame: PlayerFrame; you: PlayerSheet | null; controls: PlayerControlsView | null; shared: SharedView[] }[]
  acks: { id: string; status: ActStatus; text: string }[]
  paired: DeviceCredential[]
  last(): JoinStatus
}

function player(s: Setup, cred: { invite?: string; device?: DeviceCredential; cert?: string }, name = 'Sam'): Player {
  const p: Player = {
    client: null as unknown as GameClient,
    statuses: [],
    frames: [],
    acks: [],
    paired: [],
    last: () => p.statuses[p.statuses.length - 1] ?? p.client.current
  }
  p.client = new GameClient({
    addresses: [{ host: LOCAL, port: s.port }],
    cert: cred.cert ?? identity.cert,
    name,
    invite: cred.invite,
    device: cred.device,
    onStatus: (st) => p.statuses.push(st),
    onPaired: (info) => p.paired.push(info.device),
    onFrame: (frame, you, controls, shared) => p.frames.push({ frame, you, controls, shared }),
    onAck: (id, status, text) => p.acks.push({ id, status, text }),
    timing: { connectMs: 2000, backoffMs: [50, 100] }
  })
  p.client.start()
  cleanups.push(() => p.client.leave())
  return p
}

const codeOf = (link: string) => parseInvite(link)!.code

/** A bare TLS connection (trusting the test host's certificate, as players do) that sends whatever a test wants. */
async function rawConnect(port: number): Promise<{ sock: tls.TLSSocket; got: unknown[]; closed: () => boolean }> {
  const { der: _der, ...pin } = pinnedTls(identity.cert)
  const sock = tls.connect({ host: LOCAL, port, minVersion: 'TLSv1.3', ...pin })
  const got: unknown[] = []
  let closed = false
  const reader = new MessageReader(16 * 1024 * 1024)
  sock.on('data', (c: Buffer) => got.push(...reader.push(c)))
  sock.on('close', () => (closed = true))
  sock.on('error', () => undefined)
  await new Promise<void>((resolve, reject) => {
    sock.once('secureConnect', () => resolve())
    sock.once('error', reject)
  })
  cleanups.push(() => void sock.destroy())
  return { sock, got, closed: () => closed }
}

describe('joining a game', () => {
  it('joins with an invite after the DM allows it, then gets frames and only the files they show', async () => {
    const s = await startHost()
    const inv = s.host.createInvite('pc1')
    expect(inv.link).toContain(`cert=${certToText(identity.cert)}`)
    const p = player(s, { invite: codeOf(inv.link) })
    await until(() => s.requests.length === 1)
    expect(s.requests[0]).toMatchObject({ name: 'Sam', characterName: 'Brindle', first: true })
    await until(() => p.last().state === 'waiting')
    s.host.decide(s.requests[0]!.id, true)
    await until(() => p.frames.length > 0)
    expect(p.last()).toMatchObject({ state: 'joined', game: 'The Salt Road', character: 'Brindle' })
    expect(p.paired).toHaveLength(1)
    expect(s.data.invites).toHaveLength(0)
    expect(s.data.devices).toHaveLength(1)
    // Only a hash of the PC's secret is kept.
    expect(JSON.stringify(s.data)).not.toContain(p.paired[0]!.secret)
    expect(p.frames[0]!.you?.id).toBe('pc1')

    const map = await p.client.asset('maps/mill.png')
    expect(map?.equals(files['maps/mill.png']!)).toBe(true)
    expect((await p.client.asset('tokens/pc1.png'))?.toString()).toBe('portrait')
    // A file no frame showed is never served, even though it exists.
    expect(await p.client.asset('maps/secret.png')).toBeNull()
    expect(s.host.status().players).toMatchObject([{ state: 'connected', characterName: 'Brindle', name: 'Sam' }])
  })

  it('comes back with the paired PC’s secret without asking, unless the DM wants to be asked', async () => {
    const s = await startHost({ autoAllow: true })
    const first = player(s, { invite: codeOf(s.host.createInvite('pc1').link) })
    await until(() => first.paired.length === 1 && first.frames.length > 0)
    first.client.leave()
    await until(() => s.host.status().players.every((x) => x.state === 'offline'))

    const again = player(s, { device: first.paired[0] })
    await until(() => again.last().state === 'joined')
    expect(s.requests).toHaveLength(1)
    again.client.leave()
    await until(() => s.host.status().players.every((x) => x.state === 'offline'))

    s.host.setAskEveryTime(true)
    const asked = player(s, { device: first.paired[0] })
    await until(() => s.requests.length === 2)
    expect(s.requests[1]!.first).toBe(false)
    await until(() => asked.last().state === 'joined')
  })

  it('reconnects by itself when the connection drops', async () => {
    const s = await startHost({ autoAllow: true })
    const p = player(s, { invite: codeOf(s.host.createInvite('pc1').link) })
    await until(() => p.last().state === 'joined')
    s.host.kick(p.paired[0]!.id)
    await until(() => p.last().state === 'ended')
    expect(p.last().message).toMatch(/disconnected you/)

    const q = player(s, { device: p.paired[0] })
    await until(() => q.last().state === 'joined')
    // Drop the socket under the client: it tries again with its credential.
    const before = q.statuses.length
    for (const c of (s.host as unknown as { conns: Map<string, { socket: tls.TLSSocket }> }).conns.values()) c.socket.destroy()
    await until(() => q.statuses.slice(before).some((x) => x.state === 'reconnecting'))
    await until(() => q.last().state === 'joined')
  })

  it('refuses used, expired, cancelled and unknown invites', async () => {
    const s = await startHost({ autoAllow: true })
    const inv = s.host.createInvite('pc1')
    const a = player(s, { invite: codeOf(inv.link) })
    await until(() => a.last().state === 'joined')
    const reused = player(s, { invite: codeOf(inv.link) })
    await until(() => reused.last().state === 'ended')
    expect(reused.last().message).toMatch(/expired, was already used/)

    const old = s.host.createInvite('pc2')
    s.now.t += 25 * 60 * 60 * 1000
    const late = player(s, { invite: codeOf(old.link) })
    await until(() => late.last().state === 'ended')
    expect(late.last().message).toMatch(/expired/)

    const cancelled = s.host.createInvite('pc2')
    s.host.cancelInvite(cancelled.id)
    const c = player(s, { invite: codeOf(cancelled.link) })
    await until(() => c.last().state === 'ended')
    expect(s.host.status().invites).toHaveLength(0)
  })

  it('tells the player when the DM says no, and the invite is gone', async () => {
    const s = await startHost()
    const inv = s.host.createInvite('pc2')
    const p = player(s, { invite: codeOf(inv.link) })
    await until(() => s.requests.length === 1)
    s.host.decide(s.requests[0]!.id, false)
    await until(() => p.last().state === 'ended')
    expect(p.last().message).toMatch(/didn’t let you in/)
    expect(s.data.invites).toHaveLength(0)
  })

  it('never talks to a host with another certificate', async () => {
    const s = await startHost()
    const inv = s.host.createInvite('pc1')
    const p = player(s, { invite: codeOf(inv.link), cert: otherIdentity.cert })
    await until(() => p.last().state === 'ended')
    expect(p.last().message).toMatch(/certificate doesn’t match/)
    await wait(50)
    expect(s.requests).toHaveLength(0)
    expect(s.data.invites).toHaveLength(1)
  })

  it('removes a PC: it is told so and its secret stops working', async () => {
    const s = await startHost({ autoAllow: true })
    const p = player(s, { invite: codeOf(s.host.createInvite('pc1').link) })
    await until(() => p.last().state === 'joined')
    s.host.removeDevice(p.paired[0]!.id)
    await until(() => p.last().state === 'ended')
    expect(p.last().message).toMatch(/removed this PC/)
    const again = player(s, { device: p.paired[0] })
    await until(() => again.last().state === 'ended')
    expect(again.last().message).toMatch(/removed this PC/)
  })

  it('sends each player only their own sheet, pauses and stops', async () => {
    const s = await startHost({ autoAllow: true })
    const a = player(s, { invite: codeOf(s.host.createInvite('pc1').link) }, 'Sam')
    const b = player(s, { invite: codeOf(s.host.createInvite('pc2').link) }, 'Kit')
    await until(() => a.frames.length > 0 && b.frames.length > 0)
    expect(a.frames.every((f) => f.you?.id === 'pc1')).toBe(true)
    expect(b.frames.every((f) => f.you?.id === 'pc2')).toBe(true)
    expect(JSON.stringify(a.frames)).not.toContain('pc2 gear')
    expect(s.host.connectedCharacters().sort()).toEqual(['pc1', 'pc2'])

    s.host.setPaused(true)
    await until(() => a.last().paused && b.last().paused)
    const n = a.frames.length
    s.host.publish()
    await wait(50)
    expect(a.frames.length).toBe(n)
    s.host.setPaused(false)
    await until(() => a.frames.length > n && !a.last().paused)

    await s.host.stop()
    await until(() => a.last().state === 'ended' && b.last().state === 'ended')
    expect(a.last().message).toMatch(/stopped hosting/)
  })

  it('refuses another protocol version', async () => {
    const s = await startHost()
    const r = await rawConnect(s.port)
    r.sock.write(encodeMessage({ t: 'hello', v: GAME_PROTOCOL_VERSION + 1, name: 'Old', invite: codeOf(s.host.createInvite('pc1').link) }))
    await until(() => r.closed())
    expect(r.got).toEqual([{ t: 'refused', reason: 'version' }])
  })
})

describe('limits', () => {
  it('closes a connection that says nothing', async () => {
    const s = await startHost({ handshakeMs: 150 })
    const r = await rawConnect(s.port)
    await until(() => r.closed(), 2000)
    expect(r.got).toEqual([{ t: 'refused', reason: 'slow' }])
  })

  it('closes connections that send garbage, oversized or unknown messages', async () => {
    const s = await startHost()
    const a = await rawConnect(s.port)
    a.sock.write(Buffer.from('GET / HTTP/1.1\r\nHost: x\r\n\r\n'))
    await until(() => a.closed())
    expect(a.got).toEqual([])

    const b = await rawConnect(s.port)
    const head = Buffer.alloc(4)
    head.writeUInt32BE(CLIENT_MESSAGE_MAX + 1)
    b.sock.write(head)
    await until(() => b.closed())

    const c = await rawConnect(s.port)
    c.sock.write(encodeMessage({ t: 'asset', path: 'maps/mill.png' }))
    await until(() => c.closed())
    expect(c.got).toEqual([])
  })

  it('makes an address wait after five failed joins', async () => {
    const s = await startHost()
    for (let i = 0; i < 5; i++) {
      const r = await rawConnect(s.port)
      r.sock.write(encodeMessage({ t: 'hello', v: GAME_PROTOCOL_VERSION, name: 'x', invite: 'B'.repeat(22) }))
      await until(() => r.closed())
      expect(r.got).toEqual([{ t: 'refused', reason: 'invite' }])
    }
    // Even a good invite has to wait now.
    const p = player(s, { invite: codeOf(s.host.createInvite('pc1').link) })
    await until(() => p.last().state === 'ended')
    expect(s.requests).toHaveLength(0)
    s.now.t += 61_000
    const later = player(s, { invite: codeOf(s.host.createInvite('pc1').link) })
    await until(() => s.requests.length === 1)
    later.client.leave()
  })

  it('cuts off a player who floods it with messages', async () => {
    const s = await startHost({ autoAllow: true })
    const r = await rawConnect(s.port)
    r.sock.write(encodeMessage({ t: 'hello', v: GAME_PROTOCOL_VERSION, name: 'x', invite: codeOf(s.host.createInvite('pc1').link) }))
    await until(() => r.got.some((m) => (m as { t: string }).t === 'welcome'))
    r.sock.write(Buffer.concat(Array.from({ length: 200 }, () => encodeMessage({ t: 'pong' }))))
    await until(() => r.closed())
  })

  it('only listens on the addresses it was given and checks the port', async () => {
    const s = await startHost()
    expect(s.host.status()).toMatchObject({ hosting: true, addresses: [LOCAL], port: s.port })
    await expect(s.host.start([], s.port)).rejects.toThrow(/at least one/)
    const port = await freePort()
    const other = new GameHost({
      identity, game: 'g', data: emptyHostGameData(port), save: () => undefined, characters: () => [], view: () => ({ frame: BLANK_FRAME, you: null }),
      readAsset: async () => null, onChange: () => undefined, onJoinRequest: () => undefined
    })
    await expect(other.start([LOCAL], 80)).rejects.toThrow(/1024/)
    await expect(other.start([LOCAL], s.port)).rejects.toThrow(/already in use/)
  })
})

/* ------------------------------ Phase 22b ------------------------------ */

const shopView: SharedView = { kind: 'shop', id: 'sh-placeholder', title: 'Hilltop Smithy', items: [{ id: 'i1', name: 'Rope', price: '1 gp', priceCp: 100, left: 3 }] }

describe('player actions (22b)', () => {
  async function joined(opts: Parameters<typeof startHost>[0] = {}) {
    const got: HostActionRequest[] = []
    const gone: string[] = []
    const s = await startHost({ autoAllow: true, onAction: (r) => got.push(r), onActionGone: (id) => gone.push(id), ...opts })
    const a = player(s, { invite: codeOf(s.host.createInvite('pc1').link) }, 'Sam')
    await until(() => a.frames.length > 0)
    return { s, a, got, gone }
  }
  const lastAck = (p: Player, id: string | null) => [...p.acks].reverse().find((x) => x.id === id)

  it('sends an action to the DM window with who sent it, and answers the player', async () => {
    const { s, a, got } = await joined()
    expect(a.frames.at(-1)!.controls).toEqual({ ...DEFAULT_CONTROLS, takenOver: false })
    const id = a.client.act({ kind: 'hp', change: 'damage', amount: 7, crit: false })
    await until(() => got.length === 1)
    expect(got[0]).toMatchObject({ characterId: 'pc1', characterName: 'Brindle', player: 'Sam', ask: false, shopId: null, action: { kind: 'hp', amount: 7 } })
    expect(s.host.answer(got[0]!.id, 'done', 'HP 10 → 3')).toBe(true)
    await until(() => !!lastAck(a, id))
    expect(lastAck(a, id)).toEqual({ id, status: 'done', text: 'HP 10 → 3' })
    // Each request is answered once.
    expect(s.host.answer(got[0]!.id, 'done', 'again')).toBe(false)
  })

  it('tells the player it waits for the DM when the DM wants to be asked', async () => {
    const { s, a, got } = await joined()
    // Heroic Inspiration asks first by default.
    const id = a.client.act({ kind: 'inspiration', on: true })
    await until(() => got.length === 1 && !!lastAck(a, id))
    expect(got[0]!.ask).toBe(true)
    expect(lastAck(a, id)!.status).toBe('asked')
    s.host.answer(got[0]!.id, 'refused', 'The DM said no.')
    await until(() => lastAck(a, id)!.status === 'refused')
  })

  it('refuses what the DM turned off, while paused, taken over or looking back, without bothering the DM', async () => {
    let past: string | null = null
    const { s, a, got } = await joined({ actionsBlocked: () => past })
    s.host.setControls({ ...DEFAULT_CONTROLS, rules: { ...DEFAULT_CONTROLS.rules, rolls: 'off' } })
    await until(() => a.frames.at(-1)!.controls?.rules.rolls === 'off')
    const off = a.client.act({ kind: 'roll', expr: '1d20', label: '', mode: 'normal' })
    await until(() => !!lastAck(a, off))
    expect(lastAck(a, off)).toMatchObject({ status: 'refused', text: ACT_REFUSED.off })

    s.host.setTakenOver('pc1', true)
    await until(() => a.frames.at(-1)!.controls?.takenOver === true)
    const taken = a.client.act({ kind: 'deathSave' })
    await until(() => !!lastAck(a, taken))
    expect(lastAck(a, taken)!.text).toBe(ACT_REFUSED.takenOver)
    expect(s.host.status().takenOver).toEqual(['pc1'])
    s.host.setTakenOver('pc1', false)
    await until(() => a.frames.at(-1)!.controls?.takenOver === false)

    past = 'The DM is looking back at an earlier time.'
    const back = a.client.act({ kind: 'deathSave' })
    await until(() => !!lastAck(a, back))
    expect(lastAck(a, back)!.text).toBe(past)
    past = null

    s.host.setPaused(true)
    await until(() => a.last().paused)
    const paused = a.client.act({ kind: 'deathSave' })
    await until(() => !!lastAck(a, paused))
    expect(lastAck(a, paused)!.text).toBe(ACT_REFUSED.paused)
    expect(got).toHaveLength(0)
  })

  it('gives up on asks when the DM takes the character over, and when nobody answers', async () => {
    const { s, a, got, gone } = await joined({ timing: { answerMs: 150 } })
    const asked = a.client.act({ kind: 'inspiration', on: true })
    await until(() => got.length === 1)
    s.host.setTakenOver('pc1', true)
    await until(() => lastAck(a, asked)?.status === 'refused')
    expect(lastAck(a, asked)!.text).toBe(ACT_REFUSED.tookOver)
    expect(gone).toEqual([got[0]!.id])
    s.host.setTakenOver('pc1', false)
    await until(() => a.frames.at(-1)!.controls?.takenOver === false)

    const slow = a.client.act({ kind: 'hp', change: 'heal', amount: 2, crit: false })
    await until(() => lastAck(a, slow)?.status === 'refused', 3000)
    expect(lastAck(a, slow)!.text).toBe(ACT_REFUSED.noAnswer)
  })

  it('limits how many actions may wait and how fast they come', async () => {
    const { a, got } = await joined()
    const ids = Array.from({ length: 7 }, () => a.client.act({ kind: 'inspiration', on: true }))
    await until(() => ids.every((id) => !!lastAck(a, id)))
    const refused = ids.filter((id) => lastAck(a, id)!.status === 'refused')
    // Five asks may wait; the rest are refused (as too many or too fast), and the DM never sees them.
    expect(got.length).toBeLessThanOrEqual(5)
    expect(refused.length).toBe(ids.length - got.length)
  })

  it('refuses malformed actions by closing the connection', async () => {
    const s = await startHost({ autoAllow: true, onAction: () => undefined })
    const r = await rawConnect(s.port)
    r.sock.write(encodeMessage({ t: 'hello', v: GAME_PROTOCOL_VERSION, name: 'Sam', invite: codeOf(s.host.createInvite('pc1').link) }))
    await until(() => r.got.some((m) => (m as { t: string }).t === 'frame'))
    r.sock.write(encodeMessage({ t: 'act', id: 'a1', action: { kind: 'hp', change: 'damage', amount: 1e9, crit: false } }))
    await until(() => r.closed())
  })
})

describe('sharing with players (22b)', () => {
  it('sends each player only what is shared with them, and serves only those files', async () => {
    const views = new Map<string, SharedView>()
    const s = await startHost({ autoAllow: true, sharedViews: () => [...views.values()], onAction: () => undefined })
    const a = player(s, { invite: codeOf(s.host.createInvite('pc1').link) }, 'Sam')
    const b = player(s, { invite: codeOf(s.host.createInvite('pc2').link) }, 'Kit')
    await until(() => a.frames.length > 0 && b.frames.length > 0)

    const shop = s.host.share({ kind: 'shop', refId: 'shop1', characterId: null })
    views.set(shop.id, { ...shopView, id: shop.id })
    const map = s.host.share({ kind: 'map', refId: 'm2', characterId: 'pc2' })
    views.set(map.id, { kind: 'map', id: map.id, title: 'Old chart', imagePath: 'maps/secret.png', width: 10, height: 10 })
    s.host.publish()
    await until(() => a.frames.at(-1)!.shared.length === 1 && b.frames.at(-1)!.shared.length === 2)
    expect(a.frames.at(-1)!.shared.map((v) => v.kind)).toEqual(['shop'])
    expect(JSON.stringify(a.frames.at(-1))).not.toContain('Old chart')
    // The chart's file goes only to the player it was shared with.
    expect(await a.client.asset('maps/secret.png')).toBeNull()
    expect((await b.client.asset('maps/secret.png'))?.toString()).toBe('dm only')

    s.host.unshare(map.id)
    await until(() => b.frames.at(-1)!.shared.length === 1)
    expect(s.host.status().shared.map((r) => r.id)).toEqual([shop.id])
    expect(s.data.shared).toHaveLength(1)
  })

  it('lets a player ask to buy only from a vendor shared with them', async () => {
    const got: HostActionRequest[] = []
    const views = new Map<string, SharedView>()
    const s = await startHost({ autoAllow: true, sharedViews: () => [...views.values()], onAction: (r) => got.push(r) })
    const a = player(s, { invite: codeOf(s.host.createInvite('pc1').link) }, 'Sam')
    await until(() => a.frames.length > 0)
    const mine = s.host.share({ kind: 'shop', refId: 'shop1', characterId: 'pc1' })
    const theirs = s.host.share({ kind: 'shop', refId: 'shop2', characterId: 'pc2' })
    views.set(mine.id, { ...shopView, id: mine.id })
    const ok = a.client.act({ kind: 'buy', share: mine.id, itemId: 'i1', qty: 2 })
    const no = a.client.act({ kind: 'buy', share: theirs.id, itemId: 'i1', qty: 1 })
    await until(() => got.length === 1 && a.acks.some((x) => x.id === no))
    expect(got[0]).toMatchObject({ shopId: 'shop1', ask: true, action: { kind: 'buy', itemId: 'i1', qty: 2 } })
    expect(a.acks.find((x) => x.id === ok)!.status).toBe('asked')
    expect(a.acks.find((x) => x.id === no)).toMatchObject({ status: 'refused', text: ACT_REFUSED.notShared })
  })

  it('keeps one share per item and player, and sharing with everyone replaces the single ones', () => {
    let list = withShared([], { kind: 'handout', refId: 'h1', characterId: 'pc1' }, 1, 'a').list
    list = withShared(list, { kind: 'handout', refId: 'h1', characterId: 'pc1' }, 2, 'b').list
    expect(list.map((r) => r.id)).toEqual(['b'])
    list = withShared(list, { kind: 'handout', refId: 'h1', characterId: 'pc2' }, 3, 'c').list
    expect(list).toHaveLength(2)
    const all = withShared(list, { kind: 'handout', refId: 'h1', characterId: null }, 4, 'd')
    expect(all.list.map((r) => r.id)).toEqual(['d'])
    // Already shared with everyone: sharing with one player changes nothing.
    const again = withShared(all.list, { kind: 'handout', refId: 'h1', characterId: 'pc1' }, 5, 'e')
    expect(again.ref.id).toBe('d')
    expect(again.list).toHaveLength(1)
    expect(() => withShared([], { kind: 'quest', refId: 'q1', characterId: null }, 1, 'x')).toThrow()
    expect(() => withShared([], { kind: 'map', refId: '../evil', characterId: null }, 1, 'x')).toThrow()
  })
})
