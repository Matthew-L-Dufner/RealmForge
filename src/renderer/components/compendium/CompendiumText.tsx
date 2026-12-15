import { splitDice, textBlocks } from '../../lib/compendium'
import { quickRoll } from '../creatures/StatBlockView'

/** Prose with clickable dice ("8d6" rolls in the dice tray). */
export function DiceText({ text, label }: { text: string; label: string }) {
  return (
    <>
      {splitDice(text).map((seg, i) =>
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

/** A Title Case lead-in such as "Cantrip Upgrade." or "Using a Higher-Level Spell Slot." */
const RUN_IN = /^((?:[A-Z][\w'’()/+-]*)(?:\s+(?:[A-Z+][\w'’()/+-]*|of|the|and|or|a|an|to|in|on|at|for|with|by)){0,6})\.\s+(?=[A-Z0-9])/

/** SRD description text: paragraphs (a leading "Name." run-in heading is bold), headings, tables. */
export function CompendiumText({ text, label }: { text: string; label: string }) {
  return (
    <div className="flex flex-col gap-2.5 text-sm leading-relaxed text-muted-foreground">
      {textBlocks(text).map((b, i) => {
        if (b.type === 'h') return <h4 key={i} className="pt-1 font-display text-sm font-semibold text-foreground">{b.text}</h4>
        if (b.type === 'table') {
          return (
            <div key={i} className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-xs">
                {b.head.length > 0 && (
                  <thead className="bg-background/60 text-left text-foreground">
                    <tr>
                      {b.head.map((h, j) => (
                        <th key={j} className="px-2 py-1 font-semibold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {b.rows.map((r, j) => (
                    <tr key={j} className="border-t border-border/60">
                      {r.map((cell, k) => (
                        <td key={k} className="px-2 py-1 align-top">
                          <DiceText text={cell} label={label} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        // "Cantrip Upgrade. The damage…" / "Sentience. The sword…": bold run-in heading.
        const runIn = RUN_IN.exec(b.text)
        return (
          <p key={i}>
            {runIn && <span className="font-semibold italic text-foreground">{runIn[1]}. </span>}
            <DiceText text={runIn ? b.text.slice(runIn[0].length) : b.text} label={label} />
          </p>
        )
      })}
    </div>
  )
}
