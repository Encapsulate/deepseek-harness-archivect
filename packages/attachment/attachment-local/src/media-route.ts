/**
 * HTTP serving for durable attachments, so large media can be streamed instead of inlined.
 *
 * A request body carrying base64 media costs ~1.33x the file size in JSON text held entirely in
 * the Node heap, then decoded again by the engine: a multi-gigabyte recording exhausts V8 long
 * before inference reads it. This route hands the engine a URL and lets it fetch progressively with
 * ranged GETs, which is what makes multi-gigabyte input possible at all.
 *
 * The path is content-addressed (sha256), never caller-supplied, so there is no traversal surface:
 * a request can only name a digest the store already wrote.
 */

import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { MEDIA_ROUTE_PREFIX } from '@deepseek-ai/dsh-attachment'

export { MEDIA_ROUTE_PREFIX }

/** One resolved object to serve. */
export interface MediaObjectSource {
  /** Absolute path of the stored object. */
  path: string
  /** Declared container or raster type, used as the response Content-Type. */
  mediaType: string
}

/** Store id form: `sha256:` followed by the content digest. Mirrors store.ts's ID_PATTERN. */
const OBJECT_ID_PATTERN = /^sha256:([a-f0-9]{64})$/

/**
 * Parse `/attachments/objects/sha256:<digest>` into the bare digest.
 * @param pathname - request pathname.
 * @returns the digest, or undefined when the path is not exactly an object reference.
 */
export function mediaDigestFromPath(pathname: string): string | undefined {
  if (!pathname.startsWith(`${MEDIA_ROUTE_PREFIX}/`)) return undefined
  const match = OBJECT_ID_PATTERN.exec(pathname.slice(MEDIA_ROUTE_PREFIX.length + 1))
  // Only a full sha256 id resolves; anything else never reaches the filesystem.
  return match?.[1]
}

/**
 * Identify a stored object's media type from its leading bytes.
 *
 * Objects are content-addressed and carry no filename or extension, and the durable record is not
 * indexed by digest alone, so the container has to be recognised from the payload itself. This is
 * the same discrimination the store performs on admission, applied at serve time.
 *
 * @param path - absolute path of the stored object.
 * @returns the media type, or undefined when the bytes match no accepted container.
 */
export async function sniffMediaType(path: string): Promise<string | undefined> {
  let handle
  try {
    handle = await open(path, 'r')
    const head = Buffer.alloc(16)
    const { bytesRead } = await handle.read(head, 0, head.length, 0)
    if (bytesRead < 12) return undefined
    // ISO base media: `ftyp` box at offset 4, brand at offset 8.
    if (head.toString('latin1', 4, 8) === 'ftyp') {
      return head.toString('latin1', 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4'
    }
    // Matroska / WebM EBML magic.
    if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'video/webm'
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png'
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg'
    if (head.toString('latin1', 0, 4) === 'GIF8') return 'image/gif'
    if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
    return undefined
  } catch {
    return undefined
  } finally {
    await handle?.close()
  }
}

/** Route prefix for verbatim file attachments, which is where uploaded video lands. */
export const MEDIA_FILE_ROUTE_PREFIX = '/attachments/files'

/**
 * Parse `/attachments/files/sha256:<digest>/<leaf>` into its digest and leaf name.
 * @param pathname - request pathname.
 * @returns the parsed pair, or undefined when the path is not a file reference.
 */
export function fileRefFromPath(pathname: string): { digest: string; name: string } | undefined {
  if (!pathname.startsWith(`${MEDIA_FILE_ROUTE_PREFIX}/`)) return undefined
  const rest = pathname.slice(MEDIA_FILE_ROUTE_PREFIX.length + 1)
  const slash = rest.indexOf('/')
  if (slash === -1) return undefined
  const match = OBJECT_ID_PATTERN.exec(rest.slice(0, slash))
  if (match?.[1] === undefined) return undefined
  let name: string
  try {
    name = decodeURIComponent(rest.slice(slash + 1))
  } catch {
    return undefined
  }
  // A leaf name is one path segment; separators or traversal never reach the filesystem.
  if (name.length === 0 || name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
    return undefined
  }
  return { digest: match[1], name }
}

/** Resolve a stored file by digest and leaf name. */
export type FileMediaResolver = (digest: string, name: string) => Promise<MediaObjectSource | undefined>

/** Resolve a digest to its stored object through the caller-supplied index. */
export type MediaResolver = (digest: string) => Promise<MediaObjectSource | undefined>

/** Build the route handler. Exported for tests; the plugin registers this on the webserver. */
export function createMediaHandler(resolve: MediaResolver) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    /* v8 ignore next -- node:http always sets url on server requests. */
    const url = new URL(req.url ?? '/', 'http://localhost')
    const digest = mediaDigestFromPath(url.pathname)
    if (digest === undefined) {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('not found')
      return
    }
    const source = await resolve(digest)
    if (source === undefined) {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('unknown attachment')
      return
    }
    let size: number
    try {
      size = (await stat(source.path)).size
    } catch {
      res.writeHead(410, { 'content-type': 'text/plain' })
      res.end('attachment object is gone')
      return
    }

    const headers: Record<string, string | number> = {
      'content-type': source.mediaType,
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=604800, immutable',
    }
    const range = req.headers.range
    if (range !== undefined) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      const start = match?.[1] ? Number.parseInt(match[1], 10) : 0
      const end = match?.[2] ? Number.parseInt(match[2], 10) : size - 1
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
        res.writeHead(416, { 'content-range': `bytes */${size}` })
        res.end()
        return
      }
      res.writeHead(206, { ...headers, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` })
      createReadStream(source.path, { start, end }).pipe(res)
      return
    }
    res.writeHead(200, { ...headers, 'content-length': size })
    createReadStream(source.path).pipe(res)
  }
}

/**
 * Build the route handler for verbatim file attachments.
 *
 * Uploaded video lands in the file store, and the engine fetches it from here to sample frames
 * itself — so this must honour range requests and report the container's real type.
 * @param resolve - lookup from digest and leaf name to a servable object.
 * @returns the node:http request handler.
 */
export function createFileHandler(resolve: FileMediaResolver) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    /* v8 ignore next -- node:http always sets url on server requests. */
    const url = new URL(req.url ?? '/', 'http://localhost')
    const parsed = fileRefFromPath(url.pathname)
    if (parsed === undefined) {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('not found')
      return
    }
    const source = await resolve(parsed.digest, parsed.name)
    if (source === undefined) {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('unknown file')
      return
    }
    await serveSource(req, res, source)
  }
}

/** Write one stored object, honouring a single `bytes=` range when present. */
async function serveSource(req: IncomingMessage, res: ServerResponse, source: MediaObjectSource): Promise<void> {
  let size: number
  try {
    size = (await stat(source.path)).size
  } catch {
    res.writeHead(410, { 'content-type': 'text/plain' })
    res.end('attachment is gone')
    return
  }
  const headers: Record<string, string | number> = {
    'content-type': source.mediaType,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=604800, immutable',
  }
  const range = req.headers.range
  if (range !== undefined) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    const start = match?.[1] ? Number.parseInt(match[1], 10) : 0
    const end = match?.[2] ? Number.parseInt(match[2], 10) : size - 1
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      res.writeHead(416, { 'content-range': `bytes */${size}` })
      res.end()
      return
    }
    res.writeHead(206, { ...headers, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` })
    createReadStream(source.path, { start, end }).pipe(res)
    return
  }
  res.writeHead(200, { ...headers, 'content-length': size })
  createReadStream(source.path).pipe(res)
}
