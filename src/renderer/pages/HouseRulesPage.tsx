import { BookOpenText, Cog, FileUp, Gavel, ListPlus, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { HOUSE_RULE_AREAS, HOUSE_RULE_KINDS, HOUSE_RULE_META, isAutomated, ruleApplies, type HouseRuleKind } from '@shared/houseRules'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { HouseRuleEditor } from '../components/rules/HouseRuleEditor'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { matchesQuery } from '../lib/entities'
import { useHouseRules } from '../stores/codexStores'
import { useImport } from '../stores/importStore'
import { useUi } from '../stores/uiStore'
import { useActiveCampaign, useGameRules } from '../stores/worldStore'

/** House rules of the world: each one is either run by the app (with settings) or kept for reference. */
export function HouseRulesPage() {
  const { items, selectedId, select, create } = useHouseRules()
  const campaign = useActiveCampaign()
  // With no campaign open, a rule applies when it is on for the world's default game rules.
  const rules = useGameRules()
  const [query, setQuery] = useState('')
  const selected = items.find((r) => r.id === selectedId)

  const groups = useMemo(() => {
    const q = query.trim()
    const hits = items.filter((r) => !q || matchesQuery(`${r.title} ${r.text} ${HOUSE_RULE_META[r.kind].label}`, q))
    return HOUSE_RULE_AREAS.map((area) => [area, hits.filter((r) => HOUSE_RULE_META[r.kind].area === area).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)] as const).filter(([, rows]) => rows.length > 0)
  }, [items, query])

  const add = async (kind: HouseRuleKind) => {
    const r = await create({ kind })
    if (r) select(r.id)
  }
  const missing = HOUSE_RULE_KINDS.filter((k) => k !== 'reference' && !items.some((r) => r.kind === k))
  const addAll = async () => {
    let first: string | null = null
    for (const kind of missing) {
      const r = await create({ kind })
      first ??= r?.id ?? null
    }
    if (first) select(first)
    useUi.getState().toast(`Added ${missing.length} house rule${missing.length === 1 ? '' : 's'}.`, 'success')
  }

  const addMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="Add house rule" title="Add house rule">
          <Plus />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] w-64 overflow-y-auto">
        {missing.length > 0 && (
          <>
            <DropdownMenuItem onSelect={() => void addAll()}>
              <ListPlus /> Add every rule type ({missing.length})
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {HOUSE_RULE_AREAS.map((area) => (
          <div key={area}>
            <DropdownMenuLabel>{area}</DropdownMenuLabel>
            {HOUSE_RULE_KINDS.filter((k) => HOUSE_RULE_META[k].area === area).map((k) => (
              <DropdownMenuItem key={k} onSelect={() => void add(k)}>
                {isAutomated(k) ? <Cog /> : <BookOpenText />}
                {HOUSE_RULE_META[k].label}
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <MasterDetail
      title="House Rules"
      icon={<Gavel className="size-4 text-primary" />}
      query={query}
      onQuery={setQuery}
      searchPlaceholder="Search house rules…"
      actions={
        <>
          <Button size="icon-sm" variant="ghost" aria-label="Import a rules document" title="Import a rules document" onClick={() => useImport.getState().openDialog()}>
            <FileUp />
          </Button>
          {addMenu}
        </>
      }
      list={
        items.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">No house rules in this world yet.</p>
        ) : (
          groups.map(([area, rows]) => (
            <div key={area}>
              <ListGroupLabel count={rows.length}>{area}</ListGroupLabel>
              {rows.map((r) => {
                const on = ruleApplies(r, rules, campaign?.houseRulesOff ?? [])
                return (
                  <ListItem
                    key={r.id}
                    active={r.id === selectedId}
                    onClick={() => select(r.id)}
                    icon={isAutomated(r.kind) ? <Cog className={on ? 'size-4 shrink-0 text-primary' : 'size-4 shrink-0 text-muted-foreground/50'} /> : <BookOpenText className="size-4 shrink-0 text-muted-foreground" />}
                    title={<span className={on ? undefined : 'text-muted-foreground line-through decoration-muted-foreground/40'}>{r.title}</span>}
                    subtitle={`${HOUSE_RULE_META[r.kind].label}${on ? '' : ' · off'}`}
                  />
                )
              })}
            </div>
          ))
        )
      }
      detail={
        selected ? (
          <HouseRuleEditor key={selected.id} rule={selected} />
        ) : (
          <EmptyDetail
            icon={<Gavel />}
            title="House rules that run"
            body="Each rule changes what the app does: armor class, save DCs, actions in combat, critical hits, temporary hit points, languages and names. Rules you only want to look up go under Reference. Rules belong to the world; switch single ones off per campaign."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {missing.length > 0 && (
                  <Button onClick={() => void addAll()}>
                    <ListPlus /> Add every rule type
                  </Button>
                )}
                <Button variant="outline" onClick={() => useImport.getState().openDialog()}>
                  <FileUp /> Import a rules document
                </Button>
              </div>
            }
          />
        )
      }
    />
  )
}
