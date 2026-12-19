import { UserPlus, Users } from 'lucide-react'
import { useMemo } from 'react'
import type { WikiPageRecord } from '@shared/domain'
import { homebrewSpellRef, mentionsName } from '@shared/homebrew'
import { useParty } from '../../stores/codexStores'
import { addSpellToCharacter } from '../../stores/compendiumActions'
import { openEntity } from '../../stores/entityIndex'
import { characterSpellFromPage } from '../../stores/homebrewStore'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu'

/** "Add to a character" for a homebrew spell page. */
export function AddHomebrewSpell({ page }: { page: WikiPageRecord }) {
  const party = useParty((s) => s.items)
  const ref = homebrewSpellRef(page.id)
  const without = party.filter((pc) => !pc.spellcasting.spells.some((s) => s.ref === ref))
  const name = page.title.trim() || 'this spell'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={party.length === 0 || !page.title.trim()} title={party.length === 0 ? 'Add characters on the Party page first' : undefined}>
          <UserPlus /> Add to a character
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-44">
        <DropdownMenuLabel>Add {name} to…</DropdownMenuLabel>
        {without.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">Every character has it</div>}
        {without.map((pc) => (
          <DropdownMenuItem key={pc.id} onSelect={() => addSpellToCharacter(pc, characterSpellFromPage(page))}>
            {pc.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The campaign's characters that use a homebrew class, subclass, species, feat or spell page. */
export function HomebrewUsers({ page }: { page: WikiPageRecord }) {
  const party = useParty((s) => s.items)
  const users = useMemo(() => {
    const title = page.title.trim()
    if (page.type === 'spell') {
      const ref = homebrewSpellRef(page.id)
      return party.filter((pc) => pc.spellcasting.spells.some((s) => s.ref === ref))
    }
    if (!title) return []
    if (page.type === 'class' || page.type === 'subclass') return party.filter((pc) => mentionsName(title, pc.classes))
    if (page.type === 'species') return party.filter((pc) => mentionsName(title, pc.species))
    return []
  }, [party, page.id, page.type, page.title])
  if (!users.length) return null
  const what = page.type === 'spell' ? 'Known by' : page.type === 'species' ? 'Characters of this species' : 'Characters with this class'
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="homebrew-users">
      <Users className="size-3.5 text-muted-foreground" />
      <span className="text-muted-foreground">{what}:</span>
      {users.map((pc) => (
        <button key={pc.id} onClick={() => openEntity({ kind: 'character', id: pc.id })} className="cursor-pointer rounded-full bg-secondary px-2 py-0.5 hover:bg-accent">
          {pc.name}
        </button>
      ))}
    </div>
  )
}
