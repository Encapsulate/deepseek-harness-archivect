/**
 * @deepseek-ai/dsh-experimental-harness-restart — restart the local Web server
 * from inside the page.
 *
 * The page is served by the process being restarted, so a plain in-page
 * `systemctl restart` would cut the reply. The route schedules the restart one
 * second out through a transient systemd timer, answers `202` immediately, and
 * the browser control polls `/api/harness-restart` until the server is back.
 * The visible control lives in ui-model-selection's model-menu settings pane
 * (`RestartRow`): `conversation.input.activity` is single-occupant and the
 * microphone owns it. This package owns only the route and its arming logic.
 * @module @deepseek-ai/dsh-experimental-harness-restart
 */

import { execFile } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'

/** Stable Cordis plugin name. */
export const name = 'harness-restart'

/** The Web server service must exist before the route is claimed. */
export const inject = ['webServer']

/** Route prefix owned by this plugin. */
export const ROUTE = '/api/harness-restart'

/** Settings for the restart route. */
export interface Config {
  /** systemd user unit that serves this page. */
  unit: string
  /** Delay before the restart fires, in seconds. */
  delaySeconds: number
}

const reply = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

const unitState = (unit: string): Promise<string> => new Promise((resolve) => {
  execFile('systemctl', ['--user', 'is-active', unit], { timeout: 4000 }, (error, stdout) => {
    resolve(error ? 'inactive' : stdout.trim() || 'unknown')
  })
})

/**
 * Arm a one-shot timer that restarts the unit after this reply is on the wire.
 * `systemd-run` outlives the caller, so the restart cannot be cancelled by the
 * very shutdown it starts.
 * @param config - owning unit and delay.
 */
const scheduleRestart = (config: Config): Promise<void> => new Promise((resolve, reject) => {
  execFile('systemd-run', [
    '--user', '--collect', `--on-active=${config.delaySeconds}`,
    `--unit=harness-restart-${Date.now()}`, '--quiet',
    'systemctl', '--user', 'restart', config.unit,
  ], { timeout: 8000 }, (error) => {
    if (error) reject(error)
    else resolve()
  })
})

/**
 * Claim the restart route.
 * @param ctx - Host runtime with the Web server service.
 * @param config - owning unit and delay.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE,
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      const suffix = (req.url ?? ROUTE).slice(ROUTE.length).split('?')[0] ?? ''
      if (suffix === '/restart' && req.method === 'POST') {
        try {
          await scheduleRestart(config)
          reply(res, 202, { ok: true, unit: config.unit, in: config.delaySeconds })
        } catch (error) {
          reply(res, 500, { ok: false, error: (error as Error).message })
        }
        return
      }
      if (suffix === '' || suffix === '/status') {
        reply(res, 200, { ok: true, unit: config.unit, state: await unitState(config.unit) })
        return
      }
      reply(res, 404, { ok: false, error: 'unknown route' })
    },
  }))
}
