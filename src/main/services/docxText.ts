/**
 * Plain-text extraction from Word `.docx` files without dependencies: a minimal ZIP reader
 * (stored + deflate entries, via Node's zlib) and a WordprocessingML paragraph walker that keeps
 * heading levels, line breaks and tabs. Tables become one paragraph per row ("cell | cell").
 */
import { readZipEntry as readZip } from './zip'
import type { DocBlock } from '../../shared/importBundle'

const MAX_ENTRY_BYTES = 200 * 1024 * 1024

/** Reads one file out of a .docx (a ZIP archive). Returns null when it isn't there. */
export function readZipEntry(zip: Buffer, name: string): Buffer | null {
  return readZip(zip, name, '.docx file', MAX_ENTRY_BYTES)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** styleId → heading level, from styles.xml ("heading 1", "Title", localized ids like "berschrift1"). */
function headingStyles(stylesXml: string | null): Map<string, number> {
  const map = new Map<string, number>([
    ['Title', 1],
    ['Subtitle', 2]
  ])
  for (let i = 1; i <= 6; i++) map.set(`Heading${i}`, i)
  if (!stylesXml) return map
  for (const m of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const id = m[1]!
    const body = m[2]!
    const name = /<w:name w:val="([^"]+)"/.exec(body)?.[1]?.toLowerCase() ?? ''
    const h = /^heading (\d)$/.exec(name)
    if (h) map.set(id, Number(h[1]))
    else if (name === 'title') map.set(id, 1)
    else {
      const outline = /<w:outlineLvl w:val="(\d)"/.exec(body)
      if (outline && Number(outline[1]) < 6) map.set(id, Number(outline[1]) + 1)
    }
  }
  return map
}

/** styleIds of list styles ("List Number", "List Bullet", any style with its own numbering). */
function listStyles(stylesXml: string | null): Set<string> {
  const set = new Set<string>()
  if (!stylesXml) return set
  for (const m of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const name = /<w:name w:val="([^"]+)"/.exec(m[2]!)?.[1] ?? ''
    if (/^list (bullet|number|paragraph|continue)/i.test(name) || /<w:numPr>/.test(m[2]!)) set.add(m[1]!)
  }
  return set
}

function paragraphText(xml: string): string {
  let out = ''
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)) {
    if (m[1] !== undefined) out += decodeXml(m[1])
    else out += m[2] === 'tab' ? '\t' : '\n'
  }
  return out
}

/** Extracts paragraphs (with heading levels) from a .docx file. */
export function extractDocx(file: Buffer): DocBlock[] {
  const docXml = readZipEntry(file, 'word/document.xml')
  if (!docXml) throw new Error('Not a Word document (word/document.xml is missing).')
  const stylesXml = readZipEntry(file, 'word/styles.xml')?.toString('utf8') ?? null
  const styles = headingStyles(stylesXml)
  const lists = listStyles(stylesXml)
  const xml = docXml.toString('utf8')
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml

  const blocks: DocBlock[] = []
  // Walk top-level paragraphs and tables in document order.
  for (const m of body.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    if (m[1] !== undefined) {
      for (const row of m[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
        const cells = [...row[1]!.matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map((c) =>
          [...c[1]!.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => paragraphText(p[1]!)).join(' ').trim()
        )
        const text = cells.filter(Boolean).join(' | ')
        if (text) blocks.push({ text, level: 0 })
      }
      continue
    }
    const inner = m[2]
    if (!inner) continue
    const text = paragraphText(inner).replace(/[  ]+/g, ' ').trim()
    if (!text) continue
    const style = /<w:pStyle w:val="([^"]+)"/.exec(inner)?.[1]
    let level = style ? (styles.get(style) ?? 0) : 0
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(inner)
    if (!level && outline && Number(outline[1]) < 6) level = Number(outline[1]) + 1
    // A short paragraph that is bold throughout often acts as a heading in hand-made documents.
    if (!level && text.length <= 80 && !/[.:;,]$/.test(text)) {
      const runs = [...inner.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)].filter((r) => /<w:t[\s>]/.test(r[1]!))
      if (runs.length && runs.every((r) => /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(r[1]!))) level = 4
    }
    // List paragraphs (direct numbering or a "List …" style) keep a bullet so quest steps and lists survive;
    // nested items (list level 1+) are indented two spaces per level, as in markdown.
    const isList = !level && (/<w:numPr>/.test(inner) || (style !== undefined && lists.has(style)))
    const indent = isList ? '  '.repeat(Math.min(5, Number(/<w:ilvl w:val="(\d)"/.exec(inner)?.[1] ?? 0))) : ''
    blocks.push({ text: isList && !/^\s*(?:[-•*]|\d{1,3}[.)])\s/.test(text) ? `${indent}- ${text}` : text, level })
  }
  return blocks
}
