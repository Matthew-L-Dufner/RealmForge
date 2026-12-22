import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_GAME_PORT,
  DEVICE_ID_RE,
  DEVICE_SECRET_RE,
  MAX_SHARED,
  formatAddress,
  isHostCertText,
  isSharedRef,
  normalizeControls,
  parseAddress,
  type DeviceCredential,
  type GameAddress,
  type JoinedGameView
} from '../../shared/gameProtocol'
import type { SecretCipher } from './secretStore'
import { emptyHostGameData, type HostGameData, type PairedDevice, type StoredInvite } from './gameHost'

/**
 * Where hosting and joining keep their state (Phase 22a): JSON files in the app's user-data folder,
 * never in a world folder or its backups. The DM's file holds paired PCs and invites per world +
 * campaign as hashes only; the player's file holds the games they joined with the PC's secret
 * encrypted by the OS keychain (in memory only when that isn't available).
 */
function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')
const HEX64 = /^[0-9a-f]{64}$/

function cleanHostData(raw: unknown): HostGameData {
  const r = isObj(raw) ? raw : {}
  const port = typeof r['port'] === 'number' && Number.isInteger(r['port']) && r['port'] >= 1024 && r['port'] <= 65535 ? r['port'] : DEFAULT_GAME_PORT
  const devices: PairedDevice[] = (Array.isArray(r['devices']) ? r['devices'] : []).filter(isObj).flatMap((d) =>
    typeof d['id'] === 'string' && DEVICE_ID_RE.test(d['id']) && typeof d['secretHash'] === 'string' && HEX64.test(d['secretHash'])
      ? [
          {
            id: d['id'],
            name: str(d['name'], 40),
            characterId: str(d['characterId'], 64),
            secretHash: d['secretHash'],
            pairedAt: typeof d['pairedAt'] === 'number' ? d['pairedAt'] : 0,
            lastSeen: typeof d['lastSeen'] === 'number' ? d['lastSeen'] : null
          }
        ]
      : []
  )
  const invites: StoredInvite[] = (Array.isArray(r['invites']) ? r['invites'] : []).filter(isObj).flatMap((i) =>
    typeof i['id'] === 'string' && typeof i['codeHash'] === 'string' && HEX64.test(i['codeHash']) && typeof i['expiresAt'] === 'number'
      ? [
          {
            id: str(i['id'], 32),
            characterId: str(i['characterId'], 64),
            codeHash: i['codeHash'],
            expiresAt: i['expiresAt'],
            addresses: (Array.isArray(i['addresses']) ? i['addresses'] : []).filter((a): a is string => typeof a === 'string').slice(0, 6)
          }
        ]
      : []
  )
  const addresses = (Array.isArray(r['addresses']) ? r['addresses'] : []).filter((a): a is string => typeof a === 'string').slice(0, 12)
  const shared = (Array.isArray(r['shared']) ? r['shared'] : []).filter(isSharedRef).slice(0, MAX_SHARED)
  return { ...emptyHostGameData(port), devices, invites, askEveryTime: r['askEveryTime'] === true, addresses, controls: normalizeControls(r['controls']), shared }
}

/** The DM's side: one entry per world + campaign. */
export class HostDataStore {
  constructor(private readonly file: string) {}

  get(worldId: string, campaignId: string): HostGameData {
    const all = readJson(this.file)
    return cleanHostData(isObj(all) ? all[`${worldId}/${campaignId}`] : null)
  }

  save(worldId: string, campaignId: string, data: HostGameData): void {
    const all = readJson(this.file)
    const next = isObj(all) ? { ...all } : {}
    next[`${worldId}/${campaignId}`] = data
    writeJson(this.file, next)
  }

  /** Forgets a campaign's paired PCs and invites (the campaign was deleted). */
  forget(worldId: string, campaignId: string): void {
    const all = readJson(this.file)
    if (!isObj(all) || !(`${worldId}/${campaignId}` in all)) return
    const next = { ...all }
    delete next[`${worldId}/${campaignId}`]
    writeJson(this.file, next)
  }
}

/** A game the player joined: where it is, which certificate to expect, and this PC's credential. */
export interface JoinedGame {
  id: string
  game: string
  character: string
  addresses: GameAddress[]
  /** The DM's certificate as the invite carried it (DER, base64url). */
  cert: string
  device: DeviceCredential
  name: string
  lastJoined: number
}

export function joinedView(g: JoinedGame): JoinedGameView {
  return { id: g.id, game: g.game, character: g.character, addresses: g.addresses.map(formatAddress), lastJoined: g.lastJoined }
}

/** The player's side. Secrets are encrypted with the OS keychain; without it the list lasts until the app closes. */
export class JoinedGamesStore {
  private memory: JoinedGame[] | null = null

  constructor(
    private readonly file: string,
    private readonly cipher: SecretCipher
  ) {}

  list(): JoinedGame[] {
    if (this.memory) return this.memory.map((g) => ({ ...g }))
    if (!this.cipher.isEncryptionAvailable()) return []
    const raw = readJson(this.file)
    const games = isObj(raw) && Array.isArray(raw['games']) ? raw['games'] : []
    return games.filter(isObj).flatMap((g) => {
      const cert = typeof g['cert'] === 'string' ? g['cert'] : ''
      const deviceId = str(g['deviceId'], 64)
      let secret = ''
      try {
        secret = typeof g['secret'] === 'string' ? this.cipher.decryptString(Buffer.from(g['secret'], 'base64')) : ''
      } catch {
        secret = ''
      }
      const addresses = (Array.isArray(g['addresses']) ? g['addresses'] : [])
        .map((a) => (typeof a === 'string' ? parseAddress(a) : null))
        .filter((a): a is GameAddress => !!a)
      if (!isHostCertText(cert) || !DEVICE_ID_RE.test(deviceId) || !DEVICE_SECRET_RE.test(secret) || addresses.length === 0) return []
      return [
        {
          id: str(g['id'], 32),
          game: str(g['game'], 80),
          character: str(g['character'], 80),
          addresses,
          cert,
          device: { id: deviceId, secret },
          name: str(g['name'], 40),
          lastJoined: typeof g['lastJoined'] === 'number' ? g['lastJoined'] : 0
        }
      ]
    })
  }

  get(id: string): JoinedGame | null {
    return this.list().find((g) => g.id === id) ?? null
  }

  /** Adds or replaces the game with the same host certificate and character. */
  put(game: Omit<JoinedGame, 'id'> & { id?: string }): JoinedGame {
    const list = this.list()
    const same = list.find((g) => g.id === game.id) ?? list.find((g) => g.cert === game.cert && g.character === game.character)
    const saved: JoinedGame = { ...game, id: same?.id ?? game.id ?? crypto.randomBytes(9).toString('base64url') }
    this.write([saved, ...list.filter((g) => g.id !== saved.id)].slice(0, 30))
    return saved
  }

  touch(id: string, patch: Partial<Pick<JoinedGame, 'game' | 'character' | 'lastJoined' | 'name'>>): void {
    const list = this.list()
    const g = list.find((x) => x.id === id)
    if (!g) return
    Object.assign(g, patch)
    this.write(list)
  }

  remove(id: string): void {
    this.write(this.list().filter((g) => g.id !== id))
  }

  private write(list: JoinedGame[]): void {
    if (!this.cipher.isEncryptionAvailable()) {
      this.memory = list
      return
    }
    writeJson(this.file, {
      games: list.map((g) => ({
        id: g.id,
        game: g.game,
        character: g.character,
        addresses: g.addresses.map(formatAddress),
        cert: g.cert,
        deviceId: g.device.id,
        secret: this.cipher.encryptString(g.device.secret).toString('base64'),
        name: g.name,
        lastJoined: g.lastJoined
      }))
    })
  }
}
