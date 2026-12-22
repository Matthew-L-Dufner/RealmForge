/**
 * Players on their own PCs (Phase 22a): what goes over the wire between the DM's RealmForge (the
 * host) and a player's RealmForge, invite links and checks on everything that arrives. Pure, used by
 * Main (host and client), the renderer (join dialog, Players panel) and tests. The design is in
 * PRD.md (*Phase 22 design*): one TLS port with a pinned certificate, length-prefixed JSON, no web
 * server, invites and paired PCs, and only player-safe data leaving the DM's PC.
 */
import type { AbilityKey } from './statblock'
import type { Coins } from './domain'
import { isPlayerFrame, type PlayerFrame } from './playerView'

/** Bumped on incompatible changes: a mismatch refuses the join with "Update RealmForge". */
export const GAME_PROTOCOL_VERSION = 1
export const INVITE_SCHEME = 'realmforge'
export const DEFAULT_GAME_PORT = 47610
/** Players connected at once. */
export const MAX_PLAYERS = 8
/** Largest message a player may send (bytes, after the length prefix). */
export const CLIENT_MESSAGE_MAX = 64 * 1024
/** Largest message the host sends (frames with long fog lists, asset chunks). */
export const HOST_MESSAGE_MAX = 8 * 1024 * 1024
/** Bytes of a file per asset message (sent base64). */
export const ASSET_CHUNK_BYTES = 192 * 1024
/** Files larger than this are never sent. */
export const ASSET_MAX_BYTES = 60 * 1024 * 1024
/** A new connection must authenticate within this time. */
export const HANDSHAKE_MS = 10_000
/** An invite is good for this long (or one use). */
export const INVITE_TTL_MS = 24 * 60 * 60 * 1000

export const PLAYER_NAME_MAX = 40
const GAME_NAME_MAX = 80

/* --------------------------------- Sheet --------------------------------- */

/** A player's own character, in full (only ever sent to that player). Never notes. */
export interface PlayerSheet {
  id: string
  name: string
  species: string
  classes: string
  level: number
  portraitPath: string | null
  hp: { current: number; max: number; temp: number }
  ac: number
  speed: number
  initiativeBonus: number
  passives: { perception: number; insight: number; investigation: number }
  spellSaveDc: number | null
  senses: string
  abilities: Record<AbilityKey, number>
  /** null in milestone campaigns. */
  xp: number | null
  coins: Coins
  inspiration: boolean
  exhaustion: number
  conditions: string[]
  concentration: string | null
  deathSaves: { success: number; fail: number; stable: boolean } | null
  /** Spell levels with slots. */
  slots: { level: number; max: number; used: number }[]
  pact: { level: number; max: number; used: number } | null
  spells: { name: string; level: number; prepared: boolean; concentration: boolean }[]
  /** What the character carries (no notes). */
  items: { name: string; qty: number; attuned: boolean }[]
  languages: string[]
}

/* -------------------------------- Messages ------------------------------- */

export type RefuseReason = 'invite' | 'version' | 'full' | 'denied' | 'removed' | 'busy' | 'slow' | 'bad'

export const REFUSE_TEXT: Record<RefuseReason, string> = {
  invite: 'That invite has expired, was already used or was cancelled. Ask the DM for a new one.',
  version: 'This game needs the same version of RealmForge as the DM. Update RealmForge.',
  full: 'The game is full.',
  denied: 'The DM didn’t let you in.',
  removed: 'The DM removed this PC from the game. Ask for a new invite.',
  busy: 'Too many tries. Wait a minute and try again.',
  slow: 'The connection was too slow to join.',
  bad: 'Something went wrong talking to the DM’s RealmForge.'
}

export type ByeReason = 'kicked' | 'stopped' | 'removed'

export const BYE_TEXT: Record<ByeReason, string> = {
  kicked: 'The DM disconnected you.',
  stopped: 'The DM stopped hosting the game.',
  removed: 'The DM removed this PC from the game.'
}

export interface DeviceCredential {
  id: string
  secret: string
}

/** Player → host. */
export type ClientMessage =
  | { t: 'hello'; v: number; name: string; invite?: string; device?: DeviceCredential }
  | { t: 'asset'; path: string }
  | { t: 'pong' }

/** Host → player. */
export type HostMessage =
  | { t: 'wait' }
  | { t: 'welcome'; game: string; character: { id: string; name: string }; device?: DeviceCredential }
  | { t: 'refused'; reason: RefuseReason }
  | { t: 'frame'; frame: PlayerFrame; you: PlayerSheet | null }
  | { t: 'paused'; paused: boolean }
  | { t: 'asset'; path: string; seq: number; last: boolean; size: number; data: string }
  | { t: 'assetMissing'; path: string }
  | { t: 'ping' }
  | { t: 'bye'; reason: ByeReason }

const REFUSE_REASONS = new Set<string>(Object.keys(REFUSE_TEXT))
const BYE_REASONS = new Set<string>(Object.keys(BYE_TEXT))

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max

/** 16 random bytes, base64url. */
export const INVITE_CODE_RE = /^[A-Za-z0-9_-]{22}$/
/** 32 random bytes, base64url. */
export const DEVICE_SECRET_RE = /^[A-Za-z0-9_-]{43}$/
export const DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/

/** A world-relative asset path the host may serve: maps/, tokens/ or handouts/, no `..` or odd characters. */
export function isGameAssetPath(p: unknown): p is string {
  if (typeof p !== 'string' || p.length > 300) return false
  if (!/^(maps|tokens|handouts)\/[^\\:\0]+$/.test(p)) return false
  return p.split('/').every((s) => s.length > 0 && s !== '.' && s !== '..')
}

/** Trims a typed player name to something printable and short. */
export function cleanPlayerName(v: unknown): string {
  return typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e]/g, '')
        .trim()
        .slice(0, PLAYER_NAME_MAX)
    : ''
}

/** Checks a message from a player; anything else closes the connection. */
export function readClientMessage(raw: unknown): ClientMessage | null {
  if (!isObj(raw)) return null
  switch (raw['t']) {
    case 'hello': {
      if (typeof raw['v'] !== 'number' || !Number.isInteger(raw['v'])) return null
      if (!isStr(raw['name'], 200)) return null
      const name = cleanPlayerName(raw['name'])
      const msg: ClientMessage = { t: 'hello', v: raw['v'], name }
      if (raw['invite'] !== undefined) {
        if (typeof raw['invite'] !== 'string' || !INVITE_CODE_RE.test(raw['invite'])) return null
        msg.invite = raw['invite']
      }
      if (raw['device'] !== undefined) {
        const d = raw['device']
        if (!isObj(d) || typeof d['id'] !== 'string' || typeof d['secret'] !== 'string') return null
        if (!DEVICE_ID_RE.test(d['id']) || !DEVICE_SECRET_RE.test(d['secret'])) return null
        msg.device = { id: d['id'], secret: d['secret'] }
      }
      if (!msg.invite === !msg.device) return null
      return msg
    }
    case 'asset':
      return isGameAssetPath(raw['path']) ? { t: 'asset', path: raw['path'] } : null
    case 'pong':
      return { t: 'pong' }
    default:
      return null
  }
}

/** Checks a message from the host (the player's app treats the host's data as untrusted too). */
export function readHostMessage(raw: unknown): HostMessage | null {
  if (!isObj(raw)) return null
  switch (raw['t']) {
    case 'wait':
    case 'ping':
      return { t: raw['t'] }
    case 'welcome': {
      const c = raw['character']
      if (!isStr(raw['game'], GAME_NAME_MAX * 2) || !isObj(c) || !isStr(c['id'], 64) || !isStr(c['name'], 200)) return null
      const msg: HostMessage = { t: 'welcome', game: raw['game'], character: { id: c['id'], name: c['name'] } }
      const d = raw['device']
      if (d !== undefined) {
        if (!isObj(d) || typeof d['id'] !== 'string' || typeof d['secret'] !== 'string') return null
        if (!DEVICE_ID_RE.test(d['id']) || !DEVICE_SECRET_RE.test(d['secret'])) return null
        msg.device = { id: d['id'], secret: d['secret'] }
      }
      return msg
    }
    case 'refused':
      return typeof raw['reason'] === 'string' && REFUSE_REASONS.has(raw['reason']) ? { t: 'refused', reason: raw['reason'] as RefuseReason } : null
    case 'bye':
      return typeof raw['reason'] === 'string' && BYE_REASONS.has(raw['reason']) ? { t: 'bye', reason: raw['reason'] as ByeReason } : null
    case 'paused':
      return typeof raw['paused'] === 'boolean' ? { t: 'paused', paused: raw['paused'] } : null
    case 'frame': {
      if (!isPlayerFrame(raw['frame'])) return null
      const you = raw['you']
      if (you !== null && !isPlayerSheetLike(you)) return null
      return { t: 'frame', frame: raw['frame'] as PlayerFrame, you: (you as PlayerSheet | null) ?? null }
    }
    case 'asset': {
      const { path, seq, last, size, data } = raw
      if (!isGameAssetPath(path) || typeof last !== 'boolean' || typeof data !== 'string') return null
      if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) return null
      if (typeof size !== 'number' || !Number.isInteger(size) || size < 0 || size > ASSET_MAX_BYTES) return null
      if (data.length > Math.ceil((ASSET_CHUNK_BYTES * 4) / 3) + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return null
      return { t: 'asset', path, seq, last, size, data }
    }
    case 'assetMissing':
      return isGameAssetPath(raw['path']) ? { t: 'assetMissing', path: raw['path'] } : null
    default:
      return null
  }
}

/** Basic shape check for a sheet (from our own renderer, or from the host). */
export function isPlayerSheetLike(v: unknown): v is PlayerSheet {
  if (!isObj(v)) return false
  const hp = v['hp']
  return (
    typeof v['id'] === 'string' &&
    typeof v['name'] === 'string' &&
    isObj(hp) &&
    typeof hp['current'] === 'number' &&
    isObj(v['abilities']) &&
    Array.isArray(v['slots']) &&
    Array.isArray(v['spells']) &&
    Array.isArray(v['items']) &&
    Array.isArray(v['conditions'])
  )
}

/** Every world file a frame (and the player's sheet) shows: the only files the host serves to that player. */
export function frameAssetPaths(frame: PlayerFrame, you: PlayerSheet | null = null): string[] {
  const out = new Set<string>()
  const add = (p: string | null | undefined) => {
    if (p && isGameAssetPath(p)) out.add(p)
  }
  const s = frame.scene
  if (s.kind === 'map') {
    add(s.imagePath)
    for (const t of s.combat) add(t.portraitPath)
  } else if (s.kind === 'handout') add(s.imagePath)
  else if (s.kind === 'board') for (const e of [...s.places, ...s.people, ...s.lore]) add(e.portraitPath)
  for (const m of frame.party ?? []) add(m.portraitPath)
  add(you?.portraitPath)
  return [...out]
}

/* --------------------------------- Invites -------------------------------- */

export interface GameAddress {
  host: string
  port: number
}

/** What an invite link carries. Nothing secret about the world; the code works once. */
export interface GameInvite {
  v: number
  /** The campaign's name, shown before joining. */
  game: string
  /** The character the invite is for. */
  character: string
  /** Addresses to try in order (home network, private network). */
  addresses: GameAddress[]
  code: string
  /**
   * The host's self-signed certificate (DER, base64url). The player's app trusts this certificate
   * and nothing else for the game: it is the only CA and must be the certificate the host shows.
   */
  cert: string
}

const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const IPV6_RE = /^[0-9a-fA-F:]{2,39}$/

/** Only IP addresses (no names to look up), so joining never touches DNS or the internet by itself. */
export function isIpAddress(host: string): boolean {
  return IPV4_RE.test(host) || (IPV6_RE.test(host) && host.includes(':'))
}

export function formatAddress(a: GameAddress): string {
  return a.host.includes(':') ? `[${a.host}]:${a.port}` : `${a.host}:${a.port}`
}

export function parseAddress(text: string): GameAddress | null {
  const m = /^\[([0-9a-fA-F:]+)\]:(\d{1,5})$/.exec(text) ?? /^([\d.]+):(\d{1,5})$/.exec(text)
  if (!m) return null
  const host = m[1]!
  const port = Number(m[2])
  if (!isIpAddress(host) || !Number.isInteger(port) || port < 1024 || port > 65535) return null
  return { host, port }
}

/** A host certificate as an invite carries it: DER in base64url (an ECDSA P-384 certificate is ~500 characters). */
export const HOST_CERT_RE = /^[A-Za-z0-9_-]{200,2400}$/
export const isHostCertText = (c: unknown): c is string => typeof c === 'string' && HOST_CERT_RE.test(c)

/** `realmforge://join?...`: what the DM sends a player. */
export function inviteLink(inv: GameInvite): string {
  const q = new URLSearchParams()
  q.set('v', String(inv.v))
  q.set('game', inv.game.slice(0, GAME_NAME_MAX))
  q.set('as', inv.character.slice(0, GAME_NAME_MAX))
  q.set('at', inv.addresses.map(formatAddress).join(','))
  q.set('code', inv.code)
  q.set('cert', inv.cert)
  return `${INVITE_SCHEME}://join?${q.toString()}`
}

/** Reads an invite link, also from text pasted around it (a chat message). Null when it isn't a whole, valid invite. */
export function parseInvite(text: unknown): GameInvite | null {
  if (typeof text !== 'string' || text.length > 8000) return null
  const m = new RegExp(`${INVITE_SCHEME}://join\\?[^\\s<>"']+`, 'i').exec(text)
  if (!m) return null
  let q: URLSearchParams
  try {
    q = new URLSearchParams(m[0].slice(m[0].indexOf('?') + 1))
  } catch {
    return null
  }
  const v = Number(q.get('v'))
  const code = q.get('code') ?? ''
  const cert = q.get('cert') ?? ''
  const addresses = (q.get('at') ?? '')
    .split(',')
    .map((a) => parseAddress(a.trim()))
    .filter((a): a is GameAddress => !!a)
    .slice(0, 6)
  if (!Number.isInteger(v) || v < 1 || !INVITE_CODE_RE.test(code) || !isHostCertText(cert) || addresses.length === 0) return null
  const clean = (s: string | null) => cleanPlayerName((s ?? '').slice(0, GAME_NAME_MAX * 2)).slice(0, GAME_NAME_MAX) || '?'
  return {
    v,
    game: clean(q.get('game')),
    character: clean(q.get('as')),
    addresses,
    code,
    cert
  }
}

/* ------------------------------ Shared shapes ----------------------------- */

/** A network address of the DM's PC that hosting can listen on. */
export interface HostAddressOption {
  address: string
  family: 'IPv4' | 'IPv6'
  /** e.g. "Wi-Fi", "Ethernet", "Tailscale". */
  adapter: string
  kind: 'home' | 'private' | 'loopback' | 'other'
}

/** Private network apps (Tailscale and others) hand out addresses in 100.64.0.0/10; home networks use 10/8, 172.16/12 and 192.168/16. */
export function addressKind(address: string, family: 'IPv4' | 'IPv6'): HostAddressOption['kind'] {
  if (family === 'IPv4') {
    const p = address.split('.').map(Number)
    const [a = 0, b = 0] = p
    if (a === 127) return 'loopback'
    if (a === 100 && b >= 64 && b <= 127) return 'private'
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'home'
    return 'other'
  }
  const lower = address.toLowerCase()
  if (lower === '::1') return 'loopback'
  if (lower.startsWith('fd7a:115c:a1e0')) return 'private'
  if (lower.startsWith('fd') || lower.startsWith('fc')) return 'home'
  return 'other'
}

/** A player asking to join, shown to the DM with Allow / Refuse. */
export interface HostJoinRequest {
  id: string
  name: string
  characterName: string
  address: string
  /** First time this PC joins (an invite), or a paired PC (ask every time). */
  first: boolean
}

export type HostPlayerState = 'waiting' | 'connected' | 'offline'

/** One player as the DM's Players panel shows them. */
export interface HostPlayerView {
  /** Connection id while waiting for approval, else the paired PC's id. */
  id: string
  name: string
  characterId: string
  characterName: string
  state: HostPlayerState
  address: string | null
  since: number | null
  lastSeen: number | null
}

export interface HostInviteView {
  id: string
  characterId: string
  characterName: string
  link: string
  addresses: string[]
  expiresAt: number
}

export interface HostStatus {
  hosting: boolean
  port: number
  /** Addresses being listened on. */
  addresses: string[]
  paused: boolean
  /** Ask the DM again each time a paired PC reconnects. */
  askEveryTime: boolean
  fingerprint: string
  players: HostPlayerView[]
  invites: HostInviteView[]
  /** Why hosting stopped or failed to start. */
  error: string | null
}

export type JoinState = 'idle' | 'connecting' | 'waiting' | 'joined' | 'reconnecting' | 'ended'

/** The player's side: one game at a time. */
export interface JoinStatus {
  state: JoinState
  game: string | null
  character: string | null
  address: string | null
  paused: boolean
  /** Why it ended (refused, kicked, stopped, lost). */
  message: string | null
}

/** A game this PC has joined before (reconnect without an invite). Secrets never leave Main. */
export interface JoinedGameView {
  id: string
  game: string
  character: string
  addresses: string[]
  lastJoined: number
}
