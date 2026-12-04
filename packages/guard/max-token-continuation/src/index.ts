/**
 * Bounded automatic continuation for assistant replies stopped by an output-
 * token ceiling. The guard observes the live attempt finish, then steers a
 * model-facing continuation notice before the current turn closes.
 * @module @deepseek-ai/dsh-max-token-continuation
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextFormed, MessageSource } from '@deepseek-ai/dsh-llm'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'max-token-continuation': { kind: 'max-token-continuation' } & ContextFormed
  }
}

export const name = 'max-token-continuation'

/** Configuration for bounded same-turn output continuation. */
export interface Config {
  /** Maximum automatic continuation requests within one turn (default 8). */
  maxContinuations?: number
  /** Instruction sent after a max-token finish. */
  instruction?: string
}

export const Config: z<Config> = z.object({
  maxContinuations: z.number().default(8),
  instruction: z.string().default(
    'Continue exactly where the preceding response was cut off. Do not repeat earlier content. Complete the response.',
  ),
})

interface AttemptState {
  turn: number
  maxTokens: boolean
}

interface TurnState {
  turn: number
  continuations: number
}

/** Install the bounded continuation listeners. */
export function apply(ctx: Context, config: Config): void {
  const maxContinuations = config.maxContinuations as number
  const instruction = config.instruction as string
  if (!Number.isInteger(maxContinuations) || maxContinuations < 1) {
    throw new Error(`max-token-continuation: invalid maxContinuations ${maxContinuations} — must be an integer >= 1`)
  }
  if (instruction.trim().length === 0) {
    throw new Error('max-token-continuation: `instruction` must not be empty')
  }

  const attempts = new WeakMap<Agent, AttemptState>()
  const turns = new WeakMap<Agent, TurnState>()

  ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    if (frame.type === 'start') {
      attempts.set(agent, { turn: frame.turn, maxTokens: false })
      return
    }
    const attempt = attempts.get(agent)
    if (attempt === undefined) return
    if (frame.type === 'chunk' && frame.chunk.type === 'finish') {
      attempt.maxTokens = frame.chunk.reason.kind === 'max-tokens'
      return
    }
    if (frame.type === 'end' && frame.outcome.kind === 'abandoned') {
      attempt.maxTokens = false
    }
  })

  ctx.on('agent/turn-stopping', ({ agent, turn }) => {
    const attempt = attempts.get(agent)
    if (attempt === undefined || attempt.turn !== turn || !attempt.maxTokens) return

    const previous = turns.get(agent)
    const continuations = previous?.turn === turn ? previous.continuations : 0
    if (continuations >= maxContinuations) return

    const next = continuations + 1
    turns.set(agent, { turn, continuations: next })
    const source: MessageSource = {
      kind: 'max-token-continuation',
      form: 'notice',
      summary: `Automatic continuation ${next}/${maxContinuations}`,
    }
    agent.steer(createUserMessage({
      content: [{ type: 'text', text: instruction }],
      source,
    }))
  })

  ctx.on('agent/disposed', ({ agent }) => {
    attempts.delete(agent)
    turns.delete(agent)
  })
}
