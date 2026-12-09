import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { EyeOff, MessageSquareQuote } from 'lucide-react'
import { isEntityKind } from '@shared/richtext'
import { cn } from '../../lib/utils'
import { openEntity, useEntityTitle } from '../../stores/entityIndex'
import { ENTITY_META } from '../../lib/entities'

export function WikiLinkView({ node, selected }: ReactNodeViewProps) {
  const kind = isEntityKind(node.attrs.kind) ? node.attrs.kind : 'wiki'
  const id = String(node.attrs.id ?? '')
  const live = useEntityTitle({ kind, id })
  const Icon = ENTITY_META[kind].icon
  const missing = live === null
  return (
    <NodeViewWrapper
      as="span"
      className={cn('rf-wikilink', missing && 'rf-wikilink-missing', selected && 'rf-wikilink-selected')}
      data-wiki-link=""
      title={missing ? 'This entry was deleted or belongs to another campaign' : `Open ${live}`}
      onClick={(e: React.MouseEvent) => {
        e.preventDefault()
        if (!missing) openEntity({ kind, id })
      }}
    >
      <Icon className="rf-wikilink-icon" />
      {live ?? String(node.attrs.label || 'missing link')}
    </NodeViewWrapper>
  )
}

export function CalloutView({ node }: ReactNodeViewProps) {
  const secret = node.attrs.variant === 'secret'
  return (
    <NodeViewWrapper className={cn('rf-callout', secret ? 'rf-callout-secret' : 'rf-callout-read')} data-callout={node.attrs.variant}>
      <div className="rf-callout-label" contentEditable={false}>
        {secret ? <EyeOff className="size-3.5" /> : <MessageSquareQuote className="size-3.5" />}
        {secret ? 'DM secret' : 'Read aloud'}
      </div>
      <NodeViewContent className="rf-callout-body" />
    </NodeViewWrapper>
  )
}
