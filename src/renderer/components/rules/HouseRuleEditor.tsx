import { BookOpenText, Cog, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { GameRules } from '@shared/domain'
import { defaultParams, describeParams, HOUSE_RULE_META, isAutomated, ruleApplies, type HouseRuleRecord } from '@shared/houseRules'
import { cn } from '../../lib/utils'
import { useHouseRules } from '../../stores/codexStores'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { DeleteButton, Field, TitleInput } from '../codex/common'
import { Button } from '../ui/button'
import { Textarea } from '../ui/input'
import { Switch } from '../ui/switch'
import { RuleParams } from './RuleParams'
import { RuleText } from './RuleText'

const EDITIONS: { id: GameRules; label: string }[] = [
  { id: '3.5e', label: '3.5e' },
  { id: '5e', label: '5e (2014)' },
  { id: '5.5e', label: '5.5e (2024)' }
]

/** Edit one house rule: its text, where it applies and the settings the app runs it with. */
export function HouseRuleEditor({ rule }: { rule: HouseRuleRecord }) {
  const update = useHouseRules((s) => s.update)
  const remove = useHouseRules((s) => s.remove)
  const campaign = useActiveCampaign()
  const meta = HOUSE_RULE_META[rule.kind]
  const automated = isAutomated(rule.kind)
  const [editText, setEditText] = useState(!rule.text)
  const [resets, setResets] = useState(0)
  const off = campaign?.houseRulesOff ?? []
  const inCampaign = !off.includes(rule.id)
  const applies = campaign ? ruleApplies(rule, campaign.rules, off) : rule.enabled

  const toggleEdition = (e: GameRules) => {
    const next = rule.editions.includes(e) ? rule.editions.filter((x) => x !== e) : [...rule.editions, e]
    update(rule.id, { editions: EDITIONS.map((x) => x.id).filter((x) => next.includes(x)) })
  }
  const setInCampaign = (on: boolean) => {
    if (!campaign) return
    useWorld.getState().patchCampaign(campaign.id, { houseRulesOff: on ? off.filter((x) => x !== rule.id) : [...off, rule.id] })
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 p-6">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <TitleInput value={rule.title} onChange={(title) => update(rule.id, { title })} placeholder="Rule name" ariaLabel="Rule name" />
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-secondary px-1.5 py-0.5 text-muted-foreground">{meta.label}</span>
            <span
              className={cn('flex items-center gap-1 rounded px-1.5 py-0.5', automated ? 'bg-primary/15 text-primary' : 'bg-secondary text-muted-foreground')}
              data-testid="rule-mode"
            >
              {automated ? <Cog className="size-3" /> : <BookOpenText className="size-3" />}
              {automated ? 'Run by the app' : 'Reference only'}
            </span>
            {campaign && (
              <span className={applies ? 'text-emerald-400' : 'text-muted-foreground'} data-testid="rule-applies">
                {applies ? `In effect in ${campaign.name}` : `Not in effect in ${campaign.name}`}
              </span>
            )}
          </div>
        </div>
        <DeleteButton onConfirm={() => void remove(rule.id)} label="Delete rule" confirmLabel="Delete" />
      </div>

      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2">
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Use in this world
            <span className="block text-xs text-muted-foreground">Off for every campaign while switched off.</span>
          </span>
          <Switch checked={rule.enabled} onCheckedChange={(enabled) => update(rule.id, { enabled })} aria-label="Use in this world" />
        </label>
        {campaign && (
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Use in {campaign.name}
              <span className="block text-xs text-muted-foreground">Switch it off for this campaign only.</span>
            </span>
            <Switch checked={inCampaign} onCheckedChange={setInCampaign} aria-label="Use in this campaign" />
          </label>
        )}
        <div className="flex flex-col gap-1.5 md:col-span-2">
          <span className="text-sm">Game rules</span>
          <div className="flex flex-wrap gap-2">
            {EDITIONS.map((e) => (
              <label key={e.id} className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs">
                <input type="checkbox" checked={rule.editions.includes(e.id)} onChange={() => toggleEdition(e.id)} className="accent-[var(--color-primary)]" />
                {e.label}
              </label>
            ))}
            <span className="self-center text-xs text-muted-foreground">{rule.editions.length === 0 ? 'None ticked: every campaign.' : 'Only campaigns with these rules.'}</span>
          </div>
        </div>
      </div>

      {rule.kind !== 'delay' && rule.kind !== 'freeSpeech' && (
        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2">
            <h2 className="flex-1 text-sm font-semibold">{automated ? 'How the app runs it' : 'Status'}</h2>
            {automated && (
              <Button size="sm" variant="ghost" onClick={() => {
                  update(rule.id, { params: defaultParams(rule.kind) }, true)
                  setResets((n) => n + 1)
                }} title="Back to the setting's defaults">
                <RotateCcw /> Defaults
              </Button>
            )}
          </div>
          <RuleParams key={`${rule.id}:${resets}`} kind={rule.kind} params={rule.params as never} onChange={(params) => update(rule.id, { params })} />
          {automated && <p className="text-xs text-muted-foreground" data-testid="rule-summary">{describeParams(rule.kind, rule.params)}</p>}
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Where: </span>
        {meta.where}
      </p>

      <Field
        label={
          <span className="flex items-center gap-2">
            <span className="flex-1">Rule text</span>
            <button className="cursor-pointer text-xs text-primary" onClick={() => setEditText((v) => !v)}>
              {editText ? 'Preview' : 'Edit'}
            </button>
          </span>
        }
      >
        {editText ? (
          <Textarea
            value={rule.text}
            onChange={(e) => update(rule.id, { text: e.target.value })}
            className="min-h-40 text-sm"
            placeholder={'The rule as you’d tell the table. Lists start with “- ”; tables use “|” between cells.'}
            aria-label="Rule text"
          />
        ) : (
          <div className="rounded-md border border-border bg-background/40 p-3" onDoubleClick={() => setEditText(true)}>
            {rule.text ? <RuleText text={rule.text} /> : <p className="text-sm text-muted-foreground">No text.</p>}
          </div>
        )}
      </Field>
    </div>
  )
}
