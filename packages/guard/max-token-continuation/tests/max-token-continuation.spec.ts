import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId, type SessionEvent, type TurnEndReason } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as MaxTokenContinuation from '@deepseek-ai/dsh-max-token-continuation'
import type { Config } from '@deepseek-ai/dsh-max-token-continuation'
import { maxTokensResponse, MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

async function harness(config: Config = {}): Promise<Context> {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(MaxTokenContinuation, config)
  return ctx
}

function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise(resolve => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

function send(agent: Agent, text: string): void {
  agent.followup(createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }))
}

describe('max-token continuation', () => {
  it('continues a cut-off reply in the same turn and ends completed', async () => {
    const ctx = await harness()
    const adapter = new MockAdapter([
      maxTokensResponse('first half'),
      textResponse('second half'),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(SessionId('auto-continue'), { provider: 'mock', model: 'mock' })

    send(agent, 'go')
    await waitForIdle(ctx, agent)

    expect(adapter.requests).toHaveLength(2)
    expect(adapter.requests[1]!.messages.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: 'Continue exactly where the preceding response was cut off. Do not repeat earlier content. Complete the response.' }],
      source: {
        kind: 'max-token-continuation',
        form: 'notice',
        summary: 'Automatic continuation 1/8',
      },
    })
    const reasons = agent.session.snapshotEvents()
      .filter((event): event is SessionEvent<'turn/end'> => event.type === 'turn/end')
      .map(event => event.data.reason)
    expect(reasons).toEqual<TurnEndReason[]>([{ kind: 'completed' }])
  })

  it('stops after the configured cap and preserves max-tokens as the fallback reason', async () => {
    const ctx = await harness({ maxContinuations: 2 })
    const adapter = new MockAdapter([
      maxTokensResponse('part one'),
      maxTokensResponse('part two'),
      maxTokensResponse('part three'),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(SessionId('capped'), { provider: 'mock', model: 'mock' })

    send(agent, 'go')
    await waitForIdle(ctx, agent)

    expect(adapter.requests).toHaveLength(3)
    const continuations = agent.session.snapshotEvents()
      .filter((event): event is SessionEvent<'user/message'> => (
        event.type === 'user/message' && event.data.source.kind === 'max-token-continuation'
      ))
    expect(continuations.map(event => event.data.source)).toEqual([
      { kind: 'max-token-continuation', form: 'notice', summary: 'Automatic continuation 1/2' },
      { kind: 'max-token-continuation', form: 'notice', summary: 'Automatic continuation 2/2' },
    ])
    const turnEnd = agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')
    expect(turnEnd?.type === 'turn/end' && turnEnd.data.reason).toEqual({ kind: 'max-tokens' })
  })

  it('does not steer after a normal completion', async () => {
    const ctx = await harness()
    const adapter = new MockAdapter([textResponse('done')])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(SessionId('normal'), { provider: 'mock', model: 'mock' })

    send(agent, 'go')
    await waitForIdle(ctx, agent)

    expect(adapter.requests).toHaveLength(1)
    expect(agent.session.snapshotEvents().some(event => (
      event.type === 'user/message' && event.data.source.kind === 'max-token-continuation'
    ))).toBe(false)
  })

  it('rejects invalid caps and blank instructions at load time', async () => {
    await expect(harness({ maxContinuations: 0 })).rejects.toThrow('must be an integer >= 1')
    await expect(harness({ instruction: '   ' })).rejects.toThrow('must not be empty')
  })
})
