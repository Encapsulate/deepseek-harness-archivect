/**
 * Harness request-history conversion into pi-ai's Context vocabulary.
 *
 * @module dsh-llm-pi-ai/context
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import { contentHasImage, IMAGE_OFFLOAD_REQUIRED_CODE, LlmError, offloadedImageText, projectOffloadedImages, requestImageHandleText, requiredImageOffload } from '@deepseek-ai/dsh-llm'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock, GenerateOptions, ImageAttachmentAccessResolver, Message, RequestMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { INLINE_MEDIA_LIMIT_BYTES } from '@deepseek-ai/dsh-attachment'
import type {
  AttachmentId,
  AttachmentStore,
  ImageAttachmentRef,
  ImageRequestTarget,
  RequestImageAttachment,
} from '@deepseek-ai/dsh-attachment'
import type {
  Context as PiContext, ImageContent, Message as PiMessage, TextContent, Tool as PiTool, VideoContent,
} from '@earendil-works/pi-ai'
import { toPiAssistant } from './replay.ts'
import { requestImageDimensions } from '@deepseek-ai/dsh-attachment'
import { DEFAULT_REQUEST_IMAGE_MAX_BYTES, DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET } from './config.ts'

/** Join the text blocks of a harness message. */
function flattenText(message: RequestMessage): string {
  return message.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('')
}

/**
 * Neutralize multimodal placeholder syntax that Venice rejects in plain text: its API answers 400
 * "unsupported multimodal content: image placeholder token in message text". The rejected spelling
 * is the model's native `<｜deepseek_image｜>` (fullwidth bars, ASCII angles) - the provider emits it
 * when it views an image, and its own error text quotes it, so pasted error reports re-poison the
 * session. Match every width mix of bars and angles; the all-ASCII spelling alone does not trip the
 * validator but is neutralized too so history stays uniform. Tool-call arguments are not validated
 * by the provider and stay byte-exact.
 */
function sanitizeVeniceText(text: string): string {
  return text
    .replace(/[<＜][|｜]deepseek_image[|｜][>＞]/giu, '＜｜deepseek_image｜＞')
    .replace(/<<image>>/giu, '＜＜image＞＞')
    .replace(/<image>/giu, '＜image＞')
    .replace(/\[image\]/giu, '［image］')
}

/** Convert plain text for a provider while preserving all other routes. */
function providerText(provider: string, text: string): string {
  return provider.toLowerCase() === 'venice' ? sanitizeVeniceText(text) : text
}


/** Recover the pi-ai toolResult message for one harness tool-role message. */
function toolResultOf(
  message: Extract<Message, { role: 'tool' }>,
  toolNames: Map<ToolCallId, string>,
  content: string | (TextContent | ImageContent | VideoContent)[],
): PiMessage {
  return {
    role: 'toolResult',
    toolCallId: message.toolCallId,
    toolName: toolNames.get(message.toolCallId) ?? 'unknown',
    content: typeof content === 'string'
      ? [{ type: 'text', text: content || '(no output)' }]
      : content,
    isError: message.isError ?? false,
    timestamp: 0,
  }
}

/** Reject unsupported roles, tool-change blocks, and image roles before replay or image offloading. */
function assertSupportedHistory(messages: readonly RequestMessage[]): void {
  for (const message of messages) {
    // Developer history is persisted for V4; provider serialization is intentionally deferred.
    if (message.role === 'developer') throw new LlmError('Developer messages are not supported yet', 'UNSUPPORTED_CONTENT')
    if (message.content.some(block => block.type === 'tool-addition' || block.type === 'tool-removal')) {
      throw new LlmError('Tool-change blocks require developer role', 'UNSUPPORTED_CONTENT')
    }
    if (message.role !== 'user' && message.role !== 'tool' && contentHasImage(message.content)) {
      throw new LlmError(
        `pi-ai cannot represent an image in an in-history ${message.role} message`,
        'UNSUPPORTED_CONTENT',
      )
    }
  }
}

/**
 * Model-visible description of one attached file.
 *
 * Video is called out with the command that turns it into frames: the model cannot watch a
 * recording, and sampling stills is both cheaper and exactly what it consumes anyway.
 * @param ref - durable file reference.
 * @param path - absolute host path when the store is locally backed.
 * @returns one line naming the file, its size, and how to read it.
 */
function fileAttachmentText(ref: FileAttachmentRef, path: string | undefined): string {
  const size = ref.bytes >= 1_048_576
    ? `${(ref.bytes / 1_048_576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(ref.bytes / 1024))} KB`
  const head = `Attached file "${ref.name}" (${size}).`
  if (path === undefined) return head
  if (/\.(mp4|webm|mov|mkv|avi|m4v)$/iu.test(ref.name)) {
    // Container metadata describes the encoding, not the contents. Name the exact command and the
    // reading step, because a model handed only a path inspects the container and stops there.
    return `${head} Local path: ${path}. This is a video file: its container metadata says nothing `
      + 'about what it shows. To see the contents, run '
      + `\`vframes "${path}" --sheet\` and then read the images it writes.`
  }
  return `${head} Local path: ${path}`
}

/** Filename suffixes the engine accepts as video. */
const VIDEO_NAME = /\.(mp4|webm|mov|mkv|avi|m4v)$/iu

/** Container media type implied by a video filename. */
function videoMediaType(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (ext === 'webm' || ext === 'mkv') return 'video/webm'
  if (ext === 'mov' || ext === 'm4v') return 'video/quicktime'
  return 'video/mp4'
}

function userContent(
  blocks: readonly ContentBlock[],
  requestImages: ReadonlyMap<AttachmentId, RequestImageAttachment>,
  resolveImageAccess: ImageAttachmentAccessResolver,
  transformText: (text: string) => string = value => value,
  resolveMediaUrl?: (ref: ImageAttachmentRef) => string | undefined,
  resolveFilePath?: (ref: FileAttachmentRef) => string | undefined,
  resolveFileUrl?: (ref: FileAttachmentRef) => string | undefined,
): string | (TextContent | ImageContent | VideoContent)[] {
  const content: (TextContent | ImageContent | VideoContent)[] = []
  for (const block of blocks) {
    switch (block.type) {
      case 'text':
        if (block.text.length > 0) content.push({ type: 'text', text: transformText(block.text) })
        break
      case 'image': {
        const version = requestImages.get(block.attachment.attachmentId) as RequestImageAttachment
        content.push({
          type: 'text',
          text: requestImageHandleText(block.attachment, version, resolveImageAccess(block.attachment)),
        })
        if (version.mediaType.startsWith('video/')) {
          // A video attached through the media path arrives as an image-shaped block. It must reach
          // the provider as video, or the block is dropped and the model describes the filename.
          const streamed = version.bytes > INLINE_MEDIA_LIMIT_BYTES ? resolveMediaUrl?.(block.attachment) : undefined
          content.push({
            type: 'video',
            data: streamed === undefined ? Buffer.from(version.data).toString('base64') : '',
            mimeType: version.mediaType,
            ...(streamed === undefined ? {} : { url: streamed }),
          })
        } else {
          content.push({
            type: 'image',
            data: Buffer.from(version.data).toString('base64'),
            mimeType: version.mediaType,
          })
        }
        break
      }
      case 'video': {
        // Video rides the same attachment service as images; the provider gets `video_url` and samples
        // its own frames (Qwen's card documents fps=2 and a frame budget, not a pre-extracted still).
        const version = requestImages.get(block.attachment.attachmentId) as RequestImageAttachment
        content.push({
          type: 'text',
          text: requestImageHandleText(block.attachment, version, resolveImageAccess(block.attachment)),
        })
        // Above the inline threshold a URL lets the engine stream the object with ranged GETs;
        // base64 would hold ~1.33x the file in JSON text and exhaust the heap before inference.
        const streamed = version.bytes > INLINE_MEDIA_LIMIT_BYTES ? resolveMediaUrl?.(block.attachment) : undefined
        content.push({
          type: 'video',
          data: streamed === undefined ? Buffer.from(version.data).toString('base64') : '',
          mimeType: version.mediaType,
          ...(streamed === undefined ? {} : { url: streamed }),
        })
        break
      }
      case 'file': {
        const name = block.attachment.name
        const videoUrl = VIDEO_NAME.test(name) ? resolveFileUrl?.(block.attachment) : undefined
        if (videoUrl !== undefined) {
          // The engine samples video itself, so it receives a fetchable source rather than bytes
          // inline: a multi-gigabyte recording cannot ride a request body.
          content.push({ type: 'text', text: `Video "${name}".` })
          content.push({ type: 'video', data: '', mimeType: videoMediaType(name), url: videoUrl })
          break
        }
        // Any other file is only useful if the model can name it.
        content.push({
          type: 'text',
          text: fileAttachmentText(block.attachment, resolveFilePath?.(block.attachment)),
        })
        break
      }
      default:
        // Other merge-extensible blocks are not user-input vocabulary for pi-ai.
        break
    }
  }
  if (content.every(block => block.type === 'text')) return content.map(block => block.text).join('')
  return content
}

/**
 * Collect the attachment refs this request must fetch bytes for. Video is included: without it the
 * map lookup misses and the block reaches pi-ai with no payload, which previously let a model
 * describe a recording from its filename alone.
 */
function collectImageRefs(
  blocks: readonly ContentBlock[],
  refs: Map<AttachmentId, ImageAttachmentRef>,
): void {
  for (const block of blocks) {
    if (block.type === 'image') {
      if (block.offloaded !== true) refs.set(block.attachment.attachmentId, block.attachment)
      continue
    }
    if (block.type === 'video') refs.set(block.attachment.attachmentId, block.attachment)
  }
}

async function prepareRequestImages(
  messages: readonly RequestMessage[],
  attachments: AttachmentStore,
  budget: PiImageRequestBudget,
  signal?: AbortSignal,
): Promise<Map<AttachmentId, RequestImageAttachment>> {
  const refs = new Map<AttachmentId, ImageAttachmentRef>()
  for (const message of messages) collectImageRefs(message.content, refs)
  const orderedRefs = [...refs.values()]
  const prepared = await Promise.all(orderedRefs.map(
    ref => attachments.readImageRequest(ref, requestImageTarget(ref, budget), signal),
  ))
  const versions = new Map<AttachmentId, RequestImageAttachment>()
  for (const [index, ref] of orderedRefs.entries()) {
    versions.set(ref.attachmentId, prepared[index] as RequestImageAttachment)
  }
  return versions
}

function toolsOf(options: GenerateOptions): PiTool[] | undefined {
  // Deferred definitions are persisted for V4; provider loading is intentionally deferred.
  if (options.tools?.some(tool => tool.deferLoading === true)) {
    throw new LlmError('Deferred tool loading is not supported yet', 'UNSUPPORTED_CONTENT')
  }
  return options.tools?.map(tool => ({
    name: tool.name,
    description: tool.description,
    // ToolSchema.parameters is a JSON Schema object; pi-ai's TSchema
    // (TypeBox) is structurally JSON Schema, so it assigns directly.
    parameters: tool.parameters,
  }))
}

/** The request split into pi-ai's single `systemPrompt` slot and the history that converts to `messages`. */
interface SystemPromptSplit {
  /** Text for pi-ai's `systemPrompt`; `undefined` sends no system prompt. */
  systemPrompt: string | undefined
  /** History messages that convert to pi-ai `messages`. */
  messages: readonly RequestMessage[]
}

/**
 * Select the pi-ai `systemPrompt` source shared by both conversion paths.
 * `options.system` wins when defined and every history message converts,
 * including a leading `system` message, which then folds into a `user`
 * message. Otherwise a leading `system` history message supplies the prompt
 * and leaves the converted history; empty leading text sends no prompt.
 */
function splitSystemPrompt(options: GenerateOptions): SystemPromptSplit {
  if (options.system !== undefined) return { systemPrompt: options.system, messages: options.messages }
  const [first, ...rest] = options.messages
  if (first?.role !== 'system') return { systemPrompt: undefined, messages: options.messages }
  const text = flattenText(first)
  return { systemPrompt: text.length > 0 ? text : undefined, messages: rest }
}

/** Assemble the request-level pi-ai context envelope shared by both conversion paths. */
function piContext(systemPrompt: string | undefined, options: GenerateOptions, messages: PiMessage[]): PiContext {
  const tools = toolsOf(options)
  return {
    ...systemPrompt !== undefined ? { systemPrompt } : {},
    messages,
    ...tools !== undefined && tools.length > 0 ? { tools } : {},
  }
}

function appendAssistant(
  message: Extract<Message, { role: 'assistant' }>,
  messages: PiMessage[],
  toolNames: Map<ToolCallId, string>,
  onReplayDegrade?: (reason: string) => void,
  transformText: (text: string) => string = value => value,
): void {
  const assistant = toPiAssistant(message, onReplayDegrade)
  // The model itself emits placeholder tokens when it views images, so replayed
  // assistant text and thinking must pass the same provider guard as user text;
  // otherwise one vision turn poisons every later replay of the session.
  const content = assistant.content.map((block) => {
    if (block.type === 'text') return { ...block, text: transformText(block.text) }
    if (block.type === 'thinking') return { ...block, thinking: transformText(block.thinking) }
    return block
  })
  for (const block of content) {
    if (block.type === 'toolCall') toolNames.set(brandString<ToolCallId>(block.id), block.name)
  }
  messages.push({ ...assistant, content })
}

/** Append the system and assistant roles both context builders treat identically; true when consumed. */
function appendSystemOrAssistant(
  message: RequestMessage,
  messages: PiMessage[],
  toolNames: Map<ToolCallId, string>,
  onReplayDegrade?: (reason: string) => void,
  transformText: (text: string) => string = value => value,
): boolean {
  if (message.role === 'system') {
    // pi-ai has a single systemPrompt slot; a system message that did not
    // supply it folds into a user message to preserve order.
    messages.push({ role: 'user', content: transformText(flattenText(message)), timestamp: 0 })
    return true
  }
  if (message.role === 'assistant') {
    appendAssistant(message, messages, toolNames, onReplayDegrade, transformText)
    return true
  }
  return false
}

function textOnlyContext(options: GenerateOptions, onReplayDegrade?: (reason: string) => void): PiContext {
  assertSupportedHistory(options.messages)
  const split = splitSystemPrompt(options)
  const toolNames = new Map<ToolCallId, string>()
  const messages: PiMessage[] = []
  const transformText = (value: string): string => providerText(options.provider, value)
  for (const message of split.messages) {
    if (contentHasImage(message.content)) {
      throw new LlmError('pi-ai image conversion requires the durable attachment service', 'UNSUPPORTED_CONTENT')
    }
    if (appendSystemOrAssistant(message, messages, toolNames, onReplayDegrade, transformText)) continue
    if (message.role === 'tool') {
      messages.push(toolResultOf(message, toolNames, transformText(flattenText(message))))
      continue
    }
    messages.push({ role: 'user', content: transformText(flattenText(message)), timestamp: 0 })
  }
  return piContext(transformText(split.systemPrompt ?? '') || undefined, options, messages)
}

/** Inputs that bind deterministic request images to one current tool execution world. */
export interface PiImageRequestContext {
  /** Durable provider that resolves request-image bytes and provider-owned host objects. */
  attachments: AttachmentStore
  /** Resolve current tool access separately from deterministic request-image versions. */
  resolveImageAccess: ImageAttachmentAccessResolver
  /**
   * Absolute URL where the durable store serves one attachment over HTTP; undefined when no
   * webserver is mounted, which leaves every video inlined as base64.
   */
  resolveMediaUrl?: (ref: ImageAttachmentRef) => string | undefined
  /**
   * Absolute host path of one attached file, when the store is locally backed. Model-facing tools
   * run on this host, so a file the model cannot name is a file it cannot open.
   */
  resolveFilePath?: (ref: FileAttachmentRef) => string | undefined
  /**
   * Absolute URL where the durable store serves one file over HTTP. Uploaded video reaches the
   * engine through this: the engine samples frames itself, so it needs a fetchable source.
   */
  resolveFileUrl?: (ref: FileAttachmentRef) => string | undefined
  /** Request-level bound on the base64-encoded payload of retained images; omission leaves the bound unchecked. */
  maxRequestImageBytes?: number
  /** Route pixel and raw encoded-byte budgets. */
  requestImagePolicy?: PiImageRequestBudget
}

/** Per-route budgets from which each request image's target is derived. */
export interface PiImageRequestBudget {
  /** Total-pixel budget; larger sources are downscaled proportionally. */
  maxPixels: number
  /** Encoded-byte target for one request image. */
  maxBytes: number
}

/** Deterministic request target for one source under the route budgets. */
function requestImageTarget(ref: ImageAttachmentRef, budget: PiImageRequestBudget): ImageRequestTarget {
  return { ...requestImageDimensions(ref.width, ref.height, budget.maxPixels), maxBytes: budget.maxBytes }
}

/**
 * Convert text-only harness history to a synchronous pi-ai Context. Tool
 * result names are recovered from preceding assistant tool calls.
 * @param options - the harness request; `options.system`, else a leading `system` message, maps to pi-ai's single `systemPrompt` slot.
 * @param images - absent; selects the synchronous conversion.
 * @param onReplayDegrade - forwarded to {@link toPiAssistant} for each assistant message.
 * @returns the pi-ai context; `tools` is omitted when the request declares none.
 * @throws {LlmError} `UNSUPPORTED_CONTENT` for images in any history role, including a leading system message.
 */
export function toPiContext(
  options: GenerateOptions,
  images?: undefined,
  onReplayDegrade?: (reason: string) => void,
): PiContext
/**
 * Convert harness history to a pi-ai Context while resolving durable images.
 * Tool result names are recovered from preceding assistant tool calls. Image
 * occurrences the surface marks offloaded become text placeholders; when the
 * retained occurrences' exact base64 payload still exceeds
 * `maxRequestImageBytes`, the call fails with `IMAGE_OFFLOAD_REQUIRED` naming
 * how many more oldest occurrences must be offloaded.
 * @param options - the harness request; `options.system`, else a leading `system` message, maps to pi-ai's single `systemPrompt` slot.
 * @param images - attachment provider, current path resolver, and request limits.
 * @param onReplayDegrade - forwarded to {@link toPiAssistant} for each assistant message.
 * @returns the asynchronously resolved pi-ai context.
 */
export function toPiContext(
  options: GenerateOptions,
  images: PiImageRequestContext,
  onReplayDegrade?: (reason: string) => void,
): Promise<PiContext>
export function toPiContext(
  options: GenerateOptions,
  images?: PiImageRequestContext,
  onReplayDegrade?: (reason: string) => void,
): PiContext | Promise<PiContext> {
  return images === undefined
    ? textOnlyContext(options, onReplayDegrade)
    : toPiContextWithImages(options, images, onReplayDegrade)
}

async function toPiContextWithImages(
  options: GenerateOptions,
  images: PiImageRequestContext,
  onReplayDegrade?: (reason: string) => void,
): Promise<PiContext> {
  const { attachments, resolveImageAccess, maxRequestImageBytes, resolveMediaUrl, resolveFilePath, resolveFileUrl } = images
  const requestImagePolicy = images.requestImagePolicy ?? {
    maxPixels: DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET,
    maxBytes: DEFAULT_REQUEST_IMAGE_MAX_BYTES,
  }
  assertSupportedHistory(options.messages)
  const split = splitSystemPrompt(options)
  const expandedMessages = split.messages
  const requestImages = await prepareRequestImages(expandedMessages, attachments, requestImagePolicy, options.signal)
  if (maxRequestImageBytes !== undefined) {
    const offloadImages = requiredImageOffload(
      expandedMessages,
      { representation: 'base64', maxBytes: maxRequestImageBytes },
      block => (requestImages.get(block.attachment.attachmentId) as RequestImageAttachment).bytes,
    )
    if (offloadImages > 0) {
      throw new LlmError(
        `pi-ai request images exceed the ${maxRequestImageBytes}-byte base64 bound; ${offloadImages} more oldest occurrence(s) must be offloaded.`,
        IMAGE_OFFLOAD_REQUIRED_CODE,
        { offloadImages },
      )
    }
  }
  const exactMessages = projectOffloadedImages(
    expandedMessages,
    ref => offloadedImageText(ref, resolveImageAccess(ref)),
  )
  const toolNames = new Map<ToolCallId, string>()
  const messages: PiMessage[] = []
  const transformText = (value: string): string => providerText(options.provider, value)

  for (const message of exactMessages) {
    if (appendSystemOrAssistant(message, messages, toolNames, onReplayDegrade, transformText)) continue
    if (message.role === 'tool') {
      messages.push(toolResultOf(
        message,
        toolNames,
        userContent(message.content, requestImages, resolveImageAccess, transformText, resolveMediaUrl, resolveFilePath, resolveFileUrl),
      ))
      continue
    }
    const content = userContent(
      message.content,
      requestImages,
      resolveImageAccess,
      transformText,
      resolveMediaUrl,
      resolveFilePath,
      resolveFileUrl,
    )
    messages.push({ role: 'user', content, timestamp: 0 })
  }

  return piContext(transformText(split.systemPrompt ?? '') || undefined, options, messages)
}
