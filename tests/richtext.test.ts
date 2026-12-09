import { describe, expect, it } from 'vitest'
import { docFromText, docToPlainText, extractLinks, type RichDoc } from '../src/shared/richtext'

const doc: RichDoc = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Phandalin' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Run by ' },
        { type: 'wikiLink', attrs: { kind: 'creature', id: 'n1', label: 'Harbin' } },
        { type: 'text', text: ' near ' },
        { type: 'wikiLink', attrs: { kind: 'wiki', id: 'w1', label: 'Tresendar Manor' } }
      ]
    },
    {
      type: 'callout',
      attrs: { variant: 'secret' },
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'wikiLink', attrs: { kind: 'creature', id: 'n1', label: 'Harbin' } },
            { type: 'wikiLink', attrs: { kind: 'bogus', id: 'z', label: 'Bad' } },
            { type: 'wikiLink', attrs: { kind: 'quest', id: '', label: 'Empty' } }
          ]
        }
      ]
    }
  ]
}

describe('richtext', () => {
  it('extracts unique, valid links in order', () => {
    expect(extractLinks(doc)).toEqual([
      { kind: 'creature', id: 'n1' },
      { kind: 'wiki', id: 'w1' }
    ])
    expect(extractLinks(null)).toEqual([])
  })

  it('renders plain text with link labels', () => {
    expect(docToPlainText(doc)).toBe('Phandalin\nRun by Harbin near Tresendar Manor\nHarbinBadEmpty')
    expect(docToPlainText(null)).toBe('')
  })

  it('builds documents from text', () => {
    expect(docFromText('')).toBeNull()
    expect(docToPlainText(docFromText('a\n\nb'))).toBe('a\nb')
  })
})
