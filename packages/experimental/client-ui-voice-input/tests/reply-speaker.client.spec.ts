// @vitest-environment jsdom
/** Spoken text carries the answer, never the thinking, and starts at the first sentence. */
import { afterEach, expect, it, vi } from 'vitest'
import { answerText, nextBoundary, watchReplies } from '../src/client/reply-speaker.ts'
import { speakable, speaker } from '../src/client/tts.ts'

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function root(html: string): Element {
  const host = document.createElement('div')
  host.innerHTML = html
  return host
}

it('drops thinking and command rows from the spoken text', () => {
  const host = root(`
    <div data-assistant="">
      <div class="body">
        <div data-variant="think"><span>Think</span><p>The user asked for a list.</p></div>
        <p>Here are the three files.</p>
        <div data-variant="others"><span>Ran: ls</span></div>
        <p>Anything else?</p>
      </div>
    </div>`)
  expect(speakable(answerText(host))).toBe('Here are the three files. Anything else?')
})

it('reads a plain reply unchanged and trims surrounding space', () => {
  const host = root('<div data-assistant="">  just the answer  </div>')
  expect(speakable(answerText(host))).toBe('just the answer')
})

it('returns an empty string when a reply is only thinking', () => {
  const host = root('<div data-assistant=""><div data-variant="think">pondering</div></div>')
  expect(answerText(host)).toBe('')
})

it('finds the end of the next sentence, or -1 when none has finished', () => {
  const text = 'First one. Second one! Third'
  expect(nextBoundary(text, 0)).toBe(11)
  expect(nextBoundary(text, 11)).toBe(23)
  expect(nextBoundary(text, 23)).toBe(-1)
})

it('voices the first sentence while the reply is still streaming', () => {
  vi.useFakeTimers()
  const speak = vi.spyOn(speaker, 'speak').mockImplementation(() => {})
  document.body.innerHTML = `
    <div data-assistant="" data-streaming="true">
      <div data-variant="think">pondering the request</div>
      <p>The first sentence is here. And a second one fol</p>
    </div>`
  const stop = watchReplies(() => true)
  vi.advanceTimersByTime(300)
  expect(speak).toHaveBeenCalledWith('The first sentence is here.')
  expect(speak).not.toHaveBeenCalledWith('pondering the request')
  stop()
})

it('voices the settled tail once and stops watching that reply', () => {
  vi.useFakeTimers()
  const speak = vi.spyOn(speaker, 'speak').mockImplementation(() => {})
  document.body.innerHTML = '<div data-assistant=""><p>Short answer</p></div>'
  const stop = watchReplies(() => true)
  vi.advanceTimersByTime(300)
  expect(speak).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1_200)
  expect(speak).toHaveBeenCalledWith('Short answer')
  vi.advanceTimersByTime(2_000)
  expect(speak).toHaveBeenCalledTimes(1)
  stop()
})
