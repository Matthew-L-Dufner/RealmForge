/**
 * Framing for the game connection (Phase 22a): each message is a 4-byte big-endian length and that
 * many bytes of UTF-8 JSON. No HTTP, nothing a browser can open. A message over the cap, an empty
 * one or one that isn't JSON is an error and the connection is closed.
 */
export class WireError extends Error {}

/** Key exchange for the game's TLS 1.3: the post-quantum hybrid first, classic curves for older builds. */
export const GAME_TLS_CURVES = 'X25519MLKEM768:X25519:P-384'

export function encodeMessage(msg: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(msg), 'utf8')
  const head = Buffer.alloc(4)
  head.writeUInt32BE(body.length, 0)
  return Buffer.concat([head, body])
}

/** Collects bytes from a socket and yields whole messages (parsed JSON, still unchecked). */
export class MessageReader {
  private chunks: Buffer[] = []
  private size = 0

  constructor(private readonly max: number) {}

  push(chunk: Buffer): unknown[] {
    this.chunks.push(chunk)
    this.size += chunk.length
    const out: unknown[] = []
    while (this.size >= 4) {
      const head = this.peek(4)
      const len = head.readUInt32BE(0)
      if (len === 0 || len > this.max) throw new WireError(`Message of ${len} bytes refused`)
      if (this.size < 4 + len) break
      const all = this.take(4 + len)
      try {
        out.push(JSON.parse(all.subarray(4).toString('utf8')))
      } catch {
        throw new WireError('Message is not JSON')
      }
    }
    return out
  }

  /** Bytes waiting for the rest of their message. */
  get buffered(): number {
    return this.size
  }

  private peek(n: number): Buffer {
    const first = this.chunks[0]!
    if (first.length >= n) return first.subarray(0, n)
    const joined = Buffer.concat(this.chunks)
    this.chunks = [joined]
    return joined.subarray(0, n)
  }

  private take(n: number): Buffer {
    const joined = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks)
    const out = joined.subarray(0, n)
    const rest = joined.subarray(n)
    this.chunks = rest.length > 0 ? [rest] : []
    this.size = rest.length
    return out
  }
}

/** A simple token bucket: `burst` messages at once, refilled at `perSecond`. */
export class RateLimit {
  private tokens: number
  private last: number

  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
    private readonly now: () => number = Date.now
  ) {
    this.tokens = burst
    this.last = now()
  }

  take(): boolean {
    const t = this.now()
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.perSecond)
    this.last = t
    if (this.tokens < 1) return false
    this.tokens -= 1
    return true
  }
}
