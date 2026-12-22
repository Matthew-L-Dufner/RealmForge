import { X509Certificate, randomBytes } from 'node:crypto'
import tls from 'node:tls'
import {
  ASSET_MAX_BYTES,
  BYE_TEXT,
  GAME_PROTOCOL_VERSION,
  HOST_MESSAGE_MAX,
  REFUSE_TEXT,
  formatAddress,
  isGameAssetPath,
  readHostMessage,
  type ActStatus,
  type DeviceCredential,
  type GameAddress,
  type HostMessage,
  type JoinStatus,
  type PlayerAction,
  type PlayerControlsView,
  type PlayerSheet,
  type SharedView
} from '../../shared/gameProtocol'
import type { PlayerFrame } from '../../shared/playerView'
import { GAME_TLS_CURVES, MessageReader, encodeMessage } from './gameWire'

/**
 * A player's side of a game (Phase 22a): connects to the DM's PC, accepts only the certificate
 * the invite named, sends the invite code (first time) or the paired PC's secret, then receives
 * frames and the files they show. Files are kept in memory only; nothing from the game is written
 * to disk. Electron-free so tests can run a host and a player in one process.
 */
export interface GameClientOptions {
  addresses: GameAddress[]
  /** The DM's certificate (PEM) from the invite: the only one this client trusts for the game. */
  cert: string
  name: string
  /** First join; afterwards the device credential. */
  invite?: string
  device?: DeviceCredential
  onStatus(status: JoinStatus): void
  /** The host paired this PC (keep the credential to come back without an invite). */
  onPaired(info: { game: string; character: { id: string; name: string }; device: DeviceCredential }): void
  onJoined?(info: { game: string; character: { id: string; name: string } }): void
  onFrame(frame: PlayerFrame, you: PlayerSheet | null, controls: PlayerControlsView | null, shared: SharedView[]): void
  /** The host's answer to one of this player's actions. */
  onAck?(id: string, status: ActStatus, text: string): void
  timing?: Partial<ClientTiming>
}

export interface ClientTiming {
  connectMs: number
  /** Dropped when the host says nothing for this long (it pings every 15 s). */
  silenceMs: number
  /** Waits between reconnect tries. */
  backoffMs: number[]
  assetMs: number
}

const DEFAULT_TIMING: ClientTiming = { connectMs: 6000, silenceMs: 45_000, backoffMs: [1000, 2000, 5000, 10_000, 20_000, 30_000], assetMs: 120_000 }
/** Files kept for this game (maps can be big). */
const CACHE_MAX_BYTES = 512 * 1024 * 1024

interface PendingAsset {
  chunks: Buffer[]
  received: number
  size: number
  next: number
  waiters: ((b: Buffer | null) => void)[]
  timer: ReturnType<typeof setTimeout>
}

export class GameClient {
  private socket: tls.TLSSocket | null = null
  private reader = new MessageReader(HOST_MESSAGE_MAX)
  private status: JoinStatus = { state: 'idle', game: null, character: null, address: null, paused: false, message: null }
  private stopped = false
  private everJoined = false
  private attempt = 0
  private retry: ReturnType<typeof setTimeout> | null = null
  private silence: ReturnType<typeof setTimeout> | null = null
  private cache = new Map<string, Buffer>()
  private cacheBytes = 0
  private pending = new Map<string, PendingAsset>()
  private readonly timing: ClientTiming

  constructor(private readonly o: GameClientOptions) {
    this.timing = { ...DEFAULT_TIMING, ...o.timing }
  }

  get current(): JoinStatus {
    return { ...this.status }
  }

  start(): void {
    this.stopped = false
    void this.connect()
  }

  /** Leaves the game for good (this connection; the pairing stays unless the caller forgets it). */
  leave(message = 'You left the game.'): void {
    this.stopped = true
    this.clearTimers()
    this.socket?.destroy()
    this.socket = null
    this.failPending()
    this.cache.clear()
    this.cacheBytes = 0
    this.set({ state: 'ended', message })
  }

  /** Sends an action on the player's own character; returns its id (the answer comes with `onAck`), or null when not in the game. */
  act(action: PlayerAction): string | null {
    if (this.status.state !== 'joined' || !this.socket) return null
    const id = randomBytes(9).toString('base64url')
    this.write({ t: 'act', id, action })
    return id
  }

  /** A file the current frames show, from memory or asked from the host. */
  asset(path: string): Promise<Buffer | null> {
    if (!isGameAssetPath(path)) return Promise.resolve(null)
    const hit = this.cache.get(path)
    if (hit) {
      this.cache.delete(path)
      this.cache.set(path, hit)
      return Promise.resolve(hit)
    }
    if (this.status.state !== 'joined' || !this.socket) return Promise.resolve(null)
    return new Promise((resolve) => {
      const p = this.pending.get(path)
      if (p) {
        p.waiters.push(resolve)
        return
      }
      const timer = setTimeout(() => this.settle(path, null), this.timing.assetMs)
      timer.unref?.()
      this.pending.set(path, { chunks: [], received: 0, size: 0, next: 0, waiters: [resolve], timer })
      this.write({ t: 'asset', path })
    })
  }

  /* ------------------------------ Connecting ------------------------------ */

  private async connect(): Promise<void> {
    this.set({ state: this.everJoined ? 'reconnecting' : 'connecting', message: null })
    for (const address of this.o.addresses) {
      if (this.stopped) return
      const sock = await this.open(address).catch((err: NodeJS.ErrnoException) => {
        const why = certProblem(err)
        if (why) this.end(why)
        return null
      })
      if (this.stopped) {
        sock?.destroy()
        return
      }
      if (!sock) continue
      this.attach(sock, address)
      return
    }
    if (this.stopped) return
    if (!this.everJoined) {
      this.end(
        `Couldn’t reach the DM’s PC at ${this.o.addresses.map(formatAddress).join(' or ')}. Check that the DM is hosting, that you’re on the same network (or the same private network app), and that the firewall lets RealmForge in.`
      )
      return
    }
    this.scheduleRetry()
  }

  private open(address: GameAddress): Promise<tls.TLSSocket> {
    return new Promise((resolve, reject) => {
      const { der, ...pin } = pinnedTls(this.o.cert)
      const sock = tls.connect({
        host: address.host,
        port: address.port,
        minVersion: 'TLSv1.3',
        ecdhCurve: GAME_TLS_CURVES,
        ...pin
      })
      const timer = setTimeout(() => {
        sock.destroy()
        reject(new Error('timeout'))
      }, this.timing.connectMs)
      sock.once('secureConnect', () => {
        clearTimeout(timer)
        // Checked by TLS already (only CA + exact certificate); checked again before anything is sent.
        const peer = sock.getPeerCertificate(false)
        if (!sock.authorized || !peer?.raw || !der.equals(peer.raw)) {
          sock.destroy()
          reject(Object.assign(new Error('The host showed a different certificate.'), { code: CERT_MISMATCH }))
          return
        }
        sock.removeAllListeners('error')
        resolve(sock)
      })
      sock.once('error', (err) => {
        clearTimeout(timer)
        sock.destroy()
        reject(err)
      })
    })
  }

  private attach(sock: tls.TLSSocket, address: GameAddress): void {
    this.socket = sock
    this.reader = new MessageReader(HOST_MESSAGE_MAX)
    this.status.address = formatAddress(address)
    sock.setNoDelay(true)
    sock.on('data', (chunk: Buffer) => this.onData(sock, chunk))
    sock.on('error', () => undefined)
    sock.on('close', () => this.onClose(sock))
    this.heard()
    this.write(
      this.o.device
        ? { t: 'hello', v: GAME_PROTOCOL_VERSION, name: this.o.name, device: this.o.device }
        : { t: 'hello', v: GAME_PROTOCOL_VERSION, name: this.o.name, invite: this.o.invite }
    )
  }

  private onData(sock: tls.TLSSocket, chunk: Buffer): void {
    if (sock !== this.socket) return
    let raw: unknown[]
    try {
      raw = this.reader.push(chunk)
    } catch {
      sock.destroy()
      return
    }
    this.heard()
    for (const r of raw) {
      const msg = readHostMessage(r)
      if (!msg) {
        sock.destroy()
        return
      }
      this.onMessage(msg)
      if (sock !== this.socket) return
    }
  }

  private onMessage(msg: HostMessage): void {
    switch (msg.t) {
      case 'ping':
        this.write({ t: 'pong' })
        return
      case 'wait':
        this.set({ state: 'waiting' })
        return
      case 'welcome':
        if (msg.device) {
          this.o.device = msg.device
          this.o.invite = undefined
          this.o.onPaired({ game: msg.game, character: msg.character, device: msg.device })
        }
        this.everJoined = true
        this.attempt = 0
        this.set({ state: 'joined', game: msg.game, character: msg.character.name, paused: false, message: null })
        this.o.onJoined?.({ game: msg.game, character: msg.character })
        return
      case 'refused':
        this.end(REFUSE_TEXT[msg.reason])
        return
      case 'bye':
        this.end(BYE_TEXT[msg.reason])
        return
      case 'paused':
        this.set({ paused: msg.paused })
        return
      case 'frame':
        if (this.status.state === 'joined') this.o.onFrame(msg.frame, msg.you, msg.controls, msg.shared)
        return
      case 'ack':
        this.o.onAck?.(msg.id, msg.status, msg.text)
        return
      case 'asset':
        this.onAssetChunk(msg)
        return
      case 'assetMissing':
        this.settle(msg.path, null)
        return
    }
  }

  private onAssetChunk(msg: Extract<HostMessage, { t: 'asset' }>): void {
    const p = this.pending.get(msg.path)
    if (!p || msg.seq !== p.next) return
    if (msg.seq === 0) p.size = msg.size
    if (msg.size !== p.size || p.size > ASSET_MAX_BYTES) return this.settle(msg.path, null)
    const part = Buffer.from(msg.data, 'base64')
    p.received += part.length
    if (p.received > p.size) return this.settle(msg.path, null)
    p.chunks.push(part)
    p.next++
    if (!msg.last) return
    const file = Buffer.concat(p.chunks)
    if (file.length !== p.size) return this.settle(msg.path, null)
    this.remember(msg.path, file)
    this.settle(msg.path, file)
  }

  private remember(path: string, file: Buffer): void {
    if (file.length > CACHE_MAX_BYTES / 2) return
    this.cache.set(path, file)
    this.cacheBytes += file.length
    for (const [k, v] of this.cache) {
      if (this.cacheBytes <= CACHE_MAX_BYTES) break
      this.cache.delete(k)
      this.cacheBytes -= v.length
    }
  }

  private settle(path: string, file: Buffer | null): void {
    const p = this.pending.get(path)
    if (!p) return
    clearTimeout(p.timer)
    this.pending.delete(path)
    for (const w of p.waiters) w(file)
  }

  private failPending(): void {
    for (const path of [...this.pending.keys()]) this.settle(path, null)
  }

  private onClose(sock: tls.TLSSocket): void {
    if (sock !== this.socket) return
    this.socket = null
    if (this.silence) clearTimeout(this.silence)
    this.failPending()
    if (this.stopped) return
    if (!this.everJoined && this.status.state !== 'waiting') {
      this.end('The DM’s RealmForge closed the connection.')
      return
    }
    if (!this.everJoined) {
      this.end('The connection was lost while waiting for the DM.')
      return
    }
    this.scheduleRetry()
  }

  private scheduleRetry(): void {
    if (this.stopped) return
    const wait = this.timing.backoffMs[Math.min(this.attempt, this.timing.backoffMs.length - 1)] ?? 30_000
    this.attempt++
    this.set({ state: 'reconnecting', message: 'Lost the connection to the DM. Trying again…' })
    this.retry = setTimeout(() => void this.connect(), wait)
    this.retry.unref?.()
  }

  private heard(): void {
    if (this.silence) clearTimeout(this.silence)
    this.silence = setTimeout(() => this.socket?.destroy(), this.timing.silenceMs)
    this.silence.unref?.()
  }

  private end(message: string): void {
    this.stopped = true
    this.clearTimers()
    const sock = this.socket
    this.socket = null
    sock?.destroy()
    this.failPending()
    this.set({ state: 'ended', message })
  }

  private clearTimers(): void {
    if (this.retry) clearTimeout(this.retry)
    if (this.silence) clearTimeout(this.silence)
    this.retry = null
    this.silence = null
  }

  private write(msg: unknown): void {
    const s = this.socket
    if (s && !s.destroyed && s.writable) s.write(encodeMessage(msg))
  }

  private set(patch: Partial<JoinStatus>): void {
    this.status = { ...this.status, ...patch }
    this.o.onStatus({ ...this.status })
  }
}

const CERT_MISMATCH = 'ERR_GAME_CERT_MISMATCH'

/**
 * TLS options that trust the DM's certificate and nothing else. It is the only CA, so the usual
 * chain checks stay on; and since an invite names IP addresses, which the certificate doesn't
 * list, the host-name check is replaced by this: the host must show exactly that certificate.
 */
export function pinnedTls(certPem: string): Pick<tls.ConnectionOptions, 'ca' | 'checkServerIdentity'> & { der: Buffer } {
  const der = new X509Certificate(certPem).raw
  return {
    der,
    ca: certPem,
    checkServerIdentity: (_host, peer) =>
      peer.raw && der.equals(peer.raw) ? undefined : Object.assign(new Error('The host showed a different certificate.'), { code: CERT_MISMATCH })
  }
}

/** What to tell the player when the host's certificate is refused; null for other errors (try the next address). */
function certProblem(err: NodeJS.ErrnoException): string | null {
  const code = String(err.code ?? '')
  if (code === 'CERT_NOT_YET_VALID' || code === 'CERT_HAS_EXPIRED')
    return 'The DM’s game certificate isn’t valid for this PC’s date. Check the date and time in Windows, then join again.'
  if (code === CERT_MISMATCH || /CERT|SIGNATURE|ISSUER|SELF_SIGNED|VERIFY|UNTRUSTED|INVALID_CA|REJECTED|REVOKED|HOSTNAME|ALTNAME/.test(code))
    return 'That isn’t the DM’s RealmForge: its certificate doesn’t match the invite. Ask the DM for a new invite.'
  return null
}
