/** Running Turn clock isolated from the transcript's render cycle. */
import { memo, useEffect, useRef, useState } from 'react'
import { TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { formatRunDuration, LIVE_RUN_CLOCK_INTERVAL_MS } from './message-chrome.ts'
import { RunningWhaleTail } from './RunningWhaleTail.tsx'
import a11yCss from './accessibility.module.css'
import css from './ChatView.module.css'

interface RunningStatusProps {
  readonly startTime: number | undefined
  /**
   * Model this Session is routed to. The progress feed is global, so a
   * generation belonging to another chat's model must not be shown here.
   */
  readonly modelId?: string | undefined
  readonly t: ChatViewSlotProps['t']
}

interface GenerationProgress {
  readonly active?: boolean
  readonly model?: string
  readonly phase?: string
  readonly promptRead?: number
  readonly promptTotal?: number
  readonly prefillTokensPerSecond?: number
  readonly generated?: number
  readonly tokPerSecond?: number
  /** Backend-observed start of token decoding, as Unix epoch milliseconds. */
  readonly decodeStartedAt?: number
}

function progressStatusUrl(): string {
  return '/__dsh-prefill'
}

function formatTokens(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString()
}

/**
 * Show live elapsed time after the current Turn's content without announcing ticks.
 * @param props - Current Turn start time and localized copy.
 * @returns the blue running indicator; mount only while the Session is running.
 */
export const RunningStatus = memo(function RunningStatus({ startTime, modelId, t }: RunningStatusProps) {
  const [now, setNow] = useState(Date.now)
  const [progress, setProgress] = useState<GenerationProgress | undefined>()
  const [progressConnection, setProgressConnection] = useState<'connecting' | 'connected' | 'unavailable'>('connecting')
  const [lastProgressAt, setLastProgressAt] = useState<number | undefined>()
  const lastProgressKey = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (startTime === undefined) return
    setNow(Date.now())
    const timer = setInterval(() => { setNow(Date.now()) }, LIVE_RUN_CLOCK_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, [startTime, modelId])
  useEffect(() => {
    if (startTime === undefined) {
      setProgress(undefined)
      return
    }
    let cancelled = false
    setProgress(undefined)
    setProgressConnection('connecting')
    setLastProgressAt(undefined)
    lastProgressKey.current = undefined
    const readProgress = async () => {
      try {
        const response = await fetch(`${progressStatusUrl()}?t=${Date.now()}`, { cache: 'no-store' })
        if (!response.ok) {
          if (!cancelled) {
            setProgress(undefined)
            setProgressConnection('unavailable')
          }
          return
        }
        const next = await response.json() as GenerationProgress
        if (!cancelled) {
          setProgressConnection('connected')
          // The feed is one global endpoint shared by every open chat, so a
          // generation must be attributed to this Session's model before it is
          // shown. An unknown model on either side stays permissive rather than
          // hiding a real local generation.
          const mine = next.active === true
            && (modelId === undefined || next.model === undefined || next.model === modelId)
          setProgress(mine ? next : undefined)
          if (mine) {
            const key = `${next.model ?? ''}:${next.phase ?? ''}:${next.promptRead ?? ''}:${next.generated ?? ''}`
            if (key !== lastProgressKey.current) {
              lastProgressKey.current = key
              setLastProgressAt(Date.now())
            }
          } else {
            lastProgressKey.current = undefined
            setLastProgressAt(undefined)
          }
        }
      } catch {
        if (!cancelled) {
          setProgress(undefined)
          setProgressConnection('unavailable')
        }
      }
    }
    void readProgress()
    const timer = setInterval(() => { void readProgress() }, 1000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [startTime, modelId])
  const turnDuration = startTime === undefined ? '' : formatRunDuration(Math.max(1000, now - startTime), t).map(part => part.text).join('')
  const decodeStartedAtMs = typeof progress?.decodeStartedAt === 'number'
    ? (progress.decodeStartedAt < 1_000_000_000_000 ? progress.decodeStartedAt * 1_000 : progress.decodeStartedAt)
    : undefined
  const decodeDuration = decodeStartedAtMs !== undefined
    ? formatRunDuration(Math.max(1000, now - decodeStartedAtMs), t).map(part => part.text).join('')
    : turnDuration
  const secondsSinceProgress = lastProgressAt === undefined ? 0 : Math.floor(Math.max(0, now - lastProgressAt) / 1000)
  const label = startTime === undefined ? t('chat.deepDiving')
    : progress?.phase === 'reading the prompt' ? t('chat.prefillingFor', { duration: turnDuration })
      : progress?.phase === 'answering' ? t('chat.answeringFor', {
        duration: decodeDuration,
        generated: typeof progress.generated === 'number' ? formatTokens(progress.generated) : '…',
        speed: typeof progress.tokPerSecond === 'number' ? progress.tokPerSecond.toFixed(1) : '…',
      })
        : progress?.phase?.startsWith('writing a tool call') ? t('chat.toolCallFor', {
          duration: decodeDuration,
          generated: typeof progress.generated === 'number' ? formatTokens(progress.generated) : '…',
          speed: typeof progress.tokPerSecond === 'number' ? progress.tokPerSecond.toFixed(1) : '…',
        })
        : t('chat.deepDivingFor', { duration: turnDuration })
  return (
    <div className={css.running} data-chat-running>
      <span className={a11yCss.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">{t('chat.deepDiving')}</span>
      <span className={css.runningDivider} aria-hidden="true" />
      <span className={css.runningContent} data-running-content>
        <RunningWhaleTail />
        <TextShimmer active className={css.runningText}>{label}</TextShimmer>
      </span>
      {progress?.phase === 'reading the prompt'
        && (typeof progress.prefillTokensPerSecond === 'number'
          || (typeof progress.promptTotal === 'number' && progress.promptTotal > 0)) && (
        <span className={css.prefillText} data-prefill-progress>
          {typeof progress.promptTotal === 'number' && progress.promptTotal > 0
            ? t('chat.prefillProgress', {
              read: typeof progress.promptRead === 'number' ? formatTokens(progress.promptRead) : '…',
              total: formatTokens(progress.promptTotal),
              speed: typeof progress.prefillTokensPerSecond === 'number'
                ? progress.prefillTokensPerSecond.toFixed(1) : '…',
            })
            : t('chat.prefillRate', {
              speed: typeof progress.prefillTokensPerSecond === 'number'
                ? progress.prefillTokensPerSecond.toFixed(1) : '…',
            })}
        </span>
      )}
      {startTime !== undefined && progressConnection === 'connecting' && (
        <span className={css.prefillText} data-progress-state>{t('chat.progressConnecting')}</span>
      )}
      {startTime !== undefined && progressConnection === 'unavailable' && (
        <span className={css.prefillText} data-progress-state>{t('chat.progressUnavailable')}</span>
      )}
      {startTime !== undefined && progressConnection === 'connected' && !progress?.active && (
        <span className={css.prefillText} data-progress-state>{t('chat.progressBetweenCalls')}</span>
      )}
      {progress?.active && secondsSinceProgress >= 30 && (
        <span className={css.prefillText} data-progress-state>
          {t('chat.progressNoChange', { seconds: String(secondsSinceProgress) })}
        </span>
      )}
    </div>
  )
})
