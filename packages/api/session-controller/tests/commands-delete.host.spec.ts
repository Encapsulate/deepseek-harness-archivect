import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionHeader } from '@deepseek-ai/dsh-session'
import { describe, expect, it, vi } from 'vitest'
import { ApiSessionAgentController } from '../src/agent.ts'
import { SessionCommandController } from '../src/commands.ts'
import { installSessionReadTestServices, testSessionPersistence } from './test-remote.ts'

const SESSION = SessionId('delete-target')

function header(id: SessionId = SESSION): SessionHeader {
  return { version: 4, id, createdAt: 1, cwd: '/workspace', isSeeded: false }
}

/** Registry double recording the three cleanups deletion must perform. */
function fakeRegistry(accounted: readonly SessionId[] = [SESSION]) {
  const detach = vi.fn(() => Promise.resolve())
  const unarchive = vi.fn(() => Promise.resolve())
  const unpin = vi.fn(() => Promise.resolve())
  return {
    registry: {
      list: () => [{ sessionIds: accounted, detachSession: detach }],
      unarchiveSession: unarchive,
      unpinSession: unpin,
    },
    detach,
    unarchive,
    unpin,
  }
}

function agentController(overrides: object = {}): ApiSessionAgentController {
  return { disposeAgent: () => Promise.resolve(false), ...overrides } as unknown as ApiSessionAgentController
}

async function context(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(AgentRegistry)
  installSessionReadTestServices(ctx)
  ctx.provide('agentDefaultModel', {
    currentSelection: () => ({ provider: 'fixture', model: 'fixture-model' }),
    saveSelection: () => Promise.resolve(),
  } as never)
  return ctx
}

describe('Session deletion', () => {
  it('removes a cold session, its accounting, and its archive and pin entries', async () => {
    const ctx = await context()
    const stored = header()
    const removed = vi.fn(() => Promise.resolve(true))
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list: () => Promise.resolve([stored]),
      delete: removed,
    }) as never)
    const fake = fakeRegistry()
    ctx.provide('workspaceRegistry', fake.registry as never)
    const events = vi.fn()
    ctx.on('api-session/removed', events)
    const controller = new SessionCommandController(ctx, agentController(), '/default')

    await expect(controller.delete({ sessionId: SESSION })).resolves.toEqual({ deleted: true })

    expect(removed).toHaveBeenCalledWith(SESSION)
    expect(fake.detach).toHaveBeenCalledWith(SESSION)
    expect(fake.unarchive).toHaveBeenCalledWith(SESSION)
    expect(fake.unpin).toHaveBeenCalledWith(SESSION)
    expect(events).toHaveBeenCalledWith(SESSION)
  })

  it('refuses an unknown session with session/not-found', async () => {
    const ctx = await context()
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, { list: () => Promise.resolve([]) }) as never)
    const controller = new SessionCommandController(ctx, agentController(), '/default')

    await expect(controller.delete({ sessionId: SESSION }))
      .rejects.toMatchObject({ code: 'session/not-found' })
  })

  it('stops an owned live agent before removing the log', async () => {
    const ctx = await context()
    const order: string[] = []
    // Manual prepare/enter keeps the detach disposer the agent factory would own.
    const session = ctx.sessions.prepare(SESSION, { meta: header() })
    const detach = ctx.sessions.enter(session)
    ctx.sessions.announce(session)
    const agent = { id: SESSION, session, status: 'running', ctx } as Agent
    await ctx.agents.register(agent)
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list: () => Promise.resolve([header()]),
      delete: () => {
        order.push('delete')
        return Promise.resolve(true)
      },
    }) as never)
    const disposeAgent = vi.fn(async () => {
      order.push('dispose')
      detach()
      return true
    })
    const controller = new SessionCommandController(ctx, agentController({ disposeAgent }), '/default')

    await controller.delete({ sessionId: SESSION })

    expect(disposeAgent).toHaveBeenCalledWith(SESSION)
    expect(order).toEqual(['dispose', 'delete'])
  })

  it('refuses a session that stays live after its agent was released', async () => {
    const ctx = await context()
    const session = ctx.sessions.create(SESSION, { meta: header() })
    await ctx.agents.register({ id: SESSION, session, status: 'running', ctx } as Agent)
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list: () => Promise.resolve([header()]),
    }) as never)
    const controller = new SessionCommandController(ctx, agentController(), '/default')

    await expect(controller.delete({ sessionId: SESSION }))
      .rejects.toMatchObject({ code: 'session/active' })
  })

  it('deletes without a Workspace service', async () => {
    const ctx = await context()
    const removed = vi.fn(() => Promise.resolve(true))
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list: () => Promise.resolve([header()]),
      delete: removed,
    }) as never)
    const controller = new SessionCommandController(ctx, agentController(), '/default')

    await expect(controller.delete({ sessionId: SESSION })).resolves.toEqual({ deleted: true })
    expect(removed).toHaveBeenCalledOnce()
  })
})
