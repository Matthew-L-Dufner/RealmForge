import { ArrowUpCircle, Award, Coins as CoinsIcon, Divide, ExternalLink, Gem, HandCoins, Minus, Plus, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { emptyCoins, type Coins, type LootItemRecord } from '@shared/domain'
import { AwardXpDialog } from '../components/combat/AwardXpDialog'
import { EmptyDetail } from '../components/codex/common'
import { EntityPicker } from '../components/codex/EntityPicker'
import { CoinsEditor } from '../components/loot/CoinsEditor'
import { CompendiumItemPicker } from '../components/loot/CompendiumItemPicker'
import { Button } from '../components/ui/button'
import { Input, NativeSelect } from '../components/ui/input'
import {
  addCoins,
  attunedCount,
  canAfford,
  coinsToGp,
  formatCoins,
  formatGp,
  isZero,
  itemsValueGp,
  levelForXp,
  levelProgress,
  MAX_ATTUNEMENT,
  splitCoins,
  xpForNextLevel
} from '../lib/loot'
import { cn } from '../lib/utils'
import { xpModeFor } from '../lib/variantRules'
import { useActiveRules } from '../stores/houseRulesStore'
import { useLoot, useParty, useWiki, useXpLog } from '../stores/codexStores'
import { openEntity } from '../stores/entityIndex'
import { useUi } from '../stores/uiStore'
import { useActiveCampaign, useWorld } from '../stores/worldStore'

function Section({ title, icon, actions, children }: { title: string; icon: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {icon}
        <h2 className="flex-1 font-display text-base font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

const toast = (m: string, tone: 'info' | 'success' | 'error' = 'success') => useUi.getState().toast(m, tone)

export function LootPage() {
  const rules = useActiveRules()
  const campaign = useActiveCampaign()
  const patchCampaign = useWorld((s) => s.patchCampaign)
  const party = useParty((s) => s.items)
  const updatePc = useParty((s) => s.update)
  const { items, create, update, remove } = useLoot()
  const wiki = useWiki((s) => s.items)
  const { awards, undo } = useXpLog()
  const [delta, setDelta] = useState<Coins>(emptyCoins())
  const [awardOpen, setAwardOpen] = useState(false)
  const [ownerFilter, setOwnerFilter] = useState<string>('all')

  if (!campaign) return null
  const stash = campaign.stashCoins
  const xpMode = xpModeFor(campaign.xpMode, rules)
  const milestone = xpMode === 'milestone'
  /** What selling here pays: the shop selling rate rule, else half. */
  const sellPct = rules.shopRates?.sellPct ?? 50
  const weights = rules.encumbrance !== null || items.some((i) => i.weightLb > 0)
  const setStash = (stashCoins: Coins) => patchCampaign(campaign.id, { stashCoins })
  const split = party.length ? splitCoins(stash, party.length) : null
  const nameOf = (id: string | null) => (id ? (party.find((p) => p.id === id)?.name ?? 'Unknown') : 'Party stash')

  const giveShares = () => {
    if (!split || isZero(split.share)) return
    for (const pc of party) updatePc(pc.id, { coins: addCoins(pc.coins, split.share) }, true)
    setStash(split.remainder)
    toast(`Gave each character ${formatCoins(split.share)}`)
  }

  const spend = () => {
    if (!canAfford(stash, delta)) {
      toast('The stash doesn’t have those coins. Break larger coins down first, or edit the stash directly.', 'error')
      return
    }
    setStash(addCoins(stash, delta, -1))
    setDelta(emptyCoins())
  }

  const levelUp = (ids: string[]) => {
    for (const id of ids) {
      const pc = party.find((p) => p.id === id)
      if (pc && pc.level < 20) updatePc(pc.id, { level: pc.level + 1 }, true)
    }
    toast(ids.length === 1 ? `${nameOf(ids[0]!)} reached a new level` : 'The party levelled up')
  }

  const setAttuned = (item: LootItemRecord, attuned: boolean) => {
    if (attuned && item.ownerId && attunedCount(items, item.ownerId) >= MAX_ATTUNEMENT) {
      toast(`${nameOf(item.ownerId)} is already attuned to ${MAX_ATTUNEMENT} items`, 'error')
      return
    }
    update(item.id, { attuned })
  }

  const sell = (item: LootItemRecord, fraction: number) => {
    const gp = Math.floor(item.qty * item.valueGp * fraction)
    setStash(addCoins(stash, { ...emptyCoins(), gp }))
    void remove(item.id)
    toast(`Sold ${item.name} for ${gp.toLocaleString()} gp`)
  }

  const shown = ownerFilter === 'all' ? items : items.filter((i) => (ownerFilter === 'stash' ? i.ownerId === null : i.ownerId === ownerFilter))
  const totalWealth = coinsToGp(stash) + party.reduce((s, p) => s + coinsToGp(p.coins), 0) + itemsValueGp(items)

  return (
    <div className="h-full overflow-y-auto">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-background/90 px-6 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <Gem className="size-4 text-primary" />
          <h1 className="font-display text-base font-semibold">Loot &amp; XP</h1>
          <span className="text-xs text-muted-foreground">Party wealth {formatGp(totalWealth)}</span>
        </div>
        <span className="flex-1" />
        {rules.levelling && <span className="text-[11px] text-muted-foreground">Set by the levelling house rule</span>}
        <div className="flex rounded-md border border-border p-0.5 text-xs" role="radiogroup" aria-label="Advancement">
          {(['xp', 'milestone'] as const).map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={xpMode === m}
              disabled={!!rules.levelling}
              onClick={() => patchCampaign(campaign.id, { xpMode: m })}
              className={cn('cursor-pointer rounded px-2.5 py-1 disabled:cursor-default', xpMode === m ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground')}
            >
              {m === 'xp' ? 'Experience points' : 'Milestones'}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-6">
        {party.length === 0 && (
          <EmptyDetail icon={<Gem />} title="No party yet" body="Add player characters on the Party page to track their XP, coins and magic items here." />
        )}

        {party.length > 0 && (
          <Section
            title={milestone ? 'Levels' : 'Experience'}
            icon={<Sparkles className="size-4 text-primary" />}
            actions={
              milestone ? (
                <Button size="sm" onClick={() => levelUp(party.map((p) => p.id))}>
                  <ArrowUpCircle /> Level up party
                </Button>
              ) : (
                <Button size="sm" onClick={() => setAwardOpen(true)}>
                  <Award /> Award XP
                </Button>
              )
            }
          >
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
              {party.map((pc) => {
                const earned = levelForXp(pc.xp, campaign.rules)
                const next = xpForNextLevel(pc.level, campaign.rules)
                const ready = !milestone && earned > pc.level
                return (
                  <div key={pc.id} className="flex flex-col gap-1.5 rounded-lg border border-border bg-background/40 p-3">
                    <div className="flex items-center gap-2">
                      <button className="min-w-0 flex-1 cursor-pointer truncate text-left font-medium hover:text-primary" onClick={() => openEntity({ kind: 'character', id: pc.id })}>
                        {pc.name}
                      </button>
                      <span className="text-xs text-muted-foreground">Level {pc.level}</span>
                    </div>
                    {milestone ? (
                      <Button size="sm" variant="outline" onClick={() => levelUp([pc.id])} disabled={pc.level >= 20}>
                        <ArrowUpCircle /> Level up
                      </Button>
                    ) : (
                      <>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full bg-primary" style={{ width: `${levelProgress(pc.xp, pc.level, campaign.rules) * 100}%` }} />
                        </div>
                        <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                          <span>{pc.xp.toLocaleString()} XP</span>
                          <span>{next !== null ? `next ${next.toLocaleString()}` : 'max level'}</span>
                        </div>
                        {ready && (
                          <Button size="sm" onClick={() => updatePc(pc.id, { level: earned }, true)}>
                            <ArrowUpCircle /> Level up to {earned}
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
            {!milestone && (
              <div className="flex flex-col gap-1">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">XP log</h3>
                {awards.length === 0 && <p className="text-sm text-muted-foreground">No XP awarded yet. End a combat or use Award XP.</p>}
                {awards.slice(0, 20).map((a) => (
                  <div key={a.id} className="flex items-center gap-3 rounded-md px-2 py-1 text-sm hover:bg-accent/50">
                    <span className="w-20 shrink-0 font-semibold tabular-nums">+{a.amount.toLocaleString()}</span>
                    <span className="min-w-0 flex-1 truncate">{a.reason || 'XP award'}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {a.shares
                        ? a.shares.map((sh) => `${nameOf(sh.characterId).split(' ')[0]} ${sh.xp.toLocaleString()}`).join(' · ')
                        : `${a.each.toLocaleString()} each · ${a.recipientIds.map((id) => nameOf(id).split(' ')[0]).join(', ')}`}
                    </span>
                    <Button size="icon-sm" variant="ghost" aria-label={`Undo award ${a.reason}`} title="Undo (takes the XP back)" onClick={() => void undo(a.id)}>
                      <Undo2 />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Section>
        )}

        <Section title="Coins" icon={<CoinsIcon className="size-4 text-primary" />}>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Party stash <span className="normal-case">· {formatGp(coinsToGp(stash))}</span>
              </h3>
              <CoinsEditor value={stash} onChange={setStash} label="Party stash" />
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <CoinsEditor value={delta} onChange={setDelta} label="Coins to add or spend" />
                <Button size="sm" variant="outline" disabled={isZero(delta)} onClick={() => {
                    setStash(addCoins(stash, delta))
                    setDelta(emptyCoins())
                  }}>
                  <Plus /> Add
                </Button>
                <Button size="sm" variant="ghost" disabled={isZero(delta)} onClick={spend}>
                  <Minus /> Spend
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Split between the party</h3>
              {split && !isZero(stash) ? (
                <>
                  <p className="text-sm">
                    Each of {party.length} gets <span className="font-semibold">{formatCoins(split.share)}</span>
                    {!isZero(split.remainder) && <span className="text-muted-foreground"> · {formatCoins(split.remainder)} stays in the stash</span>}
                  </p>
                  <Button size="sm" className="self-start" onClick={giveShares} disabled={isZero(split.share)}>
                    <Divide /> Hand out shares
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{party.length ? 'Put coins in the stash to split them evenly.' : 'Add characters to split coins.'}</p>
              )}
            </div>
          </div>
          {party.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t border-border pt-3">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Carried by each character</h3>
              {party.map((pc) => (
                <div key={pc.id} className="flex flex-wrap items-center gap-3">
                  <span className="w-36 truncate text-sm">{pc.name}</span>
                  <CoinsEditor value={pc.coins} onChange={(coins) => updatePc(pc.id, { coins })} label={`Coins carried by ${pc.name}`} />
                  <span className="text-xs tabular-nums text-muted-foreground">{formatGp(coinsToGp(pc.coins))}</span>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section
          title="Items"
          icon={<HandCoins className="size-4 text-primary" />}
          actions={
            <>
              <NativeSelect value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="h-8 w-auto text-xs" aria-label="Show items held by">
                <option value="all">Everyone</option>
                <option value="stash">Party stash</option>
                {party.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
              <CompendiumItemPicker ownerId={ownerFilter !== 'all' && ownerFilter !== 'stash' ? ownerFilter : null} />
              <Button size="sm" onClick={() => void create({ name: 'New item', ownerId: ownerFilter !== 'all' && ownerFilter !== 'stash' ? ownerFilter : null })}>
                <Plus /> Item
              </Button>
            </>
          }
        >
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No items{ownerFilter !== 'all' ? ' here' : ' yet'}. Add treasure as the party finds it.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" aria-label="Items">
                <thead className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-1 pb-1 font-medium">Item</th>
                    <th className="px-1 pb-1 font-medium">Qty</th>
                    <th className="px-1 pb-1 font-medium">Value (gp)</th>
                    {weights && <th className="px-1 pb-1 font-medium" title="Weight of one item">Weight (lb)</th>}
                    <th className="px-1 pb-1 font-medium">Held by</th>
                    <th className="px-1 pb-1 font-medium" title="Requires attunement / attuned">Attunement</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((item) => (
                    <tr key={item.id} className="border-t border-border/60 align-top">
                      <td className="px-1 py-1.5">
                        <Input value={item.name} onChange={(e) => update(item.id, { name: e.target.value })} className="h-8 min-w-44" aria-label="Item name" />
                        <div className="mt-1 flex items-center gap-1">
                          <div className="min-w-0 flex-1">
                            <EntityPicker
                              kinds={['wiki']}
                              filter={(e) => wiki.find((w) => w.id === e.id)?.type === 'item'}
                              value={item.wikiId ? { kind: 'wiki', id: item.wikiId } : null}
                              onChange={(ref, entry) => update(item.id, { wikiId: ref?.id ?? null, ...(ref && entry && item.name === 'New item' ? { name: entry.title } : {}) })}
                              placeholder="Link a magic item page…"
                              onCreate={async (name) => {
                                const p = await useWiki.getState().create({ type: 'item', title: name })
                                return p ? { kind: 'wiki', id: p.id } : null
                              }}
                              createLabel={(n) => `New magic item “${n}”`}
                            />
                          </div>
                          {item.wikiId && (
                            <Button size="icon-sm" variant="ghost" aria-label="Open item page" onClick={() => openEntity({ kind: 'wiki', id: item.wikiId! })}>
                              <ExternalLink />
                            </Button>
                          )}
                        </div>
                      </td>
                      <td className="px-1 py-1.5">
                        <Input type="number" min={0} value={item.qty} onChange={(e) => update(item.id, { qty: Math.max(0, Number(e.target.value) || 0) })} className="h-8 w-16 text-center" aria-label="Quantity" />
                      </td>
                      <td className="px-1 py-1.5">
                        <Input type="number" min={0} step="any" value={item.valueGp} onChange={(e) => update(item.id, { valueGp: Math.max(0, Number(e.target.value) || 0) })} className="h-8 w-24 text-right" aria-label="Value in gp" />
                      </td>
                      {weights && (
                        <td className="px-1 py-1.5">
                          <Input type="number" min={0} step="any" value={item.weightLb} onChange={(e) => update(item.id, { weightLb: Math.max(0, Number(e.target.value) || 0) })} className="h-8 w-20 text-right" aria-label="Weight in lb" />
                        </td>
                      )}
                      <td className="px-1 py-1.5">
                        <NativeSelect
                          value={item.ownerId ?? ''}
                          onChange={(e) => update(item.id, { ownerId: e.target.value || null, attuned: false })}
                          className="h-8 w-36"
                          aria-label="Held by"
                        >
                          <option value="">Party stash</option>
                          {party.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </td>
                      <td className="px-1 py-1.5">
                        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <input type="checkbox" className="accent-primary" checked={item.requiresAttunement} onChange={(e) => update(item.id, { requiresAttunement: e.target.checked, attuned: e.target.checked && item.attuned })} />
                          Requires
                        </label>
                        {item.requiresAttunement && item.ownerId && (
                          <label className="mt-1 flex items-center gap-1.5 text-xs">
                            <input type="checkbox" className="accent-primary" checked={item.attuned} onChange={(e) => setAttuned(item, e.target.checked)} />
                            Attuned{' '}
                            <span className="tabular-nums text-muted-foreground">
                              ({attunedCount(items, item.ownerId)}/{MAX_ATTUNEMENT})
                            </span>
                          </label>
                        )}
                      </td>
                      <td className="px-1 py-1.5">
                        <div className="flex justify-end gap-0.5">
                          <Button size="sm" variant="ghost" title={`Sell for ${sellPct === 50 ? 'half' : `${sellPct}% of`} its value; the gold goes to the stash`} disabled={!item.valueGp} onClick={() => sell(item, sellPct / 100)}>
                            {sellPct === 50 ? 'Sell ½' : `Sell ${sellPct}%`}
                          </Button>
                          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${item.name}`} onClick={() => void remove(item.id)}>
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">
            Items {formatGp(itemsValueGp(shown))}
            {party.length > 0 &&
              ` · Attunement: ${party.map((p) => `${p.name.split(' ')[0]} ${attunedCount(items, p.id)}/${MAX_ATTUNEMENT}`).join(', ')}`}
          </p>
        </Section>
      </div>

      <AwardXpDialog open={awardOpen} onOpenChange={setAwardOpen} amount={0} reason="" />
    </div>
  )
}
