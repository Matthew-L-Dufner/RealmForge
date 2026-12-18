import { ABILITIES, isStatBlock35, type StatBlock, type StatEntry } from '@shared/statblock'
import { abilityMod, ABILITY_SHORT, crInfo, fmtMod, splitRollable } from '../../lib/dnd'
import { cn } from '../../lib/utils'
import { useDice } from '../../stores/diceStore'
import { useUi } from '../../stores/uiStore'
import { StatBlockView35 } from './StatBlockView35'
import { useMemo } from 'react'
import { renameDeep } from '../../lib/houseRules'
import { useActiveRules } from '../../stores/houseRulesStore'

/** Rolls an expression from a stat block and shows the result as a toast. */
export function quickRoll(expr: string, label: string): void {
  const entry = useDice.getState().roll(expr, label)
  if (entry) useUi.getState().toast(`${label}: ${expr} = ${entry.total}`, 'info')
}

function Rollable({ text, label }: { text: string; label: string }) {
  return (
    <>
      {splitRollable(text).map((seg, i) =>
        'roll' in seg ? (
          <button
            key={i}
            onClick={() => quickRoll(seg.roll, label)}
            title={`Roll ${seg.roll}`}
            className="cursor-pointer rounded px-0.5 font-medium text-primary underline decoration-primary/40 decoration-dotted underline-offset-2 hover:bg-primary/15"
          >
            {seg.text}
          </button>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  if (!value.trim()) return null
  return (
    <p>
      <span className="font-semibold text-foreground">{label}</span> <span className="text-muted-foreground">{value}</span>
    </p>
  )
}

function Section({ title, entries, name, intro }: { title: string; entries: StatEntry[]; name: string; intro?: string }) {
  if (entries.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <h4 className="border-b border-primary/40 pb-0.5 font-display text-base font-semibold text-primary">{title}</h4>
      {intro && <p className="text-muted-foreground">{intro}</p>}
      {entries.map((e, i) => (
        <p key={i} className="whitespace-pre-line text-muted-foreground">
          <span className="font-semibold italic text-foreground">{e.name}.</span> <Rollable text={e.desc} label={`${name} · ${e.name}`} />
        </p>
      ))}
    </div>
  )
}

/** Printed-style stat block (5e, or 3.5e when the block has 3.5e lines) with clickable attack and damage rolls. */
/** A stat block, with the setting's names for legacy terms and languages (house rules). */
export function StatBlockView({ name, stats: raw, className }: { name: string; stats: StatBlock; className?: string }) {
  const terms = useActiveRules().terms
  const stats = useMemo(() => renameDeep(raw, terms), [raw, terms])
  if (isStatBlock35(stats)) return <StatBlockView35 name={name} stats={stats} className={className} />
  return <StatBlockView5e name={name} stats={stats} className={className} />
}

function StatBlockView5e({ name, stats, className }: { name: string; stats: StatBlock; className?: string }) {
  const info = crInfo(stats.cr)
  const saves = ABILITIES.filter((a) => stats.saves[a] !== undefined)
    .map((a) => `${ABILITY_SHORT[a][0]}${ABILITY_SHORT[a].slice(1).toLowerCase()} ${fmtMod(stats.saves[a]!)}`)
    .join(', ')
  const pp = /passive Perception (\d+)/i.exec(stats.senses)
  return (
    <article
      className={cn('flex flex-col gap-3 rounded-xl border border-border bg-background/50 p-4 text-sm leading-relaxed', className)}
      aria-label={`${name} stat block`}
    >
      <header>
        <h3 className="font-display text-xl font-semibold">{name}</h3>
        <p className="italic text-muted-foreground">
          {stats.size} {stats.type}
          {stats.alignment && `, ${stats.alignment}`}
        </p>
      </header>
      <div className="flex flex-col gap-0.5 border-y border-primary/30 py-2">
        <p>
          <span className="font-semibold">Armor Class</span>{' '}
          <span className="text-muted-foreground">
            {stats.ac}
            {stats.acNote && ` (${stats.acNote})`}
          </span>
        </p>
        <p>
          <span className="font-semibold">Hit Points</span>{' '}
          <span className="text-muted-foreground">
            {stats.hp}
            {stats.hpFormula && (
              <>
                {' ('}
                <button
                  onClick={() => quickRoll(stats.hpFormula.replace(/\s+/g, ''), `${name} · Hit Points`)}
                  className="cursor-pointer text-primary underline decoration-primary/40 decoration-dotted underline-offset-2"
                  title="Roll hit points"
                >
                  {stats.hpFormula}
                </button>
                {')'}
              </>
            )}
          </span>
        </p>
        <Line label="Speed" value={stats.speed} />
      </div>
      <div className="grid grid-cols-6 gap-1 text-center">
        {ABILITIES.map((a) => {
          const mod = abilityMod(stats.abilities[a])
          return (
            <button
              key={a}
              onClick={() => quickRoll(`1d20${mod >= 0 ? '+' : ''}${mod}`, `${name} · ${ABILITY_SHORT[a]} check`)}
              className="cursor-pointer rounded-md py-1 hover:bg-accent"
              title={`Roll ${ABILITY_SHORT[a]} check`}
            >
              <div className="text-[11px] font-semibold text-muted-foreground">{ABILITY_SHORT[a]}</div>
              <div className="tabular-nums">
                {stats.abilities[a]} <span className="text-muted-foreground">({fmtMod(mod)})</span>
              </div>
            </button>
          )
        })}
      </div>
      <div className="flex flex-col gap-0.5 border-y border-primary/30 py-2">
        <Line label="Saving Throws" value={saves} />
        <Line label="Skills" value={stats.skills} />
        <Line label="Damage Vulnerabilities" value={stats.vulnerabilities} />
        <Line label="Damage Resistances" value={stats.resistances} />
        <Line label="Damage Immunities" value={stats.immunities} />
        <Line label="Condition Immunities" value={stats.conditionImmunities} />
        <Line label="Senses" value={stats.senses || (pp ? '' : '—')} />
        <Line label="Languages" value={stats.languages || '—'} />
        <p>
          <span className="font-semibold">Challenge</span>{' '}
          <span className="text-muted-foreground">
            {stats.cr}
            {info && ` (${info.xp.toLocaleString()} XP)`}
          </span>
          {info && (
            <>
              <span className="ml-3 font-semibold">Proficiency Bonus</span> <span className="text-muted-foreground">+{info.pb}</span>
            </>
          )}
        </p>
      </div>
      <Section title="Traits" entries={stats.traits} name={name} />
      <Section title="Actions" entries={stats.actions} name={name} />
      <Section title="Bonus Actions" entries={stats.bonusActions} name={name} />
      <Section title="Reactions" entries={stats.reactions} name={name} />
      <Section
        title="Legendary Actions"
        entries={stats.legendaryActions}
        name={name}
        intro={`${name} can take ${stats.legendaryCount} legendary action${stats.legendaryCount === 1 ? '' : 's'}, choosing from the options below. Only one legendary action can be used at a time and only at the end of another creature's turn. Spent legendary actions are regained at the start of each turn.`}
      />
    </article>
  )
}
