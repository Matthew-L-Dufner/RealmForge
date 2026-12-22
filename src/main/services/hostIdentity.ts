import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isHostCertText } from '../../shared/gameProtocol'
import type { SecretCipher } from './secretStore'

/**
 * The DM's game host identity (Phase 22a): an ECDSA P-384 key and a self-signed certificate made
 * once on this PC. Invite links carry the certificate itself and players' apps trust that
 * certificate alone (as the only CA, and it must be exactly the one the host shows), so no public
 * certificate authority (and no internet) is involved.
 */
export interface HostIdentity {
  /** PKCS#8 PEM. */
  key: string
  /** X.509 PEM. */
  cert: string
  /** SHA-256 of the certificate's DER, 64 upper-case hex digits. */
  fingerprint: string
}

/* ------------------------------- Tiny DER -------------------------------- */

function der(tag: number, content: Buffer): Buffer {
  const n = content.length
  let len: Buffer
  if (n < 0x80) len = Buffer.from([n])
  else {
    const bytes: number[] = []
    for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff)
    len = Buffer.from([0x80 | bytes.length, ...bytes])
  }
  return Buffer.concat([Buffer.from([tag]), len, content])
}
const seq = (...parts: Buffer[]) => der(0x30, Buffer.concat(parts))
const set = (...parts: Buffer[]) => der(0x31, Buffer.concat(parts))
const explicit = (n: number, content: Buffer) => der(0xa0 + n, content)
const utf8 = (s: string) => der(0x0c, Buffer.from(s, 'utf8'))
const bitString = (b: Buffer) => der(0x03, Buffer.concat([Buffer.from([0]), b]))

function integer(b: Buffer): Buffer {
  let i = 0
  while (i < b.length - 1 && b[i] === 0) i++
  let v = b.subarray(i)
  if ((v[0] ?? 0) & 0x80) v = Buffer.concat([Buffer.from([0]), v])
  return der(0x02, v)
}

function oid(dotted: string): Buffer {
  const parts = dotted.split('.').map(Number)
  const out: number[] = [parts[0]! * 40 + parts[1]!]
  for (const p of parts.slice(2)) {
    const stack: number[] = []
    let v = p
    do {
      stack.unshift(v & 0x7f)
      v = Math.floor(v / 128)
    } while (v > 0)
    for (let i = 0; i < stack.length - 1; i++) stack[i]! |= 0x80
    out.push(...stack)
  }
  return der(0x06, Buffer.from(out))
}

function time(d: Date): Buffer {
  const pad = (n: number) => String(n).padStart(2, '0')
  const body = `${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  const y = d.getUTCFullYear()
  // RFC 5280: UTCTime through 2049, GeneralizedTime from 2050.
  return y < 2050 ? der(0x17, Buffer.from(`${pad(y % 100)}${body}`)) : der(0x18, Buffer.from(`${y}${body}`))
}

const ECDSA_SHA384 = '1.2.840.10045.4.3.3'
const COMMON_NAME = '2.5.4.3'
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000
/** Valid from well before it is made, so a player's PC whose clock runs behind still accepts it. */
const NOT_BEFORE = Date.UTC(2020, 0, 1)

/** Makes a new key and self-signed certificate (valid 20 years). */
export function createHostIdentity(name = 'RealmForge game host', now = Date.now()): HostIdentity {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' })
  const spki = publicKey.export({ type: 'spki', format: 'der' })
  const alg = seq(oid(ECDSA_SHA384))
  const subject = seq(set(seq(oid(COMMON_NAME), utf8(name))))
  const serial = crypto.randomBytes(16)
  serial[0] = (serial[0]! & 0x7f) | 0x01
  const tbs = seq(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    alg,
    subject,
    seq(time(new Date(Math.min(NOT_BEFORE, now))), time(new Date(now + 20 * YEAR_MS))),
    subject,
    spki
  )
  const signature = crypto.sign('sha384', tbs, privateKey)
  const certDer = seq(tbs, alg, bitString(signature))
  const b64 = certDer.toString('base64').replace(/(.{64})/g, '$1\n').trim()
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`,
    fingerprint: certFingerprint(certDer)
  }
}

export function certFingerprint(certDer: Buffer): string {
  return crypto.createHash('sha256').update(certDer).digest('hex').toUpperCase()
}

/** The certificate as an invite carries it: DER in base64url. */
export function certToText(pem: string): string {
  return new crypto.X509Certificate(pem).raw.toString('base64url')
}

/** An invite's certificate as PEM, or null when the text isn't exactly one certificate. */
export function certFromText(text: unknown): string | null {
  if (!isHostCertText(text)) return null
  try {
    const der = Buffer.from(text, 'base64url')
    const x = new crypto.X509Certificate(der)
    return x.raw.equals(der) ? x.toString() : null
  } catch {
    return null
  }
}

/** Checks a stored identity: the certificate parses, is ours and matches the key. */
export function checkHostIdentity(v: unknown): HostIdentity | null {
  if (!v || typeof v !== 'object') return null
  const { key, cert } = v as Partial<HostIdentity>
  if (typeof key !== 'string' || typeof cert !== 'string') return null
  try {
    const x = new crypto.X509Certificate(cert)
    const priv = crypto.createPrivateKey(key)
    if (!x.checkPrivateKey(priv)) return null
    if (Date.parse(x.validTo) < Date.now() + YEAR_MS) return null
    return { key, cert, fingerprint: certFingerprint(x.raw) }
  } catch {
    return null
  }
}

/**
 * Keeps the identity in the app's user-data folder, encrypted with the OS keychain (DPAPI on
 * Windows), never in a world. Without OS encryption it lives in memory for this run only, so
 * invites and paired PCs from an earlier run stop working.
 */
export class HostIdentityStore {
  private cached: HostIdentity | null = null

  constructor(
    private readonly file: string,
    private readonly cipher: SecretCipher
  ) {}

  get(): HostIdentity {
    if (this.cached) return this.cached
    const stored = this.read()
    if (stored) return (this.cached = stored)
    const made = createHostIdentity()
    this.cached = made
    if (this.cipher.isEncryptionAvailable()) {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, this.cipher.encryptString(JSON.stringify({ key: made.key, cert: made.cert })), { mode: 0o600 })
    }
    return made
  }

  get persisted(): boolean {
    return fs.existsSync(this.file)
  }

  private read(): HostIdentity | null {
    try {
      if (!fs.existsSync(this.file) || !this.cipher.isEncryptionAvailable()) return null
      return checkHostIdentity(JSON.parse(this.cipher.decryptString(fs.readFileSync(this.file))))
    } catch {
      return null
    }
  }
}
