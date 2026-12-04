/**
 * Human-readable model labels.
 *
 * Most local families already carry a `displayName` on their runtime profile.
 * The overrides below cover the rows that would otherwise fall back to a raw
 * catalog id, and {@link humanizeModelId} guarantees no row is ever unlabelled
 * when the Host advertises a model this build has not met.
 */

/** Explicit labels for rows whose catalog id is not self-describing. */
const LABELS: Readonly<Record<string, string>> = {
  'qwen-vision-local/qwen3.5-35b-a3b-uncensored-vision': 'Qwen 3.5 35B-A3B Uncensored — Vision',
  'qwen-vision-local/qwen3.6-35b-a3b-uncensored-vision': 'Qwen 3.6 35B-A3B Uncensored — Vision',
  'onecat-v100-think/qwen36-awq-v100-mtp3': 'Qwen 3.6 AWQ — OneCat V100 (Think)',
  'onecat-v100-fast/qwen36-awq-v100-mtp3': 'Qwen 3.6 AWQ — OneCat V100 (Fast)',
  'humming-v100-gsq/qwen3.8-27b-3bit-gsq-v100': 'Qwen 3.8 27B 3-bit GSQ — Humming V100',
  'flash-next-local/qwen3.8-flash-next-uncensored-q4-k-m': 'Qwen 3.8 Flash Next Uncensored Q4_K_M',
}

/** Quantization tokens kept upper-case when a raw id is humanized. */
const QUANT_TOKENS = /^(?:iq|q|bf|f)\d+(?:_[a-z0-9]+)*$/i

/**
 * Derive a readable label from a raw catalog id: separators become spaces,
 * quantization tokens keep their upper-case spelling, and words are capitalized.
 * @param id - raw model id, optionally still carrying a provider or `hf.co` prefix.
 * @returns a label safe to show in a menu row.
 */
export function humanizeModelId(id: string): string {
  const tail = id.slice(id.lastIndexOf('/') + 1)
  const words = tail.split(/[:_\-\s]+/).filter(word => word !== '')
  const shaped = words.map((word, at) => {
    if (QUANT_TOKENS.test(word)) return word.toUpperCase()
    if (/^\d/.test(word) && at > 0) return word
    return word.charAt(0).toUpperCase() + word.slice(1)
  })
  return shaped.join(' ') === '' ? id : shaped.join(' ')
}

/**
 * Resolve the label for one catalog row, in precedence order: explicit
 * override, the runtime profile's own name, the catalog's own name when it says
 * more than the id, and finally the humanized id.
 * @param provider - provider group id.
 * @param model - model id within the provider.
 * @param profileName - `displayName` declared by the runtime profile, when any.
 * @param catalogName - `name` advertised by the Host, when any.
 * @returns the label to render.
 */
/** A trailing `(compact 25%)` on a variant row's advertised name: a setting, not a model. */
const VARIANT_SUFFIX = /\s*\(compact\s+\d+\s*%\)\s*$/i

/**
 * Drop the deployment suffix from a variant row's name so the collapsed row
 * reads as the model, not as the settings it happens to pin.
 * @param name - label as the catalog advertises it.
 * @returns the label without a trailing `(compact N%)`.
 */
export function stripVariantSuffix(name: string): string {
  return name.replace(VARIANT_SUFFIX, '').trim()
}

export function modelLabel(
  provider: string, model: string, profileName?: string, catalogName?: string,
): string {
  return stripVariantSuffix(LABELS[`${provider}/${model}`]
    ?? profileName
    ?? (catalogName !== undefined && catalogName !== model ? catalogName : humanizeModelId(model)))
}
