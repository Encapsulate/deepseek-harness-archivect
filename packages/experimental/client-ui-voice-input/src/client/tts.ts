/** Voice-mode preferences and local speech playback for assistant replies. */

/** Persisted voice-mode switches. */
export interface VoicePrefs {
  /** Live voice chat: speak replies, send at once, and reopen the microphone. */
  live: boolean
  /** Microphone sensitivity, 0 (least) to 100 (most). */
  sensitivity: number
}

const PREFS_KEY = 'dsh.voice.prefs.v3'
// Replies stay silent until live voice is switched on.
const DEFAULTS: VoicePrefs = { live: false, sensitivity: 55 }

/**
 * Read voice preferences, falling back to defaults for absent or broken storage.
 * @returns complete preferences.
 */
export function readPrefs(): VoicePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw === null) return { ...DEFAULTS }
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULTS }
    const value = parsed as Partial<VoicePrefs>
    return {
      live: typeof value.live === 'boolean' ? value.live : DEFAULTS.live,
      sensitivity: typeof value.sensitivity === 'number' ? Math.min(100, Math.max(0, value.sensitivity)) : DEFAULTS.sensitivity,
    }
  } catch { return { ...DEFAULTS } }
}

/**
 * Persist voice preferences.
 * @param prefs - complete preferences.
 */
export function writePrefs(prefs: VoicePrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* private mode */ }
}

/** Same-origin synthesis endpoint served by the Host proxy. */
const ENDPOINT = 'api/voice-tts/speak'
/** Same-origin warm-up endpoint: pays the first-synthesis cost before it is heard. */
const WARM = 'api/voice-tts/warm'

/** Sequential local playback with cancellation, shared by every reply. */
class ReplySpeaker {
  private audio: HTMLAudioElement | undefined
  private url: string | undefined
  private abort: AbortController | undefined
  private readonly queue: string[] = []
  private busy = false
  private warmed = false
  private ahead: { text: string, blob: Promise<Blob> } | undefined
  private readonly listeners = new Set<(speaking: boolean) => void>()

  /** Whether audio is queued or playing. */
  get speaking(): boolean { return this.busy }

  /**
   * Observe speaking transitions.
   * @param listener - receives the new state.
   * @returns unsubscribe.
   */
  onChange(listener: (speaking: boolean) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit(): void { for (const listener of this.listeners) listener(this.busy) }

  /**
   * Queue one reply for playback.
   * @param text - plain text to speak.
   */
  speak(text: string): void {
    const trimmed = text.trim()
    if (trimmed === '') return
    this.warm()
    this.queue.push(trimmed)
    if (!this.busy) void this.drain()
  }

  /** Load the speech model once per page, off the critical path of the first clip. */
  private warm(): void {
    if (this.warmed) return
    this.warmed = true
    void fetch(WARM, { method: 'POST' }).catch(() => { /* warm-up is best effort */ })
  }

  /** Drop the queue and stop the current clip. */
  stop(): void {
    this.queue.length = 0
    this.ahead = undefined
    this.abort?.abort()
    this.abort = undefined
    this.audio?.pause()
    this.teardown()
    if (this.busy) { this.busy = false; this.emit() }
  }

  private teardown(): void {
    if (this.url !== undefined) { URL.revokeObjectURL(this.url); this.url = undefined }
    this.audio = undefined
  }

  private async drain(): Promise<void> {
    this.busy = true
    this.emit()
    while (this.queue.length > 0) {
      const next = this.queue.shift()
      if (next === undefined) break
      const blob = this.synth(next)
      // Synthesize the clip after this one while this one plays, so gaps
      // between sentences collapse to playback time.
      const following = this.queue[0]
      if (following !== undefined) this.ahead = { text: following, blob: this.synth(following) }
      try { await this.play(blob) } catch { /* a failed clip must not stall the queue */ }
      if (this.ahead?.text === this.queue[0]) { /* keep the primed clip */ } else this.ahead = undefined
    }
    this.busy = false
    this.emit()
  }

  private synth(text: string): Promise<Blob> {
    if (this.ahead?.text === text) {
      const primed = this.ahead.blob
      this.ahead = undefined
      return primed
    }
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      ...this.abort === undefined ? {} : { signal: this.abort.signal },
    }).then(async response => {
      if (!response.ok) throw new Error(`speech HTTP ${response.status}`)
      return response.blob()
    })
  }

  private async play(blobPromise: Promise<Blob>): Promise<void> {
    const abort = new AbortController()
    this.abort = abort
    const blob = await blobPromise
    if (abort.signal.aborted) return
    const url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    this.url = url
    this.audio = audio
    await new Promise<void>((resolve, reject) => {
      audio.onended = () => { resolve() }
      audio.onerror = () => { reject(new Error('playback failed')) }
      abort.signal.addEventListener('abort', () => { resolve() }, { once: true })
      void audio.play().catch(reject)
    })
    this.teardown()
  }
}

/** One shared speaker for the whole page. */
export const speaker = new ReplySpeaker()

/**
 * Strip Markdown down to speakable prose.
 * @param text - rendered message text.
 * @returns plain sentences.
 */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' code block ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_#>|~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
