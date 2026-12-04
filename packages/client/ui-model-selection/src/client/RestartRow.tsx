/**
 * Restart control living inside the model menu's runtime-settings pane.
 *
 * The composer activity slot is single-occupant and the microphone owns it, so
 * the restart action moved here. The row probes the host route on mount and
 * renders nothing when the harness-restart plugin is not loaded, so a profile
 * without it sees no dead control.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './ModelSelect.module.css'

const ROUTE = '/api/harness-restart'

type Phase = 'probing' | 'idle' | 'arming' | 'waiting' | 'failed'

const wait = async (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })

/**
 * Poll the status route until the restarted server answers, then reload.
 * @param alive - cancellation probe for unmounted components.
 */
async function reloadWhenBack(alive: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 180; attempt += 1) {
    await wait(1000)
    if (!alive()) return
    try {
      const response = await fetch(ROUTE, { cache: 'no-store' })
      if (response.ok) {
        window.location.reload()
        return
      }
    } catch {
      // The server is down; keep waiting.
    }
  }
}

/**
 * Render the restart row.
 * @param props.t - the model namespace translator from the owner's locale seat.
 * @returns the row, or nothing while probing or when the route is absent.
 */
export function RestartRow({ t }: Pick<PropsLocale<'model'>, 't'>): React.JSX.Element | null {
  const [phase, setPhase] = useState<Phase>('probing')
  const [unit, setUnit] = useState('')
  const [note, setNote] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    void (async () => {
      try {
        const response = await fetch(ROUTE, { cache: 'no-store' })
        if (!mounted.current) return
        if (!response.ok) {
          setPhase('failed')
          return
        }
        const body = await response.json() as { unit?: string }
        if (!mounted.current) return
        setUnit(body.unit ?? '')
        setPhase('idle')
      } catch {
        if (mounted.current) setPhase('failed')
      }
    })()
    return () => { mounted.current = false }
  }, [])

  const restart = useCallback(async () => {
    if (phase !== 'idle') return
    setPhase('arming')
    setNote('')
    try {
      const response = await fetch(`${ROUTE}/restart`, { method: 'POST' })
      if (!response.ok) throw new Error(((await response.json()) as { error?: string }).error ?? 'restart rejected')
      setPhase('waiting')
      await reloadWhenBack(() => mounted.current)
    } catch (error) {
      setPhase('idle')
      setNote((error as Error).message)
    }
  }, [phase])

  if (phase === 'probing' || phase === 'failed') return null

  const busy = phase !== 'idle'
  const label = phase === 'idle'
    ? t('settings.restart')
    : phase === 'arming' ? t('settings.restartArming') : t('settings.restartWaiting')

  return (
    <>
      <button
        type="button"
        role="menuitem"
        className={css.settingAction}
        onClick={() => { void restart() }}
        disabled={busy}
        title={note || t('settings.restartHint')}
      >
        <span className={css.settingActionLabel}>{label}</span>
        <span className={css.cellValue}>{busy ? '⟳' : unit}</span>
      </button>
      {note !== '' && <div className={css.settingsNote}>{note}</div>}
    </>
  )
}
