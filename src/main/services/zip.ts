/**
 * Minimal ZIP support without dependencies (Node's zlib): a streaming writer for campaign
 * files and a reader for stored + deflate entries. No ZIP64, so archives stay under 4 GB.
 */
import fs from 'node:fs'
import zlib from 'node:zlib'

const MAX_ENTRY_BYTES = 1024 * 1024 * 1024
const MAX_ZIP_BYTES = 0xffffffff

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(buf: Buffer): number {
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

/** Writes a ZIP file entry by entry (only one entry's bytes are in memory at a time). */
export function writeZip(dest: string, entries: ZipInput[]): void {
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
      const crc = crc32(raw)
      const method = e.store ? 0 : 8
      const body = method === 8 ? zlib.deflateRawSync(raw) : raw
      const name = Buffer.from(e.name, 'utf8')
      if (offset + body.length + 30 + name.length > MAX_ZIP_BYTES) throw new Error('The campaign file would be larger than 4 GB.')
      const local = Buffer.alloc(30)
      local.writeUInt32LE(0x04034b50, 0)
      local.writeUInt16LE(20, 4)
      local.writeUInt16LE(0x0800, 6)
      local.writeUInt16LE(method, 8)
      local.writeUInt32LE(0, 10)
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(body.length, 18)
      local.writeUInt32LE(raw.length, 22)
      local.writeUInt16LE(name.length, 26)
      local.writeUInt16LE(0, 28)
      const at = offset
      write(local)
      write(name)
      write(body)
      const c = Buffer.alloc(46)
      c.writeUInt32LE(0x02014b50, 0)
      c.writeUInt16LE(20, 4)
      c.writeUInt16LE(20, 6)
      c.writeUInt16LE(0x0800, 8)
      c.writeUInt16LE(method, 10)
      c.writeUInt32LE(0, 12)
      c.writeUInt32LE(crc, 16)
      c.writeUInt32LE(body.length, 20)
      c.writeUInt32LE(raw.length, 24)
      c.writeUInt16LE(name.length, 28)
      c.writeUInt32LE(at, 42)
      central.push(c, name)
    }
    const cdStart = offset
    for (const b of central) write(b)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(offset - cdStart, 12)
    end.writeUInt32LE(cdStart, 16)
    write(end)
  } finally {
    fs.closeSync(fd)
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

function directory(zip: Buffer, what: string): DirEntry[] {
  let eocd = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error(`Not a valid ${what} (no ZIP directory found).`)
  const count = zip.readUInt16LE(eocd + 10)
  let p = zip.readUInt32LE(eocd + 16)
  const out: DirEntry[] = []
  for (let n = 0; n < count; n++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== 0x02014b50) throw new Error(`Corrupt ${what} (bad ZIP directory).`)
    const nameLen = zip.readUInt16LE(p + 28)
    out.push({
      method: zip.readUInt16LE(p + 10),
      crc: zip.readUInt32LE(p + 16),
      compSize: zip.readUInt32LE(p + 20),
      size: zip.readUInt32LE(p + 24),
      local: zip.readUInt32LE(p + 42),
      name: zip.toString('utf8', p + 46, p + 46 + nameLen)
    })
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32)
  }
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
  const data = zip.subarray(start, start + e.compSize)
  if (e.method === 0) return Buffer.from(data)
  if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: maxBytes })
  throw new Error(`Unsupported ZIP compression method ${e.method}.`)
}
