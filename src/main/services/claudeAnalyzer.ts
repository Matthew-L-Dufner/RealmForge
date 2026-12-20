/**
 * Optional, opt-in document analysis with the Claude API (the DM's own API key). This is the
 * only network request RealmForge makes, and only when the DM clicks "Analyze with Claude".
 * The extracted text of one document part is sent; the answer is a bundle that goes through
 * the same validation and review screen as every other import.
 */
import Anthropic from '@anthropic-ai/sdk'
import { ANALYSIS_JSON_SCHEMA, DOCUMENT_ANALYSIS_SYSTEM } from '../../shared/bundleGuide'
import { normalizeBundle, type ImportBundle } from '../../shared/importBundle'

export const CLAUDE_MODEL = 'claude-opus-5-5'
/** One document part per request; the renderer splits long documents (see `chunkDocument`). */
export const MAX_PART_CHARS = 400_000

export interface ClaudeAnalysis {
  bundle: ImportBundle
  warnings: string[]
  usage: { inputTokens: number; outputTokens: number }
}

/** A user-facing message for API failures (keys never appear in it). */
export function describeApiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'The Claude API key was rejected. Check it in Settings › AI import.'
  if (err instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use the model. Check your Anthropic Console account.'
  if (err instanceof Anthropic.RateLimitError) return 'The Claude API is rate-limiting this key. Wait a minute and try again.'
  if (err instanceof Anthropic.APIConnectionTimeoutError) return 'The Claude API took too long to answer. Try again, or analyze a smaller document.'
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach the Claude API. Check your internet connection.'
  if (err instanceof Anthropic.APIUserAbortError) return 'Analysis cancelled.'
  if (err instanceof Anthropic.BadRequestError) return `The Claude API rejected the request: ${err.message}`
  if (err instanceof Anthropic.APIError) return `Claude API error ${err.status ?? ''}: ${err.message}`.trim()
  return err instanceof Error ? err.message : String(err)
}

export async function analyzeWithClaude(
  apiKey: string,
  text: string,
  label: string,
  signal?: AbortSignal,
  /** What the DM says the text holds ("everything here is a deity"), from the import review. */
  hint = ''
): Promise<ClaudeAnalysis> {
  if (!text.trim()) throw new Error('There is no text to analyze.')
  if (text.length > MAX_PART_CHARS) throw new Error('This part of the document is too long to send in one request.')
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 15 * 60 * 1000 })

  const run = async (structured: boolean) => {
    const stream = client.beta.messages.stream(
      {
        model: CLAUDE_MODEL,
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: {
          effort: 'medium',
          ...(structured ? { format: { type: 'json_schema' as const, schema: ANALYSIS_JSON_SCHEMA as Record<string, unknown> } } : {})
        },
        system: structured ? DOCUMENT_ANALYSIS_SYSTEM : `${DOCUMENT_ANALYSIS_SYSTEM}\n\nAnswer with the bundle as one JSON object and nothing else.`,
        messages: [{ role: 'user', content: `Document: ${label}\n${hint ? `${hint}\n` : ''}\n<document>\n${text}\n</document>` }]
      },
      { signal }
    )
    return stream.finalMessage()
  }

  let message
  try {
    message = await run(true)
  } catch (err) {
    // If structured output is unavailable for this account/schema, ask for plain JSON instead.
    if (err instanceof Anthropic.BadRequestError && /schema|output_config|format/i.test(err.message)) message = await run(false)
    else throw err
  }

  if (message.stop_reason === 'refusal') throw new Error('Claude declined to analyze this part of the document.')
  if (message.stop_reason === 'max_tokens')
    throw new Error('The answer for this part was too long. Split the document into smaller files and try again.')

  const raw = message.content
    .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('')
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('Claude’s answer was not valid JSON. Try again.')
  }
  const { bundle, warnings } = normalizeBundle(parsed)
  bundle.maps = []
  return {
    bundle,
    warnings,
    usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens }
  }
}
