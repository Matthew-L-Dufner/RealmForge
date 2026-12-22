import { Dices, ExternalLink, HandCoins, PackagePlus, RefreshCw, ShoppingCart, Store, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ATTITUDES, formatCp, haggleOutcome, parsePriceCp } from '@shared/economy'
import { formatCoins } from '../../lib/loot'
import { counterRows, sellOffer } from '../../lib/shopCounter'
import { cn } from '../../lib/utils'
import { useLoot, useParty, useWiki } from '../../stores/codexStores'
import { openEntityPage } from '../../stores/entityIndex'
import { useShopCounter } from '../../stores/shopStore'
import { useActiveRules } from '../../stores/houseRulesStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { ShareWithPlayers } from '../players/ShareWithPlayers'
import { Button } from '../ui/button'
import { Input, NativeSelect } from '../ui/input'

type Tab = 'buy' | 'sell' | 'ledger'

/** Shop counter: the party buys, sells and haggles at a shop wiki page. */
export function ShopCounterDrawer({ shopId }: { shopId: string }) {
  const page = useWiki((s) => s.items.find((p) => p.id === shopId))
  const closeDrawer = useUi((s) => s.closeDrawer)
  const counter = useShopCounter()
  const rules = useActiveRules()
  const campaign = useActiveCampaign()
  const party = useParty((s) => s.items)
  const loot = useLoot((s) => s.items)
  const [tab, setTab] = useState<Tab>('buy')
  const [buyer, setBuyer] = useState<string>('')
  const [haggle, setHaggle] = useState(0)
  const [rollTotal, setRollTotal] = useState('')
  const [dc, setDc] = useState('15')
  const [qty, setQty] = useState<Record<string, number>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})

  useEffect(() => {
    void counter.open(shopId)
    return () => useShopCounter.getState().reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopId])

  const state = counter.state
  const rows = useMemo(() => (page && state ? counterRows(page, state, haggle) : []), [page, state, haggle])
  // Haggling when selling works the other way: a good roll gets the party more.
  const sellHaggle = -haggle

  if (!page || page.type !== 'shop') {
    return (
      <SlideOverDrawer title="Shop" onClose={closeDrawer}>
        <p className="text-sm text-muted-foreground">This shop no longer exists.</p>
      </SlideOverDrawer>
    )
  }
  if (!campaign) return null

  const purse = buyer ? party.find((p) => p.id === buyer)?.coins : campaign.stashCoins
  const ownerName = (id: string | null) => (id ? (party.find((p) => p.id === id)?.name ?? 'Unknown') : 'Party stash')
  const shopkeeper = page.data.fields.owner?.trim()

  const applyRoll = () => {
    const total = Number(rollTotal)
    const target = Number(dc)
    if (!Number.isFinite(total) || !rollTotal.trim()) return
    const out = haggleOutcome(total, Number.isFinite(target) ? target : 15)
    setHaggle(out.pct)
    useUi.getState().toast(`${out.label} (${out.pct > 0 ? '+' : ''}${out.pct}% on prices)`, out.pct > 0 ? 'error' : 'info')
  }

  return (
    <SlideOverDrawer
      title={page.title}
      icon={<Store className="size-4 text-primary" />}
      onClose={closeDrawer}
      footer={
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <HandCoins className="size-3.5" />
          <span className="flex-1 truncate">
            {buyer ? ownerName(buyer) : 'Party stash'}: <span className="text-foreground">{purse ? formatCoins(purse) : '—'}</span>
          </span>
          <ShareWithPlayers kind="shop" refId={page.id} size="icon-sm" label="Share this vendor with players" />
          <Button size="sm" variant="ghost" onClick={() => openEntityPage({ kind: 'wiki', id: page.id })}>
            <ExternalLink /> Edit shop
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Shopkeeper and campaign settings */}
        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            {shopkeeper ? `${shopkeeper} is` : 'Shopkeeper is'}
            <NativeSelect
              aria-label="Shopkeeper attitude"
              value={ATTITUDES.find((a) => a.pct === state?.attitudePct)?.pct ?? ''}
              onChange={(e) => void counter.updateSettings({ attitudePct: Number(e.target.value) })}
            >
              {!ATTITUDES.some((a) => a.pct === state?.attitudePct) && <option value="">Custom ({state?.attitudePct ?? 100}%)</option>}
              {ATTITUDES.map((a) => (
                <option key={a.id} value={a.pct}>
                  {a.label} ({a.pct}%)
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Buys loot at
            <div className="flex items-center gap-1">
              <Input
                type="number"
                min={0}
                max={200}
                aria-label="Buys loot at percent of value"
                value={state?.buyPct ?? 50}
                onChange={(e) => void counter.updateSettings({ buyPct: Number(e.target.value) })}
              />
              <span>%</span>
            </div>
            {state && (state.buyPctSet ? (
              <button className="cursor-pointer text-left text-[10px] text-primary hover:underline" onClick={() => void counter.updateSettings({ buyPctSet: false })} title="Pay the campaign's default rate again">
                Use the default rate
              </button>
            ) : (
              <span className="text-[10px]">Default rate{rules.shopRates ? ' (house rule)' : ''}</span>
            ))}
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Restocks every
            <div className="flex items-center gap-1">
              <Input
                type="number"
                min={0}
                aria-label="Restock every days"
                value={state?.restockDays ?? 0}
                onChange={(e) => void counter.updateSettings({ restockDays: Number(e.target.value) })}
              />
              <span>days</span>
            </div>
          </label>
        </div>

        {/* Buyer + haggle */}
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-background/40 p-2.5">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-16">Paid by</span>
            <NativeSelect aria-label="Who pays" value={buyer} onChange={(e) => setBuyer(e.target.value)} className="flex-1">
              <option value="">Party stash</option>
              {party.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="w-16">Haggle</span>
            <Input
              type="number"
              placeholder="Roll"
              aria-label="Persuasion roll total"
              value={rollTotal}
              onChange={(e) => setRollTotal(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyRoll()}
              className="w-16"
            />
            <span>vs DC</span>
            <Input type="number" aria-label="Haggle DC" value={dc} onChange={(e) => setDc(e.target.value)} className="w-14" />
            <Button size="sm" variant="secondary" onClick={applyRoll}>
              <Dices /> Apply
            </Button>
            <Input
              type="number"
              aria-label="Price adjustment percent"
              value={haggle}
              onChange={(e) => setHaggle(Math.max(-90, Math.min(200, Math.trunc(Number(e.target.value) || 0))))}
              className="w-16"
            />
            <span>%</span>
            {haggle !== 0 && (
              <button className="cursor-pointer text-primary hover:underline" onClick={() => setHaggle(0)}>
                reset
              </button>
            )}
          </div>
        </div>

        <div role="tablist" className="flex gap-1 rounded-lg bg-muted/40 p-1">
          {(['buy', 'sell', 'ledger'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn('flex-1 cursor-pointer rounded-md py-1 text-xs capitalize', tab === t ? 'bg-card text-foreground shadow' : 'text-muted-foreground hover:text-foreground')}
            >
              {t === 'buy' ? 'Buy' : t === 'sell' ? 'Sell loot' : `Ledger (${counter.ledger.filter((l) => !l.undone).length})`}
            </button>
          ))}
        </div>

        {tab === 'buy' && (
          <div className="flex flex-col gap-1">
            {state?.restockDays ? (
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span className="flex-1">Stock comes back every {state.restockDays} days of in-game time.</span>
                <Button size="sm" variant="ghost" onClick={() => void counter.restock()}>
                  <RefreshCw /> Restock now
                </Button>
              </div>
            ) : (
              <div className="flex justify-end">
                <Button size="sm" variant="ghost" onClick={() => void counter.restock()}>
                  <RefreshCw /> Restock now
                </Button>
              </div>
            )}
            {rows.length === 0 && <p className="p-3 text-center text-sm text-muted-foreground">Nothing for sale. Add items to the shop’s inventory.</p>}
            {rows.map((r) => {
              const n = Math.max(1, qty[r.item.id] ?? 1)
              const typed = custom[r.item.id]
              const unit = typed !== undefined && typed.trim() ? parsePriceCp(typed) : r.askCp
              const soldOut = r.left === 0
              return (
                <div key={r.item.id} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50', soldOut && 'opacity-50')}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{r.item.name}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {[r.left === null ? 'In stock' : `${r.left} left`, r.fromParty ? 'bought from the party' : '', r.item.notes].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {r.baseCp === null || typed !== undefined ? (
                    <Input
                      aria-label={`Price of ${r.item.name}`}
                      placeholder="price"
                      value={typed ?? ''}
                      onChange={(e) => setCustom({ ...custom, [r.item.id]: e.target.value })}
                      className="w-20"
                    />
                  ) : (
                    <button
                      title="Change the price for this sale"
                      onClick={() => setCustom({ ...custom, [r.item.id]: formatCp(r.askCp ?? 0) })}
                      className={cn('cursor-pointer whitespace-nowrap text-sm tabular-nums hover:underline', r.askCp !== r.baseCp && 'text-primary')}
                    >
                      {formatCp(r.askCp ?? 0)}
                    </button>
                  )}
                  <Input
                    type="number"
                    min={1}
                    aria-label={`How many ${r.item.name}`}
                    value={n}
                    onChange={(e) => setQty({ ...qty, [r.item.id]: Math.max(1, Math.trunc(Number(e.target.value) || 1)) })}
                    className="w-14"
                  />
                  <Button
                    size="sm"
                    disabled={soldOut || unit === null || counter.busy}
                    aria-label={`Buy ${r.item.name}`}
                    onClick={async () => {
                      const ok = await counter.buy({ shopId, itemId: r.item.id, qty: n, unitCp: unit ?? 0, characterId: buyer || null }, page.title)
                      if (ok) setQty({ ...qty, [r.item.id]: 1 })
                    }}
                  >
                    <ShoppingCart /> Buy
                  </Button>
                </div>
              )
            })}
          </div>
        )}

        {tab === 'sell' && state && (
          <div className="flex flex-col gap-1">
            {loot.length === 0 && <p className="p-3 text-center text-sm text-muted-foreground">The party has no loot to sell.</p>}
            {loot.map((l) => {
              const n = Math.min(l.qty, Math.max(1, qty[l.id] ?? 1))
              const offer = sellOffer(l, state, sellHaggle)
              return (
                <div key={l.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">
                      {l.name}
                      {l.qty > 1 && <span className="text-muted-foreground"> ×{l.qty}</span>}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {ownerName(l.ownerId)} · worth {formatCp(Math.round(l.valueGp * 100))}
                    </div>
                  </div>
                  <span className={cn('whitespace-nowrap text-sm tabular-nums', sellHaggle !== 0 && 'text-primary')}>{formatCp(offer)}</span>
                  {l.qty > 1 && (
                    <Input
                      type="number"
                      min={1}
                      max={l.qty}
                      aria-label={`How many ${l.name} to sell`}
                      value={n}
                      onChange={(e) => setQty({ ...qty, [l.id]: Math.trunc(Number(e.target.value) || 1) })}
                      className="w-14"
                    />
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={counter.busy || l.attuned}
                    title={l.attuned ? 'End attunement before selling' : undefined}
                    aria-label={`Sell ${l.name}`}
                    onClick={() => void counter.sell({ shopId, lootItemId: l.id, qty: n, unitCp: offer }, page.title)}
                  >
                    <PackagePlus /> Sell
                  </Button>
                </div>
              )
            })}
          </div>
        )}

        {tab === 'ledger' && (
          <div className="flex flex-col gap-1" aria-live="polite">
            {counter.ledger.length === 0 && <p className="p-3 text-center text-sm text-muted-foreground">No trades at this shop yet in this campaign.</p>}
            {counter.ledger.map((t) => (
              <div key={t.id} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5', t.undone && 'opacity-50 line-through')}>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">
                    {t.kind === 'buy' ? 'Bought' : 'Sold'} {t.qty > 1 ? `${t.qty} × ` : ''}
                    {t.itemName}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">{ownerName(t.characterId)}</div>
                </div>
                <span className={cn('whitespace-nowrap text-sm tabular-nums', t.kind === 'buy' ? 'text-destructive' : 'text-success')}>
                  {t.kind === 'buy' ? '−' : '+'}
                  {formatCp(t.totalCp)}
                </span>
                {!t.undone && (
                  <Button size="icon-sm" variant="ghost" aria-label={`Undo ${t.itemName}`} disabled={counter.busy} onClick={() => void counter.undo(t.id)}>
                    <Undo2 />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </SlideOverDrawer>
  )
}
