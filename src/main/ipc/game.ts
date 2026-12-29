import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { BrowserWindow } from 'electron'
import {
  ASSET_MAX_BYTES,
  DEFAULT_GAME_PORT,
  MAX_SHARED,
  PLAYER_NAME_MAX,
  addressKind,
  cleanPlayerName,
  isPlayerSheetLike,
  isSharedView,
  normalizeControls,
  parseInvite,
  readPlayerAction,
  sharedWithStills,
  withRemoteStills,
  type GameInvite,
  type HostAddressOption,
  type HostStatus,
  type JoinStatus,
  type JoinedGameView,
  type PlayerSheet,
  type SharedView
} from '../../shared/gameProtocol'
import { BLANK_FRAME, isPlayerFrame, type PlayerFrame } from '../../shared/playerView'
import {
  HOST_ACTION_EVENT,
  HOST_ACTION_GONE_EVENT,
  HOST_CHANGED_EVENT,
  HOST_REQUEST_EVENT,
  JOIN_ACK_EVENT,
  JOIN_CHANGED_EVENT,
  JOIN_FRAME_EVENT,
  JOIN_INVITE_EVENT,
  type JoinedFrame
} from '../../preload/types'
import { connection } from '../db/client'
import * as repo from '../db/repo'
import { resolveAssetPath } from '../services/assetStore'
import { GameClient } from '../services/gameClient'
import { GameHost, withShared, type HostGameData } from '../services/gameHost'
import { HostDataStore, JoinedGamesStore, joinedView, type JoinedGame } from '../services/gameStores'
import { HostIdentityStore, certFromText } from '../services/hostIdentity'
import type { SecretCipher } from '../services/secretStore'
import type { WorldManager } from '../services/worldManager'
import { handle } from './handle'
import { viewingPast } from './timeline'

const PAST_ACTIONS = 'The DM is looking back at an earlier time. Try again in a moment.'

/**
 * Players on their own PCs (Phase 22a, PRD *Phase 22 design*): the DM hosts the open campaign on
 * the network addresses they tick; players join with an invite link and watch in a window of
 * their own. This is the only place besides the opt-in Claude analysis that uses the network,
 * and only while the DM hosts or a player has joined a game.
 */
export interface GameDeps {
  worlds: WorldManager
  userData: string
  cipher: SecretCipher
  getMainWindow(): BrowserWindow | null
  /** The window a player watches a joined game in. */
  openJoinWindow(): void
  closeJoinWindow(): void
  getJoinWindow(): BrowserWindow | null
}

const REMOTE_NAME_FILE = 'game-player-name.txt'

export class GameService {
  private readonly identity: HostIdentityStore
  private readonly hostData: HostDataStore
  private readonly joined: JoinedGamesStore
  private host: GameHost | null = null
  private hosted: { worldId: string; campaignId: string } | null = null
  private lastError: string | null = null
  private frame: PlayerFrame = BLANK_FRAME
  private sheets = new Map<string, PlayerSheet>()
  private sharedViews: SharedView[] = []
  private client: GameClient | null = null
  private clientGame: JoinedGame | null = null
  private joinStatus: JoinStatus = { state: 'idle', game: null, character: null, address: null, paused: false, message: null }
  private joinFrame: JoinedFrame | null = null
  private pendingInvite: string | null = null

  constructor(private readonly d: GameDeps) {
    this.identity = new HostIdentityStore(path.join(d.userData, 'game-host.bin'), d.cipher)
    this.hostData = new HostDataStore(path.join(d.userData, 'game-hosting.json'))
    this.joined = new JoinedGamesStore(path.join(d.userData, 'joined-games.bin.json'), d.cipher)
  }

  /* -------------------------------- Hosting -------------------------------- */

  /** The PC's network addresses (never "all interfaces"). Loopback is for trying it out on one PC. */
  addresses(): HostAddressOption[] {
    const out: HostAddressOption[] = []
    for (const [adapter, list] of Object.entries(os.networkInterfaces())) {
      for (const a of list ?? []) {
        if (a.family !== 'IPv4' && a.family !== 'IPv6') continue
        if (a.family === 'IPv6' && (a.address.toLowerCase().startsWith('fe80') || a.scopeid)) continue
        out.push({ address: a.address, family: a.family, adapter, kind: a.internal ? 'loopback' : addressKind(a.address, a.family) })
      }
    }
    const order = { home: 0, private: 1, other: 2, loopback: 3 }
    return out.sort((a, b) => order[a.kind] - order[b.kind] || (a.family === b.family ? 0 : a.family === 'IPv4' ? -1 : 1))
  }

  status(): HostStatus {
    if (this.host) {
      const s = this.frame.scene
      return { ...this.host.status(), stillMaps: s.kind === 'map' && s.media?.tooBig ? [s.name] : [] }
    }
    const ctx = this.campaign()
    const data = ctx ? this.hostData.get(ctx.worldId, ctx.campaignId) : null
    return {
      hosting: false,
      port: data?.port ?? DEFAULT_GAME_PORT,
      addresses: data?.addresses ?? [],
      paused: false,
      askEveryTime: data?.askEveryTime ?? false,
      fingerprint: '',
      players: [],
      invites: [],
      error: this.lastError,
      controls: data?.controls ?? normalizeControls(null),
      takenOver: [],
      shared: data?.shared ?? []
    }
  }

  /** What players may do (saved for the campaign even while not hosting). */
  setControls(controls: unknown): HostStatus {
    if (this.host) this.host.setControls(controls)
    else this.editData((d) => ({ ...d, controls: normalizeControls(controls) }))
    return this.status()
  }

  share(input: { kind: unknown; refId: unknown; characterId: unknown }): HostStatus {
    if (this.host) this.host.share(input)
    else this.editData((d) => ({ ...d, shared: withShared(d.shared, input, Date.now(), crypto.randomUUID()).list }))
    return this.status()
  }

  unshare(id: string): HostStatus {
    if (this.host) this.host.unshare(id)
    else this.editData((d) => ({ ...d, shared: d.shared.filter((r) => r.id !== id) }))
    return this.status()
  }

  private editData(fn: (d: HostGameData) => HostGameData): void {
    const ctx = this.campaign()
    if (!ctx) throw new Error('Open a campaign first.')
    this.hostData.save(ctx.worldId, ctx.campaignId, fn(this.hostData.get(ctx.worldId, ctx.campaignId)))
    this.sendHostStatus()
  }

  async startHosting(opts: { addresses: unknown; port: unknown }): Promise<HostStatus> {
    const ctx = this.campaign()
    if (!ctx) throw new Error('Open a campaign to host it.')
    const known = new Set(this.addresses().map((a) => a.address))
    const addresses = Array.isArray(opts.addresses) ? opts.addresses.filter((a): a is string => typeof a === 'string') : []
    if (addresses.length === 0) throw new Error('Tick at least one network to host on.')
    for (const a of addresses) if (!known.has(a)) throw new Error(`${a} isn’t one of this PC’s network addresses.`)
    const port = typeof opts.port === 'number' ? opts.port : NaN
    await this.stopHosting(null)
    const data = this.hostData.get(ctx.worldId, ctx.campaignId)
    const campaign = repo.getCampaign(connection.db, ctx.campaignId)
    const host = new GameHost({
      identity: this.identity.get(),
      game: campaign?.name ?? 'Game',
      data,
      save: (next) => this.hostData.save(ctx.worldId, ctx.campaignId, next),
      characters: () => (this.isHosted(ctx) ? repo.listCharacters(connection.db, ctx.campaignId).map((c) => ({ id: c.id, name: c.name })) : []),
      view: (characterId) => ({ frame: this.frame, you: this.sheets.get(characterId) ?? null }),
      sharedViews: () => this.sharedViews,
      readAsset: (rel) => this.readWorldAsset(rel),
      onChange: () => this.sendHostStatus(),
      onAction: (req) => {
        const win = this.d.getMainWindow()
        if (!win || win.isDestroyed()) return void host.answer(req.id, 'refused', 'The DM’s RealmForge isn’t open.')
        win.webContents.send(HOST_ACTION_EVENT, req)
        if (req.ask && !win.isFocused()) win.flashFrame(true)
      },
      onActionGone: (id) => {
        const win = this.d.getMainWindow()
        if (win && !win.isDestroyed()) win.webContents.send(HOST_ACTION_GONE_EVENT, id)
      },
      actionsBlocked: () => (viewingPast() ? PAST_ACTIONS : null),
      onJoinRequest: (req) => {
        const win = this.d.getMainWindow()
        if (!win || win.isDestroyed()) return
        win.webContents.send(HOST_REQUEST_EVENT, req)
        if (!win.isFocused()) win.flashFrame(true)
      }
    })
    try {
      await host.start(addresses, port)
    } catch (err) {
      this.lastError = (err as Error).message
      throw err
    }
    this.host = host
    this.hosted = ctx
    this.lastError = null
    this.sendHostStatus()
    return host.status()
  }

  async stopHosting(reason: string | null = null): Promise<HostStatus> {
    const host = this.host
    this.host = null
    this.hosted = null
    this.sheets.clear()
    this.sharedViews = []
    this.frame = BLANK_FRAME
    if (host) await host.stop(reason)
    this.lastError = reason
    this.sendHostStatus()
    return this.status()
  }

  /** Hosting belongs to one campaign: stop when another one (or none) is open. */
  async campaignChanged(): Promise<void> {
    if (this.hosted && !this.isHosted(this.hosted)) await this.stopHosting(null)
  }

  /** A deleted campaign's paired PCs go with it. */
  forgetCampaign(worldId: string, campaignId: string): void {
    this.hostData.forget(worldId, campaignId)
  }

  requireHost(): GameHost {
    if (!this.host) throw new Error('The game isn’t being hosted.')
    return this.host
  }

  /** The renderer's latest player frame, the connected characters' own sheets and the shared items as players see them. */
  publish(frame: unknown, sheets: unknown, shared: unknown): void {
    if (!this.host || !isPlayerFrame(frame)) return
    // Phase 25: a map video too large to send reaches players as its still frame.
    const before = this.frame.scene
    this.frame = withRemoteStills(frame, (rel) => this.assetSize(rel))
    const after = this.frame.scene
    const tooBig = (s: PlayerFrame['scene']) => (s.kind === 'map' && s.media?.tooBig ? s.name : null)
    if (tooBig(before) !== tooBig(after)) this.sendHostStatus()
    if (Array.isArray(sheets)) {
      const connected = new Set(this.host.connectedCharacters())
      this.sheets = new Map(sheets.filter(isPlayerSheetLike).filter((s) => connected.has(s.id)).map((s) => [s.id, s]))
    }
    if (Array.isArray(shared)) this.sharedViews = sharedWithStills(shared.filter(isSharedView).slice(0, MAX_SHARED), (rel) => this.assetSize(rel))
    this.host.publish()
  }

  /** Sends an action from the joined-game window to the DM. */
  act(raw: unknown): string | null {
    const action = readPlayerAction(raw)
    if (!action) throw new Error('That action isn’t possible.')
    return this.client?.act(action) ?? null
  }

  /** A world file's size (sizes are kept: a map video doesn't change while it's shown). */
  private assetSizes = new Map<string, number | null>()
  private assetSize(rel: string): number | null {
    const dir = this.d.worlds.dir
    if (!dir) return null
    const key = `${dir}\0${rel}`
    if (!this.assetSizes.has(key)) {
      if (this.assetSizes.size > 200) this.assetSizes.clear()
      const abs = resolveAssetPath(dir, rel)
      let size: number | null = null
      try {
        const st = abs ? fs.lstatSync(abs) : null
        size = st?.isFile() ? st.size : null
      } catch {
        size = null
      }
      this.assetSizes.set(key, size)
    }
    return this.assetSizes.get(key) ?? null
  }

  private async readWorldAsset(rel: string): Promise<Buffer | null> {
    const dir = this.d.worlds.dir
    if (!dir || !this.hosted || !this.isHosted(this.hosted)) return null
    const abs = resolveAssetPath(dir, rel)
    if (!abs) return null
    const stat = await fs.promises.lstat(abs).catch(() => null)
    if (!stat?.isFile() || stat.size > ASSET_MAX_BYTES) return null
    return fs.promises.readFile(abs)
  }

  private campaign(): { worldId: string; campaignId: string } | null {
    const session = this.d.worlds.session()
    const campaignId = this.d.worlds.activeCampaignId
    return session && campaignId ? { worldId: session.world.id, campaignId } : null
  }

  private isHosted(ctx: { worldId: string; campaignId: string }): boolean {
    const now = this.campaign()
    return !!now && now.worldId === ctx.worldId && now.campaignId === ctx.campaignId
  }

  private sendHostStatus(): void {
    const win = this.d.getMainWindow()
    if (win && !win.isDestroyed()) win.webContents.send(HOST_CHANGED_EVENT, this.status())
  }

  /* -------------------------------- Joining -------------------------------- */

  /** An invite link from the system (a clicked `realmforge://` link): the DM window asks first. */
  offerInvite(argv: readonly string[]): void {
    const link = argv.find((a) => readInvite(a))
    if (!link) return
    this.pendingInvite = link
    const win = this.d.getMainWindow()
    if (win && !win.isDestroyed() && !win.webContents.isLoading()) win.webContents.send(JOIN_INVITE_EVENT, link)
  }

  takePendingInvite(): string | null {
    const link = this.pendingInvite
    this.pendingInvite = null
    return link
  }

  games(): JoinedGameView[] {
    return this.joined.list().map(joinedView)
  }

  forgetGame(id: string): JoinedGameView[] {
    if (this.clientGame?.id === id) this.leave()
    this.joined.remove(id)
    return this.games()
  }

  playerName(): string {
    try {
      return cleanPlayerName(fs.readFileSync(path.join(this.d.userData, REMOTE_NAME_FILE), 'utf8'))
    } catch {
      return ''
    }
  }

  join(args: { link?: unknown; gameId?: unknown; name?: unknown }): JoinStatus {
    const name = cleanPlayerName(args.name).slice(0, PLAYER_NAME_MAX)
    if (!name) throw new Error('Type the name the DM knows you by.')
    fs.mkdirSync(this.d.userData, { recursive: true })
    fs.writeFileSync(path.join(this.d.userData, REMOTE_NAME_FILE), name)
    const invite = readInvite(args.link)
    const saved = typeof args.gameId === 'string' ? this.joined.get(args.gameId) : null
    if (!invite && !saved) throw new Error('That isn’t a RealmForge invite link.')
    const certText = invite?.cert ?? saved!.cert
    const cert = certFromText(certText)
    if (!cert) throw new Error('That invite’s certificate is damaged. Ask the DM for a new invite.')
    this.leave(null)
    this.joinFrame = null
    this.clientGame = saved
    const client = new GameClient({
      addresses: invite?.addresses ?? saved!.addresses,
      cert,
      name,
      ...(invite ? { invite: invite.code } : { device: saved!.device }),
      onStatus: (st) => {
        if (client !== this.client) return
        this.joinStatus = st
        this.sendJoin(JOIN_CHANGED_EVENT, st)
      },
      onPaired: (info) => {
        this.clientGame = this.joined.put({
          game: info.game,
          character: info.character.name,
          addresses: invite?.addresses ?? saved?.addresses ?? [],
          cert: certText,
          device: info.device,
          name,
          lastJoined: Date.now()
        })
      },
      onJoined: (info) => {
        if (this.clientGame) this.joined.touch(this.clientGame.id, { game: info.game, character: info.character.name, lastJoined: Date.now(), name })
      },
      onFrame: (frame, you, controls, shared) => {
        if (client !== this.client) return
        this.joinFrame = { frame, you, controls, shared }
        const win = this.d.getJoinWindow()
        if (win && !win.isDestroyed()) win.webContents.send(JOIN_FRAME_EVENT, this.joinFrame)
      },
      onAck: (id, status, text) => {
        if (client !== this.client) return
        const win = this.d.getJoinWindow()
        if (win && !win.isDestroyed()) win.webContents.send(JOIN_ACK_EVENT, { id, status, text })
      }
    })
    this.client = client
    this.joinStatus = client.current
    this.d.openJoinWindow()
    client.start()
    return client.current
  }

  /** Leaves the joined game and closes its window. */
  leave(message: string | null = 'You left the game.'): void {
    const client = this.client
    this.client = null
    this.joinFrame = null
    this.clientGame = null
    if (client) {
      client.leave(message ?? undefined)
      this.joinStatus = { ...client.current }
      this.sendJoin(JOIN_CHANGED_EVENT, this.joinStatus)
    }
    if (message !== null) this.d.closeJoinWindow()
  }

  joinState(): JoinStatus {
    return { ...this.joinStatus }
  }

  joinCurrent(): JoinedFrame | null {
    return this.joinFrame
  }

  /** Files for the join window (`rforge-remote://game/<path>`), from memory or the host. */
  joinAsset(rel: string): Promise<Buffer | null> {
    return this.client ? this.client.asset(rel) : Promise.resolve(null)
  }

  private sendJoin(channel: string, payload: unknown): void {
    for (const win of [this.d.getMainWindow(), this.d.getJoinWindow()]) if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }

  async shutdown(): Promise<void> {
    this.client?.leave()
    this.client = null
    await this.stopHosting(null)
  }
}

export function registerGameIpc(game: GameService): void {
  handle('host:addresses', () => game.addresses())
  handle('host:status', () => game.status())
  handle('host:start', (_e, opts) => game.startHosting(opts ?? { addresses: [], port: NaN }))
  handle('host:stop', () => game.stopHosting(null))
  handle('host:invite', (_e, characterId) => {
    if (typeof characterId !== 'string') throw new Error('Pick a character')
    return game.requireHost().createInvite(characterId)
  })
  handle('host:cancelInvite', (_e, id) => {
    if (typeof id === 'string') game.requireHost().cancelInvite(id)
    return game.status()
  })
  handle('host:decide', (_e, id, allow) => {
    if (typeof id === 'string') game.requireHost().decide(id, allow === true)
  })
  handle('host:kick', (_e, id) => {
    if (typeof id === 'string') game.requireHost().kick(id)
  })
  handle('host:remove', (_e, id) => {
    if (typeof id === 'string') game.requireHost().removeDevice(id)
  })
  handle('host:pause', (_e, paused) => game.requireHost().setPaused(paused === true))
  handle('host:askEveryTime', (_e, ask) => game.requireHost().setAskEveryTime(ask === true))
  handle('host:publish', (_e, frame, sheets, shared) => game.publish(frame, sheets, shared))
  handle('host:controls', (_e, controls) => game.setControls(controls))
  handle('host:takeOver', (_e, characterId, on) => {
    if (typeof characterId === 'string') game.requireHost().setTakenOver(characterId, on === true)
    return game.status()
  })
  handle('host:answer', (_e, id, status, text) => {
    if (typeof id !== 'string' || (status !== 'done' && status !== 'refused')) return
    game.requireHost().answer(id, status, typeof text === 'string' ? text : '')
  })
  handle('host:share', (_e, input) => game.share(input ?? {}))
  handle('host:unshare', (_e, id) => game.unshare(String(id)))

  handle('join:read', (_e, text) => readInvite(text))
  handle('join:pending', () => game.takePendingInvite())
  handle('join:start', (_e, args) => game.join(args ?? {}))
  handle('join:leave', () => game.leave())
  handle('join:status', () => game.joinState())
  handle('join:current', () => game.joinCurrent())
  handle('join:act', (_e, action) => game.act(action))
  handle('join:games', () => game.games())
  handle('join:forget', (_e, id) => game.forgetGame(String(id)))
  handle('join:playerName', () => game.playerName())
}

/** An invite link whose certificate really is a certificate; null otherwise. */
function readInvite(text: unknown): GameInvite | null {
  const invite = parseInvite(text)
  return invite && certFromText(invite.cert) ? invite : null
}
