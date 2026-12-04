/**
 * @deepseek-ai/dsh-experimental-host-voice-tts — same-origin bridge from the
 * Web server to the owner's local live-voice service.
 *
 * The browser page is served over HTTPS by a LAN proxy, so fetching a plain
 * HTTP loopback service directly would be mixed content. This route keeps
 * synthesis on the page origin and turns the service's base64 PCM reply into a
 * WAV body the browser can play.
 * @module @deepseek-ai/dsh-experimental-host-voice-tts
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'

/** Stable Cordis plugin name. */
export const name = 'host-voice-tts'

/** The web server service must exist before the route is claimed. */
export const inject = ['webServer']

/** Local live-voice service settings. */
export interface Config {
  /** Loopback port of the live-voice service. */
  port: number
  /** Longest accepted synthesis request body in bytes. */
  maxRequestBytes: number
  /** Deadline for one synthesis request. */
  timeoutMs: number
}

/** Route prefix owned by this plugin. */
export const ROUTE = '/api/voice-tts'

const MAX_TEXT_LENGTH = 4000

const readBody = async (req: IncomingMessage, limit: number): Promise<string> => {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const reply = (res: ServerResponse, status: number, body: string): void => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

/**
 * Wrap mono PCM16 samples in a WAV container.
 * @param pcm - little-endian 16-bit mono samples.
 * @param sampleRate - samples per second.
 * @returns complete WAV bytes.
 */
export function wavContainer(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

/**
 * Synthesize one reply through the live-voice service.
 * @param res - browser response.
 * @param text - speakable text.
 * @param config - validated {@link Config}.
 */
async function speak(res: ServerResponse, text: string, config: Config): Promise<void> {
  let response: Response
  try {
    response = await fetch(`http://127.0.0.1:${config.port}/api/synthesize`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(config.timeoutMs),
    })
  } catch {
    reply(res, 503, JSON.stringify({ error: 'voice service unreachable' }))
    return
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    reply(res, response.status, JSON.stringify({ error: detail || `voice HTTP ${response.status}` }))
    return
  }
  const payload = await response.json() as { data?: unknown; sample_rate?: unknown }
  if (typeof payload.data !== 'string') {
    reply(res, 502, JSON.stringify({ error: 'voice reply had no audio' }))
    return
  }
  const rate = typeof payload.sample_rate === 'number' && payload.sample_rate > 3999 ? payload.sample_rate : 24000
  res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store' })
  res.end(wavContainer(Buffer.from(payload.data, 'base64'), rate))
}

/**
 * Forward one GET to the live-voice service.
 * @param res - browser response.
 * @param path - upstream path.
 * @param config - validated {@link Config}.
 */
async function passthrough(res: ServerResponse, path: string, config: Config): Promise<void> {
  try {
    const response = await fetch(`http://127.0.0.1:${config.port}${path}`, { signal: AbortSignal.timeout(30_000) })
    const body = await response.text()
    reply(res, response.ok ? 200 : response.status, body)
  } catch {
    reply(res, 503, JSON.stringify({ error: 'voice service unreachable' }))
  }
}

/**
 * Claim the bridge route.
 * @param ctx - plugin context carrying the web server service.
 * @param config - validated {@link Config}.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE,
    handler: async (req, res) => {
      const suffix = (req.url ?? ROUTE).slice(ROUTE.length).split('?')[0] ?? ''
      if (suffix === '/health' || suffix === '') {
        await passthrough(res, '/api/health', config)
        return
      }
      if (suffix === '/warm') {
        await passthrough(res, '/api/warm', config)
        return
      }
      if (suffix === '/speak' && req.method === 'POST') {
        let text = ''
        try {
          const parsed: unknown = JSON.parse(await readBody(req, config.maxRequestBytes))
          if (typeof parsed !== 'object' || parsed === null) throw new Error('body must be an object')
          const candidate = (parsed as { text?: unknown }).text
          if (typeof candidate !== 'string' || candidate.trim() === '') throw new Error('text is required')
          text = candidate.slice(0, MAX_TEXT_LENGTH)
        } catch (error) {
          reply(res, 422, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
          return
        }
        await speak(res, text, config)
        return
      }
      reply(res, 404, JSON.stringify({ error: 'unknown voice route' }))
    },
  }), 'host-voice-tts: bridge route')
}
