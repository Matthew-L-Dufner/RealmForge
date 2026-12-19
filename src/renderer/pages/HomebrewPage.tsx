import { FlaskConical } from 'lucide-react'
import { HOMEBREW_WIKI_TYPES } from '../lib/wiki'
import { WikiBrowser } from './WikiPage'

/** The world's homebrew library: spells, classes, subclasses, species, feats and magic items. */
export function HomebrewPage() {
  return (
    <WikiBrowser
      title="Homebrew"
      icon={<FlaskConical className="size-4 text-primary" />}
      types={HOMEBREW_WIKI_TYPES}
      newLabel="New homebrew entry"
      emptyIcon={<FlaskConical />}
      emptyTitle="Your own spells, classes and species"
      emptyBody={
        <>
          Homebrew spells, classes, subclasses, species, feats and magic items are shared by every campaign in this world. Spells appear in the compendium and
          the character editor&apos;s spell list; a class&apos;s spell slots and hit die apply to characters who take it. Import them from a document or a bundle, or
          link them anywhere with <span className="font-mono text-foreground">[[</span>.
        </>
      }
    />
  )
}
