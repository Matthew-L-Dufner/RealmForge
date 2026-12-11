/**
 * Converts the light markdown used in import bundles into a TipTap document:
 *
 *   # / ## / ###   headings (H1 becomes H2: the page title is the H1)
 *   - item, * item bullet list      1. item  numbered list
 *   > text         read-aloud box   >! text  DM-secret box
 *   **bold**  *italic*  ~~strike~~  [[Name]] / [[Name|label]] links
 *
 * Paragraphs are separated by blank lines; single newlines inside a paragraph become spaces.
 * Links resolve through `resolve(name)`; unresolved links stay as plain text.
 */
import type { EntityRef, RichDoc, RichNode } from './richtext'

export type LinkResolver = (name: string) => (EntityRef & { label: string }) | null

type Mark = { type: string }

function inline(text: string, resolve: LinkResolver): RichNode[] {
  const out: RichNode[] = []
  const push = (t: string, marks: Mark[]) => {
    if (!t) return
    const last = out[out.length - 1]
    const same = (a?: Mark[], b?: Mark[]) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
    if (last?.type === 'text' && same(last.marks, marks)) last.text += t
    else out.push(marks.length ? { type: 'text', text: t, marks } : { type: 'text', text: t })
  }
  const re = /\[\[([^\]|]{1,200})(?:\|([^\]]{1,200}))?\]\]|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_/g
  const walk = (s: string, marks: Mark[]) => {
    let last = 0
    for (const m of s.matchAll(re)) {
      push(s.slice(last, m.index), marks)
      last = m.index! + m[0].length
      if (m[1] !== undefined) {
        const name = m[1].trim()
        const label = (m[2] ?? name).trim()
        const ref = resolve(name)
        if (ref) out.push({ type: 'wikiLink', attrs: { kind: ref.kind, id: ref.id, label: ref.label || label } })
        else push(label, marks)
      } else if (m[3] !== undefined || m[4] !== undefined) walk(m[3] ?? m[4]!, [...marks, { type: 'bold' }])
      else if (m[5] !== undefined) walk(m[5], [...marks, { type: 'strike' }])
      else walk(m[6] ?? m[7]!, [...marks, { type: 'italic' }])
    }
    push(s.slice(last), marks)
  }
  walk(text, [])
  return out
}

const para = (text: string, resolve: LinkResolver): RichNode => {
  const content = inline(text, resolve)
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
}

export function markdownToDoc(md: string, resolve: LinkResolver = () => null): RichDoc {
  const text = md.replace(/\r\n?/g, '\n').trim()
  if (!text) return null
  const lines = text.split('\n')
  const blocks: RichNode[] = []
  let i = 0
  const BULLET = /^\s*[-*•]\s+(.*)$/
  const NUMBERED = /^\s*\d{1,3}[.)]\s+(.*)$/
  const QUOTE = /^\s*>(!?)\s?(.*)$/
  const HEADING = /^(#{1,6})\s+(.*)$/

  while (i < lines.length) {
    const line = lines[i]!
    if (!line.trim()) {
      i++
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      const level = Math.min(3, Math.max(2, h[1]!.length))
      blocks.push({ type: 'heading', attrs: { level }, content: inline(h[2]!.trim(), resolve) })
      i++
      continue
    }
    const listRe = BULLET.test(line) ? BULLET : NUMBERED.test(line) ? NUMBERED : null
    if (listRe) {
      const items: RichNode[] = []
      while (i < lines.length && listRe.test(lines[i]!)) {
        let itemText = listRe.exec(lines[i]!)![1]!
        i++
        // Indented continuation lines belong to the item.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]!) && !BULLET.test(lines[i]!) && !NUMBERED.test(lines[i]!)) {
          itemText += ' ' + lines[i]!.trim()
          i++
        }
        items.push({ type: 'listItem', content: [para(itemText.trim(), resolve)] })
      }
      blocks.push({ type: listRe === BULLET ? 'bulletList' : 'orderedList', content: items })
      continue
    }
    const q = QUOTE.exec(line)
    if (q) {
      const secret = q[1] === '!'
      const paras: string[] = []
      let cur: string[] = []
      while (i < lines.length) {
        const m = QUOTE.exec(lines[i]!)
        if (!m || (m[1] === '!') !== secret) break
        if (m[2]!.trim()) cur.push(m[2]!.trim())
        else if (cur.length) {
          paras.push(cur.join(' '))
          cur = []
        }
        i++
      }
      if (cur.length) paras.push(cur.join(' '))
      blocks.push({
        type: 'callout',
        attrs: { variant: secret ? 'secret' : 'readAloud' },
        content: (paras.length ? paras : ['']).map((p) => para(p, resolve))
      })
      continue
    }
    const buf: string[] = []
    while (i < lines.length && lines[i]!.trim() && !HEADING.test(lines[i]!) && !BULLET.test(lines[i]!) && !NUMBERED.test(lines[i]!) && !QUOTE.test(lines[i]!)) {
      buf.push(lines[i]!.trim())
      i++
    }
    blocks.push(para(buf.join(' '), resolve))
  }
  return { type: 'doc', content: blocks }
}

/** Every `[[Name]]` target in a markdown text. */
export function markdownLinkNames(md: string): string[] {
  return [...md.matchAll(/\[\[([^\]|]{1,200})(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]!.trim())
}
