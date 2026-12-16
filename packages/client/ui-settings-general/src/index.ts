/** Welcome acknowledgement stored in the plugin configuration, plus the fixed-volume usage route. */
import { statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-host-webserver'

import type { Volatile, Context } from '@deepseek-ai/cordis'

import z from '@deepseek-ai/schemastery'

/** Runtime preferences projected to the browser. */
export interface Config {
  /** Last acknowledged welcome notice version. */
  welcomeNoticeVersion: Volatile<string | undefined>
}

/** Live welcome preference. */
export const Config = z.object({
  welcomeNoticeVersion: z.string().volatile(),
})

/** Services the storage route needs; absent in non-web hosts. */
export const inject = ['webServer']

/** The host's fixed volumes, in sidebar order. */
const VOLUMES = [
  { id: 'nvme-os', label: 'NVMe1 · OS', mount: '/' },
  { id: 'nvme-models', label: 'NVMe2 · models', mount: '/mnt/ai-models' },
  { id: 'bulk', label: '8 TB · bulk', mount: join(homedir(), '8TDB') },
]

/** Read used/total bytes for one mount; an absent mount reports zeros. */
async function volumeUsage(volume: (typeof VOLUMES)[number]) {
  try {
    const stats = await statfs(volume.mount)
    const total = stats.blocks * stats.bsize
    const free = stats.bavail * stats.bsize
    return { ...volume, total, used: total - free }
  } catch {
    return { ...volume, total: 0, used: 0 }
  }
}

/** The browser consumes the configuration form projection.
 * @param ctx Plugin context used for optional settings presentation.
 */
export function apply(ctx: Context): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
  ctx.inject(['webServer'], (child) => {
    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: '/api/host/disk-usage',
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405).end()
          return
        }
        const mounts = await Promise.all(VOLUMES.map(volumeUsage))
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ mounts }))
      },
    }))
  })
}
