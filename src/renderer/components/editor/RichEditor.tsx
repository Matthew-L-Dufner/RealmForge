import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import {
  Bold,
  Brackets,
  EyeOff,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  MessageSquareQuote,
  Strikethrough,
  type LucideIcon
} from 'lucide-react'
import { useRef } from 'react'
import type { RichDoc } from '@shared/richtext'
import { cn } from '../../lib/utils'
import { Tooltip } from '../ui/tooltip'
import { Callout, WikiLink } from './extensions'

/**
 * TipTap editor used by every entity (wiki pages, NPC notes, quests, PCs).
 * Supports `[[` links with autocomplete, read-aloud boxes and DM-secret callouts.
 * Mount with `key={entityId}` — the initial `value` is only read on mount.
 */
export function RichEditor({
  value,
  onChange,
  placeholder = 'Write here… type [[ to link a page, NPC or quest',
  className,
  minHeight = 160,
  autoFocus = false
}: {
  value: RichDoc
  onChange(doc: RichDoc): void
  placeholder?: string
  className?: string
  minHeight?: number
  autoFocus?: boolean
}) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: false }),
      Placeholder.configure({ placeholder }),
      WikiLink,
      Callout
    ],
    content: value ?? '',
    autofocus: autoFocus ? 'end' : false,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { class: 'rf-prose focus:outline-none', spellcheck: 'true' } },
    onUpdate: ({ editor }) => onChangeRef.current(editor.isEmpty ? null : (editor.getJSON() as RichDoc))
  })

  return (
    <div className={cn('rounded-lg border border-input bg-background/40 focus-within:border-ring', className)}>
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} className="cursor-text px-4 py-3" style={{ minHeight }} onClick={() => editor?.commands.focus()} />
    </div>
  )
}

function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      read: e.isActive('callout', { variant: 'readAloud' }),
      secret: e.isActive('callout', { variant: 'secret' })
    })
  })

  const btn = (label: string, Icon: LucideIcon, active: boolean, run: () => void) => (
    <Tooltip content={label} key={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onMouseDown={(e) => e.preventDefault()}
        onClick={run}
        className={cn(
          'grid size-7 cursor-pointer place-items-center rounded-md [&_svg]:size-4',
          active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
        )}
      >
        <Icon />
      </button>
    </Tooltip>
  )
  const chain = () => editor.chain().focus()

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-border px-2 py-1">
      {btn('Bold (Ctrl+B)', Bold, state.bold, () => chain().toggleBold().run())}
      {btn('Italic (Ctrl+I)', Italic, state.italic, () => chain().toggleItalic().run())}
      {btn('Strikethrough', Strikethrough, state.strike, () => chain().toggleStrike().run())}
      <span className="mx-1 h-4 w-px bg-border" />
      {btn('Heading', Heading2, state.h2, () => chain().toggleHeading({ level: 2 }).run())}
      {btn('Subheading', Heading3, state.h3, () => chain().toggleHeading({ level: 3 }).run())}
      {btn('Bulleted list', List, state.bullet, () => chain().toggleBulletList().run())}
      {btn('Numbered list', ListOrdered, state.ordered, () => chain().toggleOrderedList().run())}
      <span className="mx-1 h-4 w-px bg-border" />
      {btn('Read-aloud box', MessageSquareQuote, state.read, () => chain().toggleCallout('readAloud').run())}
      {btn('DM secret', EyeOff, state.secret, () => chain().toggleCallout('secret').run())}
      {btn('Insert link ([[)', Brackets, false, () => chain().insertContent('[[').run())}
    </div>
  )
}
