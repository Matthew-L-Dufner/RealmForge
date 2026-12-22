import crypto from 'node:crypto'
import tls from 'node:tls'
import type net from 'node:net'
import {
  ASSET_CHUNK_BYTES,
  ASSET_MAX_BYTES,
  CLIENT_MESSAGE_MAX,
  GAME_PROTOCOL_VERSION,
  HANDSHAKE_MS,
  INVITE_TTL_MS,
  MAX_PLAYERS,
  frameAssetPaths,
  inviteLink,
  readClientMessage,
  type ByeReason,
  type ClientMessage,
  type HostInviteView,
  type HostJoinRequest,
  type HostMessage,
  type HostPlayerView,
  type HostStatus,
  type PlayerSheet,
  type RefuseReason
} from '../../shared/gameProtocol'
import type { PlayerFrame } from '../../shared/playerView'
import { certToText, type HostIdentity } from './hostIdentity'
import { GAME_TLS_CURVES, MessageReader, RateLimit, WireError, encodeMessage } from './gameWire'

/**
 * Hosting a game for players on their own PCs (Phase 22a). Electron-free so it can be tested with
 * real TLS sockets. Listens on one port, only on the addresses the DM picked; a connection must
 * send a valid invite code or a paired PC's secret within a few seconds; a first join (and, if the
 * DM asks for it, every join) waits for the DM's approval; players only ever get player-safe frames
 * plus their own character, and only the files those frames show.
 */

/** A PC that joined before; its secret is stored only as a hash. */
export interface PairedDevice {
  id: string
  name: string
  characterId: string
  secretHash: string
  pairedAt: number
  lastSeen: number | null
}

export interface StoredInvite {
  id: string
  characterId: string
  codeHash: string
  expiresAt: number
  addresses: string[]
}

/** What the host keeps per world + campaign (in userData, never in the world). */
export interface HostGameData {
  devices: PairedDevice[]
  invites: StoredInvite[]
  askEveryTime: boolean
  port: number
  /** Addresses the DM picked last time. */
  addresses: string[]
}

export type JoinRequest = HostJoinRequest

export interface GameHostOptions {
  identity: HostIdentity
  /** The campaign's name, sent to players. */
  game: string
  data: HostGameData
  save(data: HostGameData): void
  characters(): { id: string; name: string }[]
  /** The latest player-safe frame and this character's sheet. */
  view(characterId: string): { frame: PlayerFrame; you: PlayerSheet | null }
  readAsset(path: string): Promise<Buffer | null>
  onChange(): void
  onJoinRequest(req: JoinRequest): void
  now?: () => number
  timing?: Partial<HostTiming>
}

export interface HostTiming {
  handshakeMs: number
  pingMs: number
  /** Dropped when nothing came back for this long. */
  silenceMs: number
  /** How long a join may wait for the DM. */
  approvalMs: number
}

const DEFAULT_TIMING: HostTiming = { handshakeMs: HANDSHAKE_MS, pingMs: 15_000, silenceMs: 45_000, approvalMs: 10 * 60_000 }
/** Failed joins per address per minute before that address has to wait. */
const MAX_FAILURES = 5
const FAILURE_WINDOW_MS = 60_000
/** Asset requests waiting per connection. */
const MAX_QUEUED_ASSETS = 32
/** Files a player may ask for (the union of what their frames showed). */
const MAX_ALLOWED_PATHS = 4000
/** Skip frames to a player who isn't reading (more than this waiting to be sent). */
const MAX_BACKLOG = 32 * 1024 * 1024

interface Conn {
  id: string
  socket: tls.TLSSocket
  address: string
  reader: MessageReader
  limit: RateLimit
  state: 'hello' | 'waiting' | 'joined' | 'closed'
  name: string
  characterId: string | null
  deviceId: string | null
  /** The invite this join came with (locked while the DM decides). */
  inviteId: string | null
  since: number
  allowed: Set<string>
  lastHeard: number
  assets: Promise<void>
  queued: number
  timer: ReturnType<typeof setTimeout> | null
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s, 'utf8').digest()
const hashHex = (s: string) => sha256(s).toString('hex')
const randomId = (bytes: number) => crypto.randomBytes(bytes).toString('base64url')
function sameHash(a: Buffer, hex: string): boolean {
  const b = Buffer.from(hex, 'hex')
  return b.length === a.length && crypto.timingSafeEqual(a, b)
}
const plainAddress = (a: string | undefined) => (a ?? '').replace(/^::ffff:/, '')

export class GameHost {
  private servers: tls.Server[] = []
  private conns = new Map<string, Conn>()
  private failures = new Map<string, number[]>()
  /** Invite links made this run (the stored invite keeps only a hash of its code). */
  private links = new Map<string, string>()
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private listening: string[] = []
  private port = 0
  private paused = false
  private error: string | null = null
  private readonly now: () => number
  private readonly timing: HostTiming

  constructor(private readonly o: GameHostOptions) {
    this.now = o.now ?? Date.now
    this.timing = { ...DEFAULT_TIMING, ...o.timing }
  }

  get hosting(): boolean {
    return this.servers.length > 0
  }

  /** Starts listening on `port` at each address (never all interfaces). */
  async start(addresses: string[], port: number): Promise<void> {
    const list = [...new Set(addresses)]
    if (list.length === 0) throw new Error('Pick at least one network address to host on.')
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('The port must be a number from 1024 to 65535.')
    if (this.hosting) await this.stop()
    this.error = null
    const servers: tls.Server[] = []
    try {
      for (const host of list) {
        const server = tls.createServer({
          key: this.o.identity.key,
          cert: this.o.identity.cert,
          minVersion: 'TLSv1.3',
          ecdhCurve: GAME_TLS_CURVES,
          handshakeTimeout: this.timing.handshakeMs
        })
        server.maxConnections = MAX_PLAYERS + 8
        server.on('connection', (raw: net.Socket) => {
          if (this.lockedOut(plainAddress(raw.remoteAddress))) raw.destroy()
        })
        server.on('tlsClientError', (_err, sock) => {
          this.fail(plainAddress(sock.remoteAddress))
          sock.destroy()
        })
        server.on('secureConnection', (sock) => this.accept(sock))
        server.on('error', () => undefined)
        servers.push(server)
        await new Promise<void>((resolve, reject) => {
          server.once('error', reject)
          server.listen({ host, port, exclusive: true }, () => {
            server.off('error', reject)
            resolve()
          })
        })
      }
    } catch (err) {
      for (const s of servers) s.close()
      const code = (err as NodeJS.ErrnoException).code
      throw new Error(
        code === 'EADDRINUSE'
          ? `Port ${port} is already in use on this PC. Pick another port.`
          : code === 'EADDRNOTAVAIL'
            ? 'One of the addresses isn’t on this PC any more. Check the network list.'
            : `Couldn’t start hosting: ${(err as Error).message}`
      )
    }
    this.servers = servers
    this.listening = list
    this.port = port
    this.o.data.port = port
    this.o.data.addresses = list
    this.save()
    this.pingTimer = setInterval(() => this.heartbeat(), this.timing.pingMs)
    this.pingTimer.unref?.()
    this.o.onChange()
  }

  /** Tells every player the game stopped and closes the port. */
  async stop(error: string | null = null): Promise<void> {
    for (const c of [...this.conns.values()]) this.bye(c, 'stopped')
    if (this.pingTimer) clearInterval(this.pingTimer)
    this.pingTimer = null
    const servers = this.servers
    this.servers = []
    this.listening = []
    this.error = error
    await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))))
    this.o.onChange()
  }

  /* ---------------------------------- DM ---------------------------------- */

  /** Sends the latest frame (and each player's own sheet) to every player. */
  publish(): void {
    if (this.paused) return
    for (const c of this.conns.values()) if (c.state === 'joined') this.sendView(c)
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return
    this.paused = paused
    for (const c of this.conns.values()) {
      if (c.state !== 'joined') continue
      this.send(c, { t: 'paused', paused })
      if (!paused) this.sendView(c)
    }
    this.o.onChange()
  }

  setAskEveryTime(ask: boolean): void {
    this.o.data.askEveryTime = ask
    this.save()
    this.o.onChange()
  }

  createInvite(characterId: string, addresses?: string[]): HostInviteView {
    if (!this.hosting) throw new Error('Start hosting first.')
    const character = this.o.characters().find((c) => c.id === characterId)
    if (!character) throw new Error('That character isn’t in this campaign.')
    const at = (addresses?.length ? addresses.filter((a) => this.listening.includes(a)) : this.listening).slice(0, 6)
    if (at.length === 0) throw new Error('Pick an address the game is hosted on.')
    this.purgeInvites()
    const code = randomId(16)
    const invite: StoredInvite = { id: randomId(9), characterId, codeHash: hashHex(code), expiresAt: this.now() + INVITE_TTL_MS, addresses: at }
    const link = inviteLink({
      v: GAME_PROTOCOL_VERSION,
      game: this.o.game,
      character: character.name,
      addresses: at.map((host) => ({ host, port: this.port })),
      code,
      cert: certToText(this.o.identity.cert)
    })
    this.o.data.invites.push(invite)
    this.links.set(invite.id, link)
    this.save()
    this.o.onChange()
    return this.inviteView(invite)!
  }

  cancelInvite(id: string): void {
    this.o.data.invites = this.o.data.invites.filter((i) => i.id !== id)
    this.links.delete(id)
    for (const c of this.conns.values()) if (c.inviteId === id && c.state === 'waiting') this.refuse(c, 'invite')
    this.save()
    this.o.onChange()
  }

  /** The DM's answer to a join request. */
  decide(connId: string, allow: boolean): void {
    const c = this.conns.get(connId)
    if (!c || c.state !== 'waiting') return
    if (allow) {
      this.admit(c)
      return
    }
    if (c.inviteId) {
      this.o.data.invites = this.o.data.invites.filter((i) => i.id !== c.inviteId)
      this.links.delete(c.inviteId)
      this.save()
    }
    this.refuse(c, 'denied')
  }

  /** Disconnects a player (the PC stays paired and can rejoin). */
  kick(deviceId: string): void {
    for (const c of this.conns.values()) if (c.deviceId === deviceId && c.state === 'joined') this.bye(c, 'kicked')
    this.o.onChange()
  }

  /** Forgets a paired PC: it needs a new invite to come back. */
  removeDevice(deviceId: string): void {
    for (const c of this.conns.values()) if (c.deviceId === deviceId) this.bye(c, 'removed')
    this.o.data.devices = this.o.data.devices.filter((d) => d.id !== deviceId)
    this.save()
    this.o.onChange()
  }

  status(): HostStatus {
    this.purgeInvites()
    const characters = new Map(this.o.characters().map((c) => [c.id, c.name]))
    const players: HostPlayerView[] = []
    const online = new Set<string>()
    for (const c of this.conns.values()) {
      if (c.state !== 'waiting' && c.state !== 'joined') continue
      if (c.deviceId) online.add(c.deviceId)
      const characterId = c.characterId ?? ''
      players.push({
        id: c.state === 'joined' && c.deviceId ? c.deviceId : c.id,
        name: c.name || 'Player',
        characterId,
        characterName: characters.get(characterId) ?? '?',
        state: c.state === 'joined' ? 'connected' : 'waiting',
        address: c.address,
        since: c.since,
        lastSeen: this.now()
      })
    }
    for (const d of this.o.data.devices) {
      if (online.has(d.id)) continue
      players.push({
        id: d.id,
        name: d.name || 'Player',
        characterId: d.characterId,
        characterName: characters.get(d.characterId) ?? '?',
        state: 'offline',
        address: null,
        since: null,
        lastSeen: d.lastSeen
      })
    }
    return {
      hosting: this.hosting,
      port: this.hosting ? this.port : this.o.data.port,
      addresses: [...this.listening],
      paused: this.paused,
      askEveryTime: this.o.data.askEveryTime,
      fingerprint: this.o.identity.fingerprint,
      players,
      invites: this.o.data.invites.map((i) => this.inviteView(i)).filter((v): v is HostInviteView => !!v),
      error: this.error
    }
  }

  /** Characters with a player connected (their sheets are worth building). */
  connectedCharacters(): string[] {
    return [...new Set([...this.conns.values()].filter((c) => c.state === 'joined' && c.characterId).map((c) => c.characterId!))]
  }

  /* ------------------------------ Connections ------------------------------ */

  private accept(socket: tls.TLSSocket): void {
    const address = plainAddress(socket.remoteAddress)
    if (this.lockedOut(address)) {
      socket.destroy()
      return
    }
    const c: Conn = {
      id: randomId(9),
      socket,
      address,
      reader: new MessageReader(CLIENT_MESSAGE_MAX),
      limit: new RateLimit(40, 20, this.now),
      state: 'hello',
      name: '',
      characterId: null,
      deviceId: null,
      inviteId: null,
      since: this.now(),
      allowed: new Set(),
      lastHeard: this.now(),
      assets: Promise.resolve(),
      queued: 0,
      timer: null
    }
    this.conns.set(c.id, c)
    c.timer = setTimeout(() => {
      if (c.state === 'hello') {
        this.fail(address)
        this.refuse(c, 'slow')
      }
    }, this.timing.handshakeMs)
    socket.setNoDelay(true)
    socket.on('data', (chunk: Buffer) => this.onData(c, chunk))
    socket.on('error', () => this.close(c))
    socket.on('close', () => this.close(c))
  }

  private onData(c: Conn, chunk: Buffer): void {
    if (c.state === 'closed') return
    let raw: unknown[]
    try {
      raw = c.reader.push(chunk)
    } catch (err) {
      if (err instanceof WireError && c.state === 'hello') this.fail(c.address)
      this.close(c)
      return
    }
    for (const r of raw) {
      // The last message may have closed it.
      if ((c.state as Conn['state']) === 'closed') return
      if (!c.limit.take()) {
        this.close(c)
        return
      }
      const msg = readClientMessage(r)
      if (!msg) {
        if (c.state === 'hello') this.fail(c.address)
        this.close(c)
        return
      }
      c.lastHeard = this.now()
      this.onMessage(c, msg)
    }
  }

  private onMessage(c: Conn, msg: ClientMessage): void {
    if (msg.t === 'pong') return
    if (msg.t === 'hello') {
      if (c.state !== 'hello') return this.close(c)
      this.hello(c, msg)
      return
    }
    if (c.state !== 'joined') return this.close(c)
    if (msg.t === 'asset') this.queueAsset(c, msg.path)
  }

  private hello(c: Conn, msg: Extract<ClientMessage, { t: 'hello' }>): void {
    if (c.timer) clearTimeout(c.timer)
    c.timer = null
    if (msg.v !== GAME_PROTOCOL_VERSION) return this.refuse(c, 'version')
    c.name = msg.name
    if (msg.invite) {
      this.purgeInvites()
      const hash = sha256(msg.invite)
      const busy = new Set([...this.conns.values()].filter((o) => o !== c && o.inviteId).map((o) => o.inviteId))
      const invite = this.o.data.invites.find((i) => sameHash(hash, i.codeHash) && !busy.has(i.id))
      const character = invite && this.o.characters().find((ch) => ch.id === invite.characterId)
      if (!invite || !character) {
        this.fail(c.address)
        return this.refuse(c, 'invite')
      }
      if (this.joinedCount() >= MAX_PLAYERS) return this.refuse(c, 'full')
      c.inviteId = invite.id
      c.characterId = invite.characterId
      this.waitForDm(c, character.name, true)
      return
    }
    const cred = msg.device!
    const device = this.o.data.devices.find((d) => d.id === cred.id)
    if (!device || !sameHash(sha256(cred.secret), device.secretHash)) {
      this.fail(c.address)
      return this.refuse(c, 'removed')
    }
    const character = this.o.characters().find((ch) => ch.id === device.characterId)
    if (!character) {
      this.o.data.devices = this.o.data.devices.filter((d) => d.id !== device.id)
      this.save()
      return this.refuse(c, 'removed')
    }
    c.deviceId = device.id
    c.characterId = device.characterId
    if (!c.name) c.name = device.name
    // The same PC connecting again replaces its old connection.
    for (const o of this.conns.values()) if (o !== c && o.deviceId === device.id) this.close(o)
    if (this.joinedCount() >= MAX_PLAYERS) return this.refuse(c, 'full')
    if (this.o.data.askEveryTime) return this.waitForDm(c, character.name, false)
    this.admit(c)
  }

  private waitForDm(c: Conn, characterName: string, first: boolean): void {
    c.state = 'waiting'
    this.send(c, { t: 'wait' })
    c.timer = setTimeout(() => {
      if (c.state === 'waiting') this.refuse(c, 'denied')
    }, this.timing.approvalMs)
    this.o.onJoinRequest({ id: c.id, name: c.name || 'Player', characterName, address: c.address, first })
    this.o.onChange()
  }

  private admit(c: Conn): void {
    if (c.timer) clearTimeout(c.timer)
    c.timer = null
    if (this.joinedCount() >= MAX_PLAYERS) return this.refuse(c, 'full')
    let issued: { id: string; secret: string } | undefined
    if (c.inviteId) {
      const invite = this.o.data.invites.find((i) => i.id === c.inviteId)
      if (!invite) return this.refuse(c, 'invite')
      issued = { id: randomId(12), secret: randomId(32) }
      this.o.data.devices.push({
        id: issued.id,
        name: c.name || 'Player',
        characterId: invite.characterId,
        secretHash: hashHex(issued.secret),
        pairedAt: this.now(),
        lastSeen: this.now()
      })
      this.o.data.invites = this.o.data.invites.filter((i) => i.id !== invite.id)
      this.links.delete(invite.id)
      c.inviteId = null
      c.deviceId = issued.id
    } else {
      const device = this.o.data.devices.find((d) => d.id === c.deviceId)
      if (!device) return this.refuse(c, 'removed')
      device.lastSeen = this.now()
      if (c.name) device.name = c.name
    }
    this.save()
    const character = this.o.characters().find((ch) => ch.id === c.characterId)
    c.state = 'joined'
    c.since = this.now()
    this.send(c, {
      t: 'welcome',
      game: this.o.game,
      character: { id: c.characterId ?? '', name: character?.name ?? '?' },
      ...(issued ? { device: issued } : {})
    })
    if (this.paused) this.send(c, { t: 'paused', paused: true })
    else this.sendView(c)
    this.o.onChange()
  }

  private sendView(c: Conn): void {
    if (!c.characterId || c.socket.writableLength > MAX_BACKLOG) return
    const { frame, you } = this.o.view(c.characterId)
    for (const p of frameAssetPaths(frame, you)) {
      if (c.allowed.size >= MAX_ALLOWED_PATHS) c.allowed.clear()
      c.allowed.add(p)
    }
    this.send(c, { t: 'frame', frame, you })
  }

  private queueAsset(c: Conn, path: string): void {
    if (c.queued >= MAX_QUEUED_ASSETS) {
      this.send(c, { t: 'assetMissing', path })
      return
    }
    c.queued++
    c.assets = c.assets
      .then(() => this.sendAsset(c, path))
      .catch(() => undefined)
      .finally(() => {
        c.queued--
      })
  }

  private async sendAsset(c: Conn, path: string): Promise<void> {
    if (c.state !== 'joined') return
    const data = c.allowed.has(path) ? await this.o.readAsset(path).catch(() => null) : null
    if (!data || data.length > ASSET_MAX_BYTES) {
      this.send(c, { t: 'assetMissing', path })
      return
    }
    for (let seq = 0, at = 0; at < data.length || seq === 0; seq++, at += ASSET_CHUNK_BYTES) {
      if (c.state !== 'joined') return
      const part = data.subarray(at, at + ASSET_CHUNK_BYTES)
      const last = at + ASSET_CHUNK_BYTES >= data.length
      const ok = this.send(c, { t: 'asset', path, seq, last, size: data.length, data: part.toString('base64') })
      if (!ok && !last) await new Promise<void>((resolve) => {
        const done = () => {
          c.socket.off('drain', done)
          c.socket.off('close', done)
          resolve()
        }
        c.socket.on('drain', done)
        c.socket.on('close', done)
      })
    }
  }

  private heartbeat(): void {
    const t = this.now()
    for (const c of this.conns.values()) {
      if (c.state !== 'joined' && c.state !== 'waiting') continue
      if (t - c.lastHeard > this.timing.silenceMs) this.close(c)
      else this.send(c, { t: 'ping' })
    }
  }

  private send(c: Conn, msg: HostMessage): boolean {
    if (c.state === 'closed' || c.socket.destroyed || !c.socket.writable) return false
    return c.socket.write(encodeMessage(msg))
  }

  private refuse(c: Conn, reason: RefuseReason): void {
    this.send(c, { t: 'refused', reason })
    this.end(c)
  }

  private bye(c: Conn, reason: ByeReason): void {
    this.send(c, { t: 'bye', reason })
    this.end(c)
  }

  /** Lets the last message go out, then closes. */
  private end(c: Conn): void {
    if (c.state === 'closed') return
    this.markClosed(c)
    c.socket.end()
    const t = setTimeout(() => c.socket.destroy(), 2000)
    t.unref?.()
  }

  private close(c: Conn): void {
    if (c.state === 'closed') return
    this.markClosed(c)
    c.socket.destroy()
  }

  private markClosed(c: Conn): void {
    const wasListed = c.state === 'waiting' || c.state === 'joined'
    if (c.timer) clearTimeout(c.timer)
    c.timer = null
    c.state = 'closed'
    this.conns.delete(c.id)
    if (c.deviceId) {
      const device = this.o.data.devices.find((d) => d.id === c.deviceId)
      if (device && wasListed) {
        device.lastSeen = this.now()
        this.save()
      }
    }
    if (wasListed) this.o.onChange()
  }

  private joinedCount(): number {
    let n = 0
    for (const c of this.conns.values()) if (c.state === 'joined') n++
    return n
  }

  /* ------------------------------- Lockouts ------------------------------- */

  private fail(address: string): void {
    const t = this.now()
    const list = (this.failures.get(address) ?? []).filter((x) => t - x < FAILURE_WINDOW_MS)
    list.push(t)
    this.failures.set(address, list)
    if (this.failures.size > 1000) this.failures.delete(this.failures.keys().next().value!)
  }

  private lockedOut(address: string): boolean {
    const t = this.now()
    const list = (this.failures.get(address) ?? []).filter((x) => t - x < FAILURE_WINDOW_MS)
    return list.length >= MAX_FAILURES
  }

  /* --------------------------------- Misc --------------------------------- */

  private purgeInvites(): void {
    const t = this.now()
    const before = this.o.data.invites.length
    this.o.data.invites = this.o.data.invites.filter((i) => i.expiresAt > t)
    if (this.o.data.invites.length !== before) this.save()
  }

  private inviteView(i: StoredInvite): HostInviteView | null {
    const character = this.o.characters().find((c) => c.id === i.characterId)
    return {
      id: i.id,
      characterId: i.characterId,
      characterName: character?.name ?? '?',
      link: this.links.get(i.id) ?? '',
      addresses: i.addresses,
      expiresAt: i.expiresAt
    }
  }

  private save(): void {
    this.o.save(this.o.data)
  }
}

export function emptyHostGameData(port: number): HostGameData {
  return { devices: [], invites: [], askEveryTime: false, port, addresses: [] }
}
