/** General Settings control restarting the Host process out of band. */
import { useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './RestartHostRow.module.css'

/** Host restart trigger supplied by the settings owner. */
export interface RestartHostRowInjected {
  restart(): Promise<void>
}

/**
 * Render the Host restart row: one button plus the outcome of the last attempt.
 * @param props - restart trigger and localized copy.
 * @returns the General Settings row.
 */
export function RestartHostRow({ restart, t }:
  PropsRuntime<'settings.general.item'> & PropsLocale<'settings'> & InjectFace<RestartHostRowInjected>) {
  const [phase, setPhase] = useState<'idle' | 'restarting' | 'failed'>('idle')
  const busy = phase === 'restarting'
  return <div className={css.row}>
    <div>
      <div className={css.title}>{t('restartHost.title')}</div>
      <div className={css.description}>
        {phase === 'restarting' ? t('restartHost.restarting') : t('restartHost.description')}
      </div>
      {phase === 'failed' && <div className={css.error} role="alert">{t('restartHost.error')}</div>}
    </div>
    <button type="button" className={css.button} disabled={busy}
      onClick={() => {
        setPhase('restarting')
        void restart().catch(() => { setPhase('failed') })
      }}>
      {busy ? t('restartHost.busy') : t('restartHost.action')}
    </button>
  </div>
}
