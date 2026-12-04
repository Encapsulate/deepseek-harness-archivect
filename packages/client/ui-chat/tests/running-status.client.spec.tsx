// @vitest-environment jsdom

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { RunningStatus } from '../src/client/chat/RunningStatus.tsx'
import { zh } from '../src/client/locale.ts'

const t = makeTranslate(zh, commonZh)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(5_000)
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ active: false }),
  })))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function statusHarness(startTime?: number) {
  const view = render(<RunningStatus startTime={startTime} t={t} />)
  return {
    ...view,
    content: () => view.container.querySelector('[data-running-content]'),
    set: (nextStartTime?: number) => { view.rerender(<RunningStatus startTime={nextStartTime} t={t} />) },
  }
}

describe('RunningStatus', () => {
  it('waits for an open Turn start before allocating its clock', () => {
    const view = statusHarness()
    expect(view.content()?.textContent).toBe('深度求索中')
    expect(vi.getTimerCount()).toBe(0)
    view.set(1_000)
    expect(view.content()?.textContent).toMatch(/^深度求索中，用时 \d+秒 ···$/)
    expect(view.content()?.querySelectorAll('[data-shimmer="true"]')).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(2)
    view.set()
    expect(view.content()?.textContent).toBe('深度求索中')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the indicator mounted while a continuous run moves to the next Turn', () => {
    const view = statusHarness(1_000)
    const content = view.content()
    const status = view.getByRole('status')
    const initialText = content?.textContent
    act(() => { vi.advanceTimersByTime(2_000) })
    expect(content?.textContent).toMatch(/^深度求索中，用时 \d+秒 ···$/)
    expect(content?.textContent).not.toBe(initialText)
    view.set(7_000)
    expect(view.content()).toBe(content)
    expect(content?.textContent).toMatch(/^深度求索中，用时 \d+秒 ···$/)
    expect(vi.getTimerCount()).toBe(2)
    const nextTurnText = content?.textContent
    act(() => { vi.advanceTimersByTime(2_000) })
    expect(content?.textContent).toMatch(/^深度求索中，用时 \d+秒 ···$/)
    expect(content?.textContent).not.toBe(nextTurnText)
    expect(view.getByRole('status')).toBe(status)
    expect(status.textContent).toBe('深度求索中')
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the duration nonnegative when the start is ahead of the local clock', () => {
    const view = statusHarness(6_000)
    expect(view.content()?.textContent).toMatch(/^深度求索中，用时 \d+秒 ···$/)
    expect(view.content()?.textContent).not.toContain('-')
    act(() => { vi.advanceTimersByTime(3_000) })
    expect(view.content()?.textContent).toMatch(/^深度求索中，用时 \d+秒 ···$/)
    expect(view.content()?.textContent).not.toContain('-')
  })

  it('shows route progress and falls back cleanly when the status route is idle', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({
        active: true,
        phase: 'reading the prompt',
        promptRead: 2_048,
        prefillTokensPerSecond: 1_137,
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        active: true,
        phase: 'answering',
        generated: 84,
        tokPerSecond: 42.6,
        decodeStartedAt: 3,
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        active: true,
        phase: 'writing a tool call: ask_user_question',
        generated: 126,
        tokPerSecond: 38.2,
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ active: false })))
    const view = statusHarness(1_000)
    await act(async () => {})
    expect(view.container.querySelector('[data-prefill-progress]')?.textContent)
      .toBe('预填充速度 1137.0 tok/s')
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(view.container.querySelector('[data-chat-running]')?.textContent)
      .toContain('引擎解码 42.6 tok/s · 84 tok · 解码用时 3秒')
    expect(view.container.textContent).not.toContain('正在连接预填充状态')
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(view.container.querySelector('[data-running-content]')?.textContent)
      .toContain('正在编写工具调用，用时 6秒 · 126 tok · 38.2 tok/s')
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(view.container.querySelector('[data-chat-running]')?.textContent)
      .toContain('深度求索中，用时 7秒')
    expect(view.container.querySelector('[data-progress-state]')?.textContent)
      .toContain('模型空闲')
  })

  it('shows a connection error and recovers when the status route responds', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ active: true, phase: 'reading the prompt', promptRead: 128, promptTotal: 256 })))
    const view = statusHarness(1_000)
    await act(async () => {})
    expect(view.container.querySelector('[data-progress-state]')?.textContent).toContain('无法获取模型进度')
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(view.container.querySelector('[data-prefill-progress]')?.textContent).toContain('128 / 256')
    expect(view.container.querySelector('[data-progress-state]')).toBeNull()
  })

  it('shows elapsed time without token movement and clears it when prefill advances', async () => {
    const fetchMock = vi.mocked(fetch)
    const status = (read: number) => new Response(JSON.stringify({
      active: true, model: 'coder', phase: 'reading the prompt', promptRead: read, promptTotal: 512,
    }))
    fetchMock.mockResolvedValueOnce(status(128))
      .mockImplementation(async () => status(128))
    const view = statusHarness(1_000)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(view.container.querySelector('[data-progress-state]')?.textContent).toContain('30 秒没有新的 token 进度')
    fetchMock.mockImplementation(async () => status(256))
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(view.container.querySelector('[data-progress-state]')).toBeNull()
    expect(view.container.querySelector('[data-prefill-progress]')?.textContent).toContain('256 / 512')
  })

})
