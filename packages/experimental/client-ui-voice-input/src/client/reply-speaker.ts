/** Speak assistant replies as they arrive, without coupling to the Chat view internals. */
import { speakable, speaker } from './tts.ts'

/** Attribute the Chat view puts on every assistant message root. */
const ASSISTANT = '[data-assistant]'
const STREAMING = '[data-streaming]'
/** Rows inside a reply that are not the answer: thinking and command cards. */
const NON_SPEECH = '[data-variant="think"], [data-variant="others"]'
const POLL_MS = 250
const SETTLE_MS = 600
/** Shortest sentence fragment worth a separate clip. */
const MIN_CHUNK = 12
/** Sentence end, clause break, or line break: short clips start audio sooner. */
const BOUNDARY = /[.!?…]["')\]]*\s+|[,;:]\s+|\n+/g

/** Last rendered assistant root; NodeList.item() has no negative index. */
const lastAssistant = (): Element | null => [...document.querySelectorAll(ASSISTANT)].at(-1) ?? null

/**
 * Answer text only: drop thinking and command rows from a throwaway clone so
 * the reader hears the reply, not the chain of thought.
 * @param root - assistant message root.
 * @returns the speakable text.
 */
export function answerText(root: Element): string {
  const copy = root.cloneNode(true) as Element
  for (const row of copy.querySelectorAll(NON_SPEECH)) row.remove()
  return copy.textContent?.trim() ?? ''
}

/**
 * End offset of the first sentence at or after `from`.
 * @param text - full answer text so far.
 * @param from - already-spoken length.
 * @returns the offset after the boundary, or -1 when no sentence has ended.
 */
export function nextBoundary(text: string, from: number): number {
  BOUNDARY.lastIndex = from
  const match = BOUNDARY.exec(text)
  return match === null ? -1 : match.index + match[0].length
}

/**
 * Watch the conversation and voice each reply as it streams, sentence by
 * sentence, so playback starts with the first sentence instead of the end of
 * the message. History present at mount stays silent.
 * @param isEnabled - read the current mute state at the moment a clip is due.
 * @returns disposer.
 */
export function watchReplies(isEnabled: () => boolean): () => void {
  let current: Element | null = lastAssistant()
  let spokenLength = 0
  let done = false
  let text = ''
  let stableSince = 0

  const emit = (chunk: string): void => {
    const clean = speakable(chunk)
    if (clean !== '' && isEnabled()) speaker.speak(clean)
  }

  const tick = (): void => {
    const last = lastAssistant()
    if (last === null) return
    // A Session switch replaces every rendered message: re-baseline so loaded
    // history is not read aloud.
    if (current !== null && !current.isConnected) { current = last; spokenLength = 0; done = false; text = ''; return }
    if (last !== current) { current = last; spokenLength = 0; done = false; text = ''; stableSince = 0 }
    if (current === null || done) return
    const next = answerText(current)
    if (next === '') return
    // Speak every sentence that has finished since the last poll.
    let boundary = nextBoundary(next, spokenLength)
    while (boundary !== -1 && boundary - spokenLength >= MIN_CHUNK) {
      emit(next.slice(spokenLength, boundary))
      spokenLength = boundary
      boundary = nextBoundary(next, spokenLength)
    }
    if (current.querySelector(STREAMING) !== null) { stableSince = 0; return }
    // Settled: hold until the text stops changing, then voice the tail.
    if (next !== text) { text = next; stableSince = performance.now(); return }
    if (performance.now() - stableSince < SETTLE_MS) return
    emit(next.slice(spokenLength))
    spokenLength = next.length
    done = true
  }

  const timer = setInterval(tick, POLL_MS)
  return () => { clearInterval(timer) }
}
