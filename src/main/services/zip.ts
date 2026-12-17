/**
 * Minimal ZIP support without dependencies (Node's zlib): writers for campaign and world files
 * (sync, and async so a world backup doesn't block the main process) and readers for stored +
 * deflate entries, from a Buffer or straight from a file. No ZIP64, so archives stay under 4 GB
 * and 65 535 entries. Entries are checked against their CRC-32 when read.
 */
import fs from 'node:fs'
import { promisify } from 'node:util'
import zlib from 'node:zlib'

const MAX_ENTRY_BYTES = 1024 * 1024 * 1024
const MAX_ZIP_BYTES = 0xffffffff
const MAX_ENTRIES = 0xffff
const deflateRaw = promisify(zlib.deflateRaw)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

/** Node 22.2+ has a native CRC-32 (much faster on large images); the table is the fallback. */
const nativeCrc = (zlib as unknown as { crc32?: (data: Buffer) => number }).crc32

export function crc32(buf: Buffer): number {
  if (nativeCrc) return nativeCrc(buf) >>> 0
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipInput {
  /** Path inside the archive, with `/` separators. */
  name: string
  /** The bytes, or a file on disk read when the entry is written. */
  data?: Buffer
  file?: string
  /** Deflate (default) or store as-is (images are already compressed). */
  store?: boolean
}

interface EntryHeader {
  name: Buffer
  method: number
  crc: number
  compSize: number
  size: number
}

function localHeader(h: EntryHeader): Buffer {
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0x0800, 6)
  local.writeUInt16LE(h.method, 8)
  local.writeUInt32LE(0, 10)
  local.writeUInt32LE(h.crc, 14)
  local.writeUInt32LE(h.compSize, 18)
  local.writeUInt32LE(h.size, 22)
  local.writeUInt16LE(h.name.length, 26)
  local.writeUInt16LE(0, 28)
  return local
}

function centralHeader(h: EntryHeader, at: number): Buffer {
  const c = Buffer.alloc(46)
  c.writeUInt32LE(0x02014b50, 0)
  c.writeUInt16LE(20, 4)
  c.writeUInt16LE(20, 6)
  c.writeUInt16LE(0x0800, 8)
  c.writeUInt16LE(h.method, 10)
  c.writeUInt32LE(0, 12)
  c.writeUInt32LE(h.crc, 16)
  c.writeUInt32LE(h.compSize, 20)
  c.writeUInt32LE(h.size, 24)
  c.writeUInt16LE(h.name.length, 28)
  c.writeUInt32LE(at, 42)
  return c
}

function endRecord(count: number, cdSize: number, cdStart: number): Buffer {
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(count, 8)
  end.writeUInt16LE(count, 10)
  end.writeUInt32LE(cdSize, 12)
  end.writeUInt32LE(cdStart, 16)
  return end
}

function checkSize(offset: number, body: number, name: Buffer, what: string): void {
  if (offset + body + 30 + name.length > MAX_ZIP_BYTES) throw new Error(`The ${what} would be larger than 4 GB.`)
}

/** Writes a ZIP file entry by entry (only one entry's bytes are in memory at a time). */
export function writeZip(dest: string, entries: ZipInput[], what = 'campaign file'): void {
  if (entries.length > MAX_ENTRIES) throw new Error(`The ${what} would have too many files.`)
  const fd = fs.openSync(dest, 'w')
  const central: Buffer[] = []
  let offset = 0
  const write = (b: Buffer) => {
    fs.writeSync(fd, b)
    offset += b.length
  }
  try {
    for (const e of entries) {
      const raw = e.data ?? fs.readFileSync(e.file!)
      const method = e.store ? 0 : 8
      const body = method === 8 ? zlib.deflateRawSync(raw) : raw
      const h: EntryHeader = { name: Buffer.from(e.name, 'utf8'), method, crc: crc32(raw), compSize: body.length, size: raw.length }
      checkSize(offset, body.length, h.name, what)
      const at = offset
      write(localHeader(h))
      write(h.name)
      write(body)
      central.push(centralHeader(h, at), h.name)
    }
    const cdStart = offset
    for (const b of central) write(b)
    write(endRecord(entries.length, offset - cdStart, cdStart))
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * Same as writeZip, but reads, compresses and writes off the main thread's critical path
 * (async file I/O and zlib's thread pool), so the app stays responsive during a world backup.
 */
export async function writeZipAsync(dest: string, entries: ZipInput[], what = 'world file'): Promise<number> {
  if (entries.length > MAX_ENTRIES) throw new Error(`The ${what} would have too many files.`)
  const fh = await fs.promises.open(dest, 'w')
  const central: Buffer[] = []
  let offset = 0
  const write = async (b: Buffer) => {
    let done = 0
    while (done < b.length) done += (await fh.write(b, done, b.length - done)).bytesWritten
    offset += b.length
  }
  try {
    for (const e of entries) {
      const raw = e.data ?? (await fs.promises.readFile(e.file!))
      const method = e.store ? 0 : 8
      const body = method === 8 ? await deflateRaw(raw) : raw
      const h: EntryHeader = { name: Buffer.from(e.name, 'utf8'), method, crc: crc32(raw), compSize: body.length, size: raw.length }
      checkSize(offset, body.length, h.name, what)
      const at = offset
      await write(localHeader(h))
      await write(h.name)
      await write(body)
      central.push(centralHeader(h, at), h.name)
    }
    const cdStart = offset
    await write(Buffer.concat(central))
    await write(endRecord(entries.length, offset - cdStart, cdStart))
    return offset
  } finally {
    await fh.close()
  }
}

interface DirEntry {
  name: string
  method: number
  compSize: number
  size: number
  crc: number
  local: number
}

/** Finds the end-of-central-directory record in the last bytes of an archive. */
function findEnd(tail: Buffer, what: string): { count: number; cdSize: number; cdStart: number } {
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      return { count: tail.readUInt16LE(i + 10), cdSize: tail.readUInt32LE(i + 12), cdStart: tail.readUInt32LE(i + 16) }
    }
  }
  throw new Error(`Not a valid ${what} (no ZIP directory found).`)
}

/** Parses `count` central directory records starting at `p` in `buf`. */
function parseDirectory(buf: Buffer, p: number, count: number, what: string): DirEntry[] {
  const out: DirEntry[] = []
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error(`Corrupt ${what} (bad ZIP directory).`)
    const nameLen = buf.readUInt16LE(p + 28)
    out.push({
      method: buf.readUInt16LE(p + 10),
      crc: buf.readUInt32LE(p + 16),
      compSize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      local: buf.readUInt32LE(p + 42),
      name: buf.toString('utf8', p + 46, p + 46 + nameLen)
    })
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return out
}

function directory(zip: Buffer, what: string): DirEntry[] {
  const from = Math.max(0, zip.length - 65557)
  const end = findEnd(zip.subarray(from), what)
  return parseDirectory(zip, end.cdStart, end.count, what)
}

/** Decompresses an entry's bytes and checks them against its size and CRC-32. */
function decode(e: DirEntry, data: Buffer, what: string, maxBytes: number): Buffer {
  let out: Buffer
  if (e.method === 0) out = Buffer.from(data)
  else if (e.method === 8) out = zlib.inflateRawSync(data, { maxOutputLength: maxBytes })
  else throw new Error(`Unsupported ZIP compression method ${e.method}.`)
  if (out.length !== e.size || crc32(out) !== e.crc) throw new Error(`The ${what} is damaged (${e.name} failed its checksum).`)
  return out
}

/** Names of the files in a ZIP archive. */
export function listZipEntries(zip: Buffer, what = 'ZIP file'): string[] {
  return directory(zip, what).map((e) => e.name)
}

/** Reads one file out of a ZIP archive. Returns null when it isn't there. */
export function readZipEntry(zip: Buffer, name: string, what = 'ZIP file', maxBytes = MAX_ENTRY_BYTES): Buffer | null {
  const e = directory(zip, what).find((x) => x.name === name)
  if (!e) return null
  if (e.size > maxBytes) throw new Error(`${name} is too large.`)
  if (e.local + 30 > zip.length || zip.readUInt32LE(e.local) !== 0x04034b50) throw new Error(`Corrupt ${what} (bad ZIP entry).`)
  const start = e.local + 30 + zip.readUInt16LE(e.local + 26) + zip.readUInt16LE(e.local + 28)
  if (start + e.compSize > zip.length) throw new Error(`Corrupt ${what} (truncated ZIP entry).`)
  return decode(e, zip.subarray(start, start + e.compSize), what, maxBytes)
}

/**
 * A ZIP archive read straight from disk: only the directory is loaded up front and each entry
 * is read when asked for, so large world files never sit in memory whole. Close it when done.
 */
export class ZipFile {
  private constructor(
    private fd: number | null,
    private readonly size: number,
    private readonly entries: DirEntry[],
    private readonly what: string
  ) {}

  static open(file: string, what = 'ZIP file'): ZipFile {
    const fd = fs.openSync(file, 'r')
    try {
      const size = fs.fstatSync(fd).size
      if (size < 22) throw new Error(`Not a valid ${what} (no ZIP directory found).`)
      const tailLen = Math.min(size, 65557)
      const tail = Buffer.alloc(tailLen)
      fs.readSync(fd, tail, 0, tailLen, size - tailLen)
      const end = findEnd(tail, what)
      if (end.cdStart + end.cdSize > size) throw new Error(`Corrupt ${what} (bad ZIP directory).`)
      const cd = Buffer.alloc(end.cdSize)
      fs.readSync(fd, cd, 0, end.cdSize, end.cdStart)
      return new ZipFile(fd, size, parseDirectory(cd, 0, end.count, what), what)
    } catch (err) {
      fs.closeSync(fd)
      throw err
    }
  }

  names(): string[] {
    return this.entries.map((e) => e.name)
  }

  has(name: string): boolean {
    return this.entries.some((e) => e.name === name)
  }

  /** Uncompressed size of an entry (null when it isn't there). */
  sizeOf(name: string): number | null {
    return this.entries.find((e) => e.name === name)?.size ?? null
  }

  /** Reads one entry, checked against its CRC-32. Returns null when it isn't there. */
  read(name: string, maxBytes = MAX_ENTRY_BYTES): Buffer | null {
    if (this.fd === null) throw new Error('The ZIP file is closed.')
    const e = this.entries.find((x) => x.name === name)
    if (!e) return null
    if (e.size > maxBytes) throw new Error(`${name} is too large.`)
    const header = Buffer.alloc(30)
    if (e.local + 30 > this.size || fs.readSync(this.fd, header, 0, 30, e.local) !== 30 || header.readUInt32LE(0) !== 0x04034b50) {
      throw new Error(`Corrupt ${this.what} (bad ZIP entry).`)
    }
    const start = e.local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
    if (start + e.compSize > this.size) throw new Error(`Corrupt ${this.what} (truncated ZIP entry).`)
    const data = Buffer.alloc(e.compSize)
    let got = 0
    while (got < e.compSize) {
      const n = fs.readSync(this.fd, data, got, e.compSize - got, start + got)
      if (n <= 0) throw new Error(`Corrupt ${this.what} (truncated ZIP entry).`)
      got += n
    }
    return decode(e, data, this.what, maxBytes)
  }

  close(): void {
    if (this.fd === null) return
    fs.closeSync(this.fd)
    this.fd = null
  }
}
