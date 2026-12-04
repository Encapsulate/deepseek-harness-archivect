/** Storage usage for the host's fixed volumes: served by the node half at /api/host/disk-usage. */
import { useEffect, useState } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './StorageUsageRow.module.css'

/** One volume as the host reports it. */
export interface VolumeUsage {
  id: string
  label: string
  mount: string
  total: number
  used: number
}

const REFRESH_MS = 30_000

function gib(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(0)} GB`
}

/**
 * Render the fixed-volume usage bars: OS NVMe, model NVMe, bulk 8 TB.
 * @returns the General Settings storage block.
 */
export function StorageUsageRow(_props: PropsRuntime<'settings.general.item'>) {
  const [volumes, setVolumes] = useState<VolumeUsage[]>([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    const load = async () => {
      try {
        const response = await fetch('/api/host/disk-usage', { cache: 'no-store' })
        const body = await response.json() as { mounts?: VolumeUsage[] }
        if (live) {
          setVolumes(body.mounts ?? [])
          setFailed(false)
        }
      } catch {
        if (live) setFailed(true)
      }
    }
    void load()
    const timer = setInterval(() => { void load() }, REFRESH_MS)
    return () => { live = false; clearInterval(timer) }
  }, [])

  return <div className={css.block}>
    <div className={css.title}>Storage</div>
    {failed && <div className={css.error} role="alert">Disk usage unavailable.</div>}
    {volumes.map((volume) => {
      const pct = volume.total > 0 ? Math.min(100, Math.round(volume.used / volume.total * 100)) : 0
      const tone = pct >= 95 ? css.critical : pct >= 85 ? css.warn : css.ok
      return <div className={css.volume} key={volume.id}>
        <div className={css.head}>
          <span className={css.label}>{volume.label}</span>
          <span className={css.numbers}>
            {gib(volume.used)} / {gib(volume.total)} · {pct}%
          </span>
        </div>
        <div className={css.track}>
          <div className={`${css.fill} ${tone}`} style={{ width: `${pct}%` }} />
        </div>
        <div className={css.mount}>{volume.mount}</div>
      </div>
    })}
  </div>
}
