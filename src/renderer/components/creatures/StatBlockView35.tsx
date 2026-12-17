import { ABILITIES, type StatBlock, type StatBlock35 } from '@shared/statblock'
import { abilityMod, ABILITY_SHORT } from '../../lib/dnd'
import { fmtBonus35, splitAttack35 } from '../../lib/rules35'
import { cn } from '../../lib/utils'
import { CompendiumText, DiceText } from '../compendium/CompendiumText'
import { quickRoll } from './StatBlockView'

const rollLink =
  'cursor-pointer rounded px-0.5 font-medium text-primary underline decoration-primary/40 decoration-dotted underline-offset-2 hover:bg-primary/15'

function AttackText({ text, label }: { text: string; label: string }) {
  return (
    <>
      {splitAttack35(text).map((seg, i) =>
        'roll' in seg ? (
          <button key={i} onClick={() => quickRoll(seg.roll, label)} title={`Roll ${seg.roll}`} className={rollLink}>
            {seg.text}
          </button>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_1fr] gap-2 border-b border-border/50 py-1 last:border-b-0">
      <span className="font-semibold text-foreground">{label}</span>
      <span className="min-w-0 text-muted-foreground">{children}</span>
    </div>
  )
}

const text = (v: string) => v.trim() || '—'

/** Printed-style 3.5e stat block (SRD 3.5 order) with clickable attacks, damage, saves and checks. */
export function StatBlockView35({ name, stats, className }: { name: string; stats: StatBlock & { d35: StatBlock35 }; className?: string }) {
  const d = stats.d35
  const save = (label: string, bonus: number | null) =>
    bonus === null ? (
      <span>
        {label} —
      </span>
    ) : (
      <button onClick={() => quickRoll(`1d20${bonus >= 0 ? '+' : ''}${bonus}`, `${name} · ${label} save`)} title={`Roll ${label} save`} className={rollLink}>
        {label} {fmtBonus35(bonus)}
      </button>
    )
  return (
    <article
      className={cn('flex flex-col gap-3 rounded-xl border border-border bg-background/50 p-4 text-sm leading-relaxed', className)}
      aria-label={`${name} stat block`}
    >
      <header>
        <h3 className="font-display text-xl font-semibold">{name}</h3>
        <p className="italic text-muted-foreground">
          {stats.size} {stats.type}
          <span className="ml-2 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium not-italic">3.5e</span>
        </p>
      </header>
      <div className="flex flex-col border-y border-primary/30 py-1">
        <Row label="Hit Dice">
          {stats.hpFormula ? (
            <>
              <button onClick={() => quickRoll(stats.hpFormula.replace(/\s+/g, '').replace(/[–−]/g, '-'), `${name} · Hit Points`)} title="Roll hit points" className={rollLink}>
                {stats.hpFormula}
              </button>{' '}
              ({stats.hp} hp)
            </>
          ) : (
            text(d.hitDice)
          )}
        </Row>
        <Row label="Initiative">
          <button onClick={() => quickRoll(`1d20${d.init >= 0 ? '+' : ''}${d.init}`, `${name} · Initiative`)} title="Roll initiative" className={rollLink}>
            {fmtBonus35(d.init)}
          </button>
        </Row>
        <Row label="Speed">{text(stats.speed)}</Row>
        <Row label="Armor Class">
          {stats.ac}
          {stats.acNote && ` (${stats.acNote})`}, touch {d.touch}, flat-footed {d.flatFooted}
        </Row>
        <Row label="Base Attack/Grapple">
          {text(d.baseAttack)}/{text(d.grapple)}
        </Row>
        <Row label="Attack">
          <AttackText text={text(d.attack)} label={`${name} · Attack`} />
        </Row>
        <Row label="Full Attack">
          <AttackText text={text(d.fullAttack)} label={`${name} · Full attack`} />
        </Row>
        <Row label="Space/Reach">
          {text(d.space)}/{text(d.reach)}
        </Row>
        <Row label="Special Attacks">{text(d.specialAttacks)}</Row>
        <Row label="Special Qualities">{text(d.specialQualities)}</Row>
        <Row label="Saves">
          {save('Fort', d.fort)}, {save('Ref', d.ref)}, {save('Will', d.will)}
        </Row>
        <Row label="Abilities">
          {ABILITIES.map((a, i) => {
            const short = ABILITY_SHORT[a].charAt(0) + ABILITY_SHORT[a].slice(1).toLowerCase()
            const lacking = d.nonabilities.includes(a)
            const mod = abilityMod(stats.abilities[a])
            return (
              <span key={a}>
                {i > 0 && ', '}
                {lacking ? (
                  `${short} —`
                ) : (
                  <button onClick={() => quickRoll(`1d20${mod >= 0 ? '+' : ''}${mod}`, `${name} · ${short} check`)} title={`Roll ${short} check`} className={rollLink}>
                    {short} {stats.abilities[a]}
                  </button>
                )}
              </span>
            )
          })}
        </Row>
        <Row label="Skills">{text(stats.skills)}</Row>
        <Row label="Feats">{text(d.feats)}</Row>
        <Row label="Environment">{text(d.environment)}</Row>
        <Row label="Organization">{text(d.organization)}</Row>
        <Row label="Challenge Rating">{text(stats.cr)}</Row>
        <Row label="Treasure">{text(d.treasure)}</Row>
        <Row label="Alignment">{text(stats.alignment)}</Row>
        <Row label="Advancement">{text(d.advancement)}</Row>
        <Row label="Level Adjustment">{text(d.levelAdjustment)}</Row>
      </div>
      {stats.traits.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="border-b border-primary/40 pb-0.5 font-display text-base font-semibold text-primary">Special Abilities</h4>
          {stats.traits.map((t, i) => (
            <p key={i} className="whitespace-pre-line text-muted-foreground">
              <span className="font-semibold italic text-foreground">{t.name}:</span> <DiceText text={t.desc} label={`${name} · ${t.name}`} />
            </p>
          ))}
        </div>
      )}
      {d.description.trim() && (
        <details className="group">
          <summary className="cursor-pointer select-none font-display text-base font-semibold text-primary">Description</summary>
          <div className="pt-2">
            <CompendiumText text={d.description} label={name} />
          </div>
        </details>
      )}
    </article>
  )
}
