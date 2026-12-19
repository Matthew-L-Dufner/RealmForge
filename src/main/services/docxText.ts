/**
 * Plain-text extraction from Word `.docx` files without dependencies: a minimal ZIP reader
 * (stored + deflate entries, via Node's zlib) and a WordprocessingML paragraph walker that keeps
 * heading levels, line breaks and tabs. Tables become one paragraph per row ("cell | cell").
 */
import { readZipEntry as readZip } from './zip'
import type { DocBlock } from '../../shared/importBundle'
import { cleanInlineMarkdown, isMarkdownRule, markdownHeading, tableRow } from '../../shared/docText'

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

const BOLD = /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/

/** True when every run with text in this XML is bold. */
function allBold(xml: string): boolean {
  const runs = xml.split(/<w:r\b(?=[\s>])/).slice(1).filter((r) => /<w:t[\s>]/.test(r))
  return runs.length > 0 && runs.every((r) => BOLD.test(r.slice(0, r.search(/<w:t[\s>]/))))
}

/** The largest explicit font size of a paragraph's runs, in half-points (`<w:sz w:val="48"/>` = 24 pt). */
function runSize(xml: string): number | null {
  let max: number | null = null
  for (const m of xml.matchAll(/<w:sz w:val="(\d{1,3})"/g)) max = Math.max(max ?? 0, Number(m[1]))
  return max
}

/** The document's default text size in half-points: docDefaults or the Normal style, else 11 pt. */
function defaultSize(stylesXml: string | null): number {
  if (!stylesXml) return 22
  const normal = /<w:style\b[^>]*w:styleId="Normal"[^>]*>([\s\S]*?)<\/w:style>/.exec(stylesXml)?.[1]
  const fromNormal = normal ? /<w:sz w:val="(\d{1,3})"/.exec(normal)?.[1] : undefined
  const defaults = /<w:rPrDefault>([\s\S]*?)<\/w:rPrDefault>/.exec(stylesXml)?.[1]
  const fromDefaults = defaults ? /<w:sz w:val="(\d{1,3})"/.exec(defaults)?.[1] : undefined
  return Number(fromNormal ?? fromDefaults ?? 22)
}

interface RawPara {
  text: string
  level: number
  /** Font size in half-points (explicit run size, or the default). */
  size: number
  /** Short, no heading style, no list: may be a heading by its size. */
  candidate: boolean
  list: boolean
}

/**
 * Extracts paragraphs (with heading levels) from a .docx file. Headings come from heading styles and
 * outline levels, then from hand-made formatting: markdown `#` lines typed into Word, short
 * paragraphs in a larger font than the body (levels by size, as in PDFs), and short paragraphs that
 * are bold throughout (level 4). A bold title ended by a line break ("Name⏎Wondrous item, rare") is
 * split into a heading and its text. Markdown emphasis typed into Word is stripped.
 */
export function extractDocx(file: Buffer): DocBlock[] {
  const docXml = readZipEntry(file, 'word/document.xml')
  if (!docXml) throw new Error('Not a Word document (word/document.xml is missing).')
  const stylesXml = readZipEntry(file, 'word/styles.xml')?.toString('utf8') ?? null
  const styles = headingStyles(stylesXml)
  const lists = listStyles(stylesXml)
  const baseSize = defaultSize(stylesXml)
  const xml = docXml.toString('utf8')
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml

  const paras: RawPara[] = []
  const push = (text: string, level: number, size = baseSize, candidate = false, list = false) => paras.push({ text, level, size, candidate, list })
  // Walk top-level paragraphs and tables in document order.
  for (const m of body.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    if (m[1] !== undefined) {
      for (const row of m[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
        const cells = [...row[1]!.matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map((c) =>
          cleanInlineMarkdown([...c[1]!.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => paragraphText(p[1]!)).join(' ').trim())
        )
        const text = cells.filter(Boolean).join(' | ')
        if (text) push(text, 0)
      }
      continue
    }
    const inner = m[2]
    if (!inner) continue
    const raw = paragraphText(inner).replace(/[ \u00a0]+/g, ' ').trim()
    if (!raw) continue
    const style = /<w:pStyle w:val="([^"]+)"/.exec(inner)?.[1]
    let level = style ? (styles.get(style) ?? 0) : 0
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(inner)
    if (!level && outline && Number(outline[1]) < 6) level = Number(outline[1]) + 1
    const isList = !level && (/<w:numPr>/.test(inner) || (style !== undefined && lists.has(style)))
    // Markdown typed into Word: "## Title" is a heading, "**bold**" loses its marks.
    const md = !level && !isList ? markdownHeading(raw.split('\n')[0]!) : null
    if (md && !raw.includes('\n')) {
      push(md.text, md.level)
      continue
    }
    // "Name⏎Wondrous item, rare": a bold first line ended by a break is the entry's title.
    if (!level && !isList && raw.includes('\n')) {
      const cut = inner.search(/<w:(?:br|cr)\b[^>]*\/>/)
      const head = cut > 0 ? inner.slice(0, cut) : ''
      const title = cleanInlineMarkdown(paragraphText(head).replace(/[ \u00a0]+/g, ' ').trim())
      if (title && title.length <= 80 && !/[.:;,]$/.test(title) && allBold(head)) {
        push(title, 4)
        const rest = raw.slice(raw.indexOf('\n') + 1).split('\n').map((l) => cleanInlineMarkdown(l.trim())).filter(Boolean).join('\n')
        if (rest) push(rest, 0)
        continue
      }
    }
    // Markdown typed into Word: rules and table alignment rows go, "| STR | DEX |" rows become cells.
    const text = raw
      .split('\n')
      .filter((l) => !isMarkdownRule(l))
      .map((l) => tableRow(l) ?? cleanInlineMarkdown(l))
      .join('\n')
      .trim()
    if (!text) continue
    // A short paragraph that is bold throughout often acts as a heading in hand-made documents.
    if (!level && !isList && text.length <= 80 && !/[.:;,]$/.test(text) && allBold(inner)) level = 4
    // List paragraphs (direct numbering or a "List …" style) keep a bullet so quest steps and lists survive;
    // nested items (list level 1+) are indented two spaces per level, as in markdown.
    const indent = isList ? '  '.repeat(Math.min(5, Number(/<w:ilvl w:val="(\d)"/.exec(inner)?.[1] ?? 0))) : ''
    push(
      isList && !/^\s*(?:[-•*]|\d{1,3}[.)])\s/.test(text) ? `${indent}- ${text}` : text,
      level,
      runSize(inner) ?? baseSize,
      !level && !isList && text.length <= 100 && !text.includes('\n') && !/[.,;:]$/.test(text),
      isList
    )
  }
  return sizeHeadings(paras)
}

/**
 * Hand-made headings by font size: the body size is the size most of the text is set in; short
 * paragraphs at least 1.2× bigger become headings, the biggest size level 1, then 2 and 3. A bold
 * paragraph (level 4) in a bigger size takes that size's level.
 */
function sizeHeadings(paras: RawPara[]): DocBlock[] {
  const weight = new Map<number, number>()
  for (const p of paras) if (!p.level || p.level === 4) weight.set(p.size, (weight.get(p.size) ?? 0) + p.text.length)
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 22
  const big = (p: RawPara) => (p.candidate || p.level === 4) && p.size >= body * 1.2
  const sizes = [...new Set(paras.filter(big).map((p) => p.size))].sort((a, b) => b - a).slice(0, 3)
  return paras.map((p) => {
    if (big(p) && sizes.includes(p.size)) return { text: p.text, level: sizes.indexOf(p.size) + 1 }
    return { text: p.text, level: p.level }
  })
}
