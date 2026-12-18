import { Fragment, type ReactNode } from 'react'
import { ruleTextBlocks } from '../../lib/houseRules'

/** A house rule's text: paragraphs, `-` lists and `|` tables. */
export function RuleText({ text, className }: { text: string; className?: string }) {
  const blocks = ruleTextBlocks(text)
  if (blocks.length === 0) return null
  return (
    <div className={className ?? 'flex flex-col gap-2 text-sm leading-relaxed'}>
      {blocks.map((b, i): ReactNode => {
        if (b.kind === 'list')
          return (
            <ul key={i} className="ml-4 list-disc space-y-0.5">
              {b.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          )
        if (b.kind === 'table')
          return (
            <div key={i} className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-xs">
                {b.header && (
                  <thead className="bg-background/60 text-muted-foreground">
                    <tr>
                      {b.header.map((h, j) => (
                        <th key={j} className="px-2 py-1 text-left font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {b.rows.map((row, j) => (
                    <tr key={j} className="border-t border-border/60">
                      {row.map((cell, k) => (
                        <td key={k} className="px-2 py-1 align-top">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        return (
          <p key={i}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {l}
              </Fragment>
            ))}
          </p>
        )
      })}
    </div>
  )
}
