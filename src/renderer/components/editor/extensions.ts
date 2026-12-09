import { mergeAttributes, Node } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { ReactNodeViewRenderer } from '@tiptap/react'
import Suggestion from '@tiptap/suggestion'
import { isEntityKind } from '@shared/richtext'
import { listEntities, searchEntities } from '../../stores/entityIndex'
import { CalloutView, WikiLinkView } from './nodeViews'
import { useLinkSuggest, type LinkAttrs, type LinkItem } from './linkSuggest'
import { useCreatures, useWiki } from '../../stores/codexStores'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      /** Wraps the selection in a read-aloud box / DM secret, or unwraps it. */
      toggleCallout: (variant: CalloutVariant) => ReturnType
    }
  }
}

export type CalloutVariant = 'readAloud' | 'secret'

/** Inline `[[link]]` to a wiki page, NPC, quest, PC or map. Renders the target's live title. */
export const WikiLink = Node.create({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      kind: { default: 'wiki' },
      id: { default: '' },
      label: { default: '' }
    }
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-wiki-link]',
        getAttrs: (el) => {
          const kind = (el as HTMLElement).dataset.kind
          return isEntityKind(kind)
            ? { kind, id: (el as HTMLElement).dataset.id ?? '', label: (el as HTMLElement).textContent ?? '' }
            : false
        }
      }
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-wiki-link': '', 'data-kind': node.attrs.kind, 'data-id': node.attrs.id }),
      String(node.attrs.label)
    ]
  },

  renderText({ node }) {
    return String(node.attrs.label)
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkView, { as: 'span' })
  },

  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      Suggestion<LinkItem, LinkAttrs>({
        pluginKey: new PluginKey('wikiLinkSuggestion'),
        editor,
        char: '[[',
        allowSpaces: true,
        allowedPrefixes: null,
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: 'wikiLink', attrs: props },
              { type: 'text', text: ' ' }
            ])
            .run()
        },
        items: ({ query }) => {
          const q = query.replace(/\]+$/, '').trim()
          const items: LinkItem[] = searchEntities(listEntities(), q, 8).map((entry) => ({ type: 'entity', entry }))
          const exact = items.some((i) => i.type === 'entity' && i.entry.title.toLowerCase() === q.toLowerCase())
          if (q && !exact) {
            items.push(
              { type: 'create', target: 'wiki', wikiType: 'location', title: q, label: `New location “${q}”` },
              { type: 'create', target: 'npc', title: q, label: `New NPC “${q}”` },
              { type: 'create', target: 'wiki', wikiType: 'lore', title: q, label: `New lore page “${q}”` }
            )
          }
          return items
        },
        render: () => {
          const update = (props: { items: LinkItem[]; clientRect?: (() => DOMRect | null) | null; command: (a: LinkAttrs) => void }) => {
            useLinkSuggest.setState({
              open: true,
              items: props.items,
              index: 0,
              rect: props.clientRect?.() ?? null,
              choose: (item) => void chooseItem(item, props.command)
            })
          }
          return {
            onStart: update,
            onUpdate: update,
            onExit: () => useLinkSuggest.setState({ open: false, items: [], choose: null }),
            onKeyDown: ({ event }) => {
              const s = useLinkSuggest.getState()
              if (!s.open) return false
              if (event.key === 'ArrowDown') {
                s.move(1)
                return true
              }
              if (event.key === 'ArrowUp') {
                s.move(-1)
                return true
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                const item = s.items[s.index]
                if (item && s.choose) {
                  s.choose(item)
                  return true
                }
                return false
              }
              if (event.key === 'Escape') {
                useLinkSuggest.setState({ open: false })
                return true
              }
              return false
            }
          }
        }
      })
    ]
  }
})

async function chooseItem(item: LinkItem, command: (a: LinkAttrs) => void): Promise<void> {
  useLinkSuggest.setState({ open: false })
  if (item.type === 'entity') {
    command({ kind: item.entry.kind, id: item.entry.id, label: item.entry.title })
    return
  }
  if (item.target === 'wiki') {
    const page = await useWiki.getState().create({ type: item.wikiType, title: item.title })
    if (page) command({ kind: 'wiki', id: page.id, label: page.title })
  } else {
    const npc = await useCreatures.getState().create({ kind: 'npc', name: item.title })
    if (npc) command({ kind: 'creature', id: npc.id, label: npc.name })
  }
}

/** Boxed read-aloud text or a DM-only secret. */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      variant: {
        default: 'readAloud',
        parseHTML: (el) => (el as HTMLElement).dataset.callout ?? 'readAloud',
        renderHTML: (attrs) => ({ 'data-callout': attrs.variant })
      }
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-callout]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes), 0]
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutView)
  },

  addCommands() {
    return {
      toggleCallout:
        (variant) =>
        ({ editor, commands }) => {
          if (editor.isActive('callout', { variant })) return commands.lift('callout')
          if (editor.isActive('callout')) return commands.updateAttributes('callout', { variant })
          return commands.wrapIn('callout', { variant })
        }
    }
  }
})
