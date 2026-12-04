/**
 * Provenance registry behind the row context menu's "View model card on
 * HuggingFace" action.
 *
 * Only repositories whose local artifact was matched against the Hub are
 * listed, and each entry records how far that match was proven:
 *
 * - `sha256` — the local file's SHA-256 equals the Hub's LFS object id.
 * - `size` — the local file's byte length equals the Hub's, with no hash taken.
 * - `declared` — the catalog id itself names the repository (no artifact check).
 * - `derived` — the local copy was repacked from the Hub original, so it is
 *   related but not byte-identical.
 * - `upstream` — the row is a hosted deployment with no local artifact; the
 *   record is the upstream base model the provider serves.
 *
 * A row with no entry gets a disabled menu action rather than a guessed link.
 */

/** How strongly a local artifact was tied to its repository. */
export type CardVerification = 'sha256' | 'size' | 'declared' | 'derived' | 'upstream'

/** One verified provenance record. */
export interface ModelCard {
  /** `owner/name` repository on the Hub. */
  repo: string
  /** Repository-relative file paths the local artifact corresponds to. */
  files: readonly string[]
  /** Strength of the match that produced this record. */
  verification: CardVerification
  /**
   * Local SHA-256 of each shard and the Hub object id it was compared against,
   * present once `verification` is `sha256`.
   */
  hashes?: readonly { file: string; sha256: string }[]
  /** Day the artifact was checked against the Hub (ISO date). */
  verifiedAt: string
}

/**
 * Records keyed the same way as favorites: `provider/family` when the runtime
 * profile declares a family, otherwise `provider/model`.
 */
const CARDS: Readonly<Record<string, ModelCard>> = {
  'ollama-local/swift15-strata': {
    repo: 'SC117/Swift-1.5-Qwen3.8-Flash-Next-GSQ-RCO-abliterated-GGUF',
    files: [
      'Swift-Qwen3.8-Flash-Next-GSQ-RCO-abliterated-IQ3_S-00001-of-00002.gguf',
      'Swift-Qwen3.8-Flash-Next-GSQ-RCO-abliterated-IQ3_S-00002-of-00002.gguf',
    ],
    verification: 'sha256',
    hashes: [
      {
        file: 'Swift-Qwen3.8-Flash-Next-GSQ-RCO-abliterated-IQ3_S-00001-of-00002.gguf',
        sha256: '638fbd42a01c7b39a9b7b21c5c8dc5eb1876222d8bd268d471304b647fcd6f94',
      },
      {
        file: 'Swift-Qwen3.8-Flash-Next-GSQ-RCO-abliterated-IQ3_S-00002-of-00002.gguf',
        sha256: '091a4f6a53697a12a2ea1e5e1d61414410d50c0d44e971304602bba6873fd23d',
      },
    ],
    verifiedAt: '2026-11-16',
  },
  'ollama-local/strata-coder': {
    repo: 'ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-Coder-GGUF',
    files: [
      'IQ1_M/Qwen3.8-Flash-Next-GSQ-RCO-IQ1_M-00001-of-00002.gguf',
      'IQ1_M/Qwen3.8-Flash-Next-GSQ-RCO-IQ1_M-00002-of-00002.gguf',
    ],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'ollama-local/nanbeige43': {
    repo: 'FRENCHFAKER/Nanbeige4.3-33B-cybersec-abliterated-GGUF',
    files: ['Nanbeige4.3-33B-abliterated-Q4_K_M.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'ollama-local/swift-q5': {
    repo: 'ukisai/Swift-1.5-Qwen3.8-27B-GGUF',
    files: ['Swift-1.5-Qwen3.8-27B-Q5_K_M.gguf'],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  'ninfer-v100/ninfer-nvfp4': {
    repo: 'Barding-Defense/Qwen3.8-27B-huihui-abliterated-NVFP4-NInfer',
    files: [],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  'ollama-local/qwen36-uncensored': {
    repo: 'HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive',
    files: ['Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'qwen-vision-local/qwen3.6-35b-a3b-uncensored-vision': {
    repo: 'HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive',
    files: ['Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'qwen-vision-local/qwen3.5-35b-a3b-uncensored-vision': {
    repo: 'HauhauCS/Qwen3.5-35B-A3B-Uncensored-HauhauCS-Aggressive',
    files: ['Qwen3.5-35B-A3B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'qwen-vision-local/qwen38-q5-vision': {
    repo: 'aidj2025/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF',
    files: ['Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-Q5_K_P.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'qwen-vision-local/qwen38-iq3-vision': {
    repo: 'unsloth/Qwen3.8-27B-GGUF',
    files: ['Qwen3.8-27B-UD-IQ3_S.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'ollama-local/qwen38-iq3': {
    repo: 'unsloth/Qwen3.8-27B-GGUF',
    files: ['Qwen3.8-27B-UD-IQ3_S.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'qwen-vision-local/qwen38-q4km-vision': {
    repo: 'Qwen/Qwen3.8-27B',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-11-16',
  },
  'qwen-vision-local/qwen38-q4ks-vision': {
    repo: 'Qwen/Qwen3.8-27B',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-11-16',
  },
  'qwen-vision-local/swift-vision': {
    repo: 'ukisai/Swift-1.5-Qwen3.8-27B-GGUF',
    files: ['Swift-1.5-Qwen3.8-27B-Q3_K_S.gguf'],
    verification: 'derived',
    verifiedAt: '2026-11-16',
  },
  'ollama-local/swift-text': {
    repo: 'ukisai/Swift-1.5-Qwen3.8-27B-GGUF',
    files: ['Swift-1.5-Qwen3.8-27B-Q3_K_S.gguf'],
    verification: 'derived',
    verifiedAt: '2026-11-16',
  },
  'ollama-local/sous-chef': {
    repo: 'katali13/Sous-Chef-27B-GGUF',
    files: ['Sous-Chef-27B-Q4_K_M.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'ollama-local/cyber': {
    repo: 'cyjin-yl/Qwen3.8-27B-Uncensored-Cyber-agentic-imatrix-GGUF',
    files: ['Qwen3.8-27B-Uncensored-Cyber-IQ4_XS-imatrix-fromq8-plus-mtp.gguf'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'humming-v100-gsq/qwen3.8-27b-3bit-gsq-v100': {
    repo: 'ISTA-DASLab/Qwen3.8-27B-3Bit-GSQ',
    files: [
      'model-00001-of-00003.safetensors',
      'model-00002-of-00003.safetensors',
      'model-00003-of-00003.safetensors',
    ],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'onecat-v100-think/qwen36-awq-v100-mtp3': {
    repo: 'Qwen/Qwen3.6-35B-A3B-FP8',
    files: ['layers-0.safetensors'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'onecat-v100-fast/qwen36-awq-v100-mtp3': {
    repo: 'Qwen/Qwen3.6-35B-A3B-FP8',
    files: ['layers-0.safetensors'],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'flash-next-local/qwen3.8-flash-next-uncensored-q4-k-m': {
    repo: 'orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF',
    files: [
      'Qwen3.8-Flash-Next-Uncensored-Q4_K_M-00001-of-00003.gguf',
      'Qwen3.8-Flash-Next-Uncensored-Q4_K_M-00002-of-00003.gguf',
      'Qwen3.8-Flash-Next-Uncensored-Q4_K_M-00003-of-00003.gguf',
    ],
    verification: 'size',
    verifiedAt: '2026-11-16',
  },
  'venice/venice-qwen38': {
    repo: 'Qwen/Qwen3.8-27B',
    files: [],
    verification: 'upstream',
    verifiedAt: '2026-11-16',
  },
  'venice/venice-dsv4': {
    repo: 'deepseek-ai/DeepSeek-V4.1-Flash',
    files: [],
    verification: 'upstream',
    verifiedAt: '2026-11-16',
  },
  'venice/venice-glm47': {
    repo: 'zai-org/GLM-4.7-Flash',
    files: [],
    verification: 'upstream',
    verifiedAt: '2026-11-16',
  },
  'venice/venice-gemma4': {
    repo: 'google/gemma-4-26B-A4B-it',
    files: [],
    verification: 'upstream',
    verifiedAt: '2026-11-16',
  },
  'strata-dsv41-local/dsv41-local': {
    repo: 'Abiray/DeepSeek-V4.1-Flash-1017-Uncensored-GSQ-RCO-IQ2_XXS-GGUF',
    files: ['DeepSeek-V4.1-Flash-1017-GSQ-RCO-IQ2_XXS-00002-of-00006.gguf'],
    verification: 'derived',
    verifiedAt: '2026-11-16',
  },
  'flash-next-swift15-rco/swift15-rco': {
    repo: 'SC117/Swift-1.5-Qwen3.8-Flash-Next-GSQ-RCO-abliterated-GGUF',
    files: [],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  'flash-next-gsq-rco/gsq-rco': {
    repo: 'SC117/Swift-1.5-Qwen3.8-Flash-Next-GSQ-RCO-abliterated-GGUF',
    files: [],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  'flash-next-coder/strata-coder-gateway': {
    repo: 'ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-Coder-GGUF',
    files: [],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  'flash-next-uncensored-strata/uncensored-strata': {
    repo: 'orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF',
    files: [],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  'swift27-strata/swift27-strata': {
    repo: 'ukisai/Swift-1.5-Qwen3.8-27B-GGUF',
    files: [],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  'swift27-fast/swift27-fast': {
    repo: 'ukisai/Swift-1.5-Qwen3.8-27B-GGUF',
    files: [],
    verification: 'declared',
    verifiedAt: '2026-11-16',
  },
  // Filled in when the picker began collapsing variants: a family record covers
  // every row of that family, and the heterogeneous 4B shelf maps per model.
  'cybertiel-mtp/cybertiel-mtp': {
    repo: 'peculiar-ragdoll/Cyber-Tiel-Coder-35B-A3B-GGUF-MTP',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'inkling-local/inkling2-mini': {
    repo: 'AtomicChat/Inkling-2-Mini-Uncensored-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'ollama-local/tfcf735': {
    repo: 'seetag/Qwen3.8-27B-TFCF-735-882-HU-NEO-CODER-MAX-MTP-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen35-3dcoder-gpu/qwen35-3dcoder': {
    repo: 'prithivMLmods/Qwen3.5-4B-3D-Coder-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen35-3dcoder-local/qwen35-3dcoder-cpu': {
    repo: 'prithivMLmods/Qwen3.5-4B-3D-Coder-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/qwen3-4b-instruct-2507': {
    repo: 'bartowski/Qwen_Qwen3-4B-Instruct-2507-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/huihui-qwen3-4b-abl-q4km': {
    repo: 'mradermacher/Huihui-Qwen3-4B-Instruct-2507-abliterated-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/huihui-qwen35-4b-abl-q4km': {
    repo: 'mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/huihui-qwen35-4b-abl-q3km': {
    repo: 'mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/qwen3-4b-abl-gpu-8k': {
    repo: 'huihui-ai/Huihui-Qwen3-4B-Instruct-2507-abliterated',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/qwen3-4b-abl-gpu-16k': {
    repo: 'huihui-ai/Huihui-Qwen3-4B-Instruct-2507-abliterated',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/qwen3-4b-abl-gpu-32k': {
    repo: 'huihui-ai/Huihui-Qwen3-4B-Instruct-2507-abliterated',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/qwen35-4b-gsq-q2kxl': {
    repo: 'ISTA-DASLab/Qwen3.5-4B-GGUF-GSQ',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/spark-x2.6-4b-unc-gsq-rco': {
    repo: 'abenzerps/Spark-X2.6-4B-Uncensored-GSQ-RCO-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/qwen25-coder-15b': {
    repo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/lfm3-1.7b-instruct': {
    repo: 'LiquidAI/LFM3-1.7B',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/minicpm5-1b-agentic-tool': {
    repo: 'openbmb/MiniCPM5-1B',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'qwen3-4b-gpu/lfm2.5-1.2b-instruct': {
    repo: 'LiquidAI/LFM2.5-1.2B-Instruct-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  // The same 4B shelf models, listed by the CPU provider (no family there).
  'cpu-local/lfm2.5-1.2b-instruct': {
    repo: 'LiquidAI/LFM2.5-1.2B-Instruct-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/lfm3-1.7b-instruct': {
    repo: 'LiquidAI/LFM3-1.7B',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/minicpm5-1b-agentic-tool': {
    repo: 'openbmb/MiniCPM5-1B',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/qwen25-coder-15b': {
    repo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/qwen3-4b-instruct-2507': {
    repo: 'bartowski/Qwen_Qwen3-4B-Instruct-2507-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/huihui-qwen3-4b-abl-q4km': {
    repo: 'mradermacher/Huihui-Qwen3-4B-Instruct-2507-abliterated-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/huihui-qwen35-4b-abl-q4km': {
    repo: 'mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/huihui-qwen35-4b-abl-q3km': {
    repo: 'mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/qwen35-4b-gsq-q2kxl': {
    repo: 'ISTA-DASLab/Qwen3.5-4B-GGUF-GSQ',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
  'cpu-local/spark-x2.6-4b-unc-gsq-rco': {
    repo: 'abenzerps/Spark-X2.6-4B-Uncensored-GSQ-RCO-GGUF',
    files: [],
    verification: 'derived',
    verifiedAt: '2026-12-04',
  },
}

/**
 * Look up the provenance record of one catalog row. The family record wins, so
 * a family of one model needs a single entry; a heterogeneous family (the 4B
 * shelf) falls through to the model id, which is where its rows are recorded.
 * @param provider - provider group id.
 * @param model - model id within the provider.
 * @param family - weight family from the runtime profile, when declared.
 * @returns the record, or undefined when the row is unmapped.
 */
export function modelCard(provider: string, model: string, family?: string): ModelCard | undefined {
  return CARDS[`${provider}/${family ?? model}`] ?? CARDS[`${provider}/${model}`]
}

/**
 * @param repo - `owner/name` repository.
 * @returns the public Hub URL of that repository.
 */
export function modelCardUrl(repo: string): string {
  return `https://huggingface.co/${repo}`
}
