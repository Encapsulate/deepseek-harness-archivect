/**
 * ModelSelect: the composer's named model seat (`conversation.input.model`).
 * Drilled selection per figma 496:26454's MenuDropdown: the root menu is
 * the Model / Effort / Settings rows (label + current value + a right chevron),
 * each drilling into its own list — the provider-grouped model list over
 * the shared directory, and the effort levels. The trigger (313:14108's
 * ToggleButton) shows both: model name + effort in the caption tone.
 * Model catalogs above four entries show search, which retains focus while
 * ↑/↓ cycle the highlighted result; Enter and Tab accept it. Smaller model
 * catalogs, root panes, and effort panes move focus between rows. Escape and Shift+Tab leave a drilled pane first and otherwise close
 * back to the trigger. A drilled pane focuses the current effort or model
 * search field. Provider headings paint their background only while pinned
 * by scrolling. Clearing a query restores the full list and search focus.
 * Selecting restores trigger focus without a ring until the trigger loses focus
 * or the menu reopens. Model names match a case-insensitive ordered subsequence
 * within each provider group, ranked by
 * prefix, alignment score, then catalog order. Returning to the root pane
 * hands focus back to the cell that opened it. Data and submission ride the
 * same per-session ModelDirectory as the /model popup; exact-model reasoning
 * metadata and the selected effort come from the Host rather than a
 * client-owned vocabulary. A rejected selection announces through the shared
 * transient Toast anchored to the composer card; the in-menu strip with
 * Retry remains the catalog-load surface. While the directory's pending
 * selection is unsettled, the trigger shows a spinner in place of its
 * chevron, and each row whose value that selection carries shows one in place
 * of its check mark.
 */
import { MenuGroup, MenuSurface, observeStickyMenuGroups } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type CSSProperties, type KeyboardEvent, type FocusEvent, type MouseEvent as ReactMouseEvent,
} from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import type { ModelCatalogModel, ModelReasoningEffort, ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import {
  IconCheckOutlineRegular, IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, IconCloseFillRegular,
  IconDataOutlineRegular, IconWarningOutlineRegular, Input, rankByName, StateDot, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelSelectInjected } from './slots.ts'
import css from './ModelSelect.module.css'
import { orderModelProviders } from './provider-order.ts'
import { favoriteKey, toggleFavorite, useFavoriteKeys } from './favorites.ts'
import { modelCard, modelCardUrl, type CardVerification } from './model-cards.ts'
import { modelLabel as describeModel } from './model-labels.ts'
import { collapse, nearest, parseVariant, variantBase } from './variants.ts'
import type { ModelKey } from './locales.ts'
import { RestartRow } from './RestartRow.tsx'
import { ModelContextMenu, type ModelContextAction } from './ModelContextMenu.tsx'
import { StarIcon } from './StarIcon.tsx'

/** Which pane the dropdown shows: the root controls or one drilled-in list. */
type Pane = 'root' | 'model' | 'effort' | 'settings'

/** One dynamic effort row; undefined means preserve the provider default. */
interface EffortChoice {
  key: string
  effort: string | undefined
  label: string
}

type KvCache = 'f16' | 'q8_0' | 'q4_0' | 'int8' | 'engine'

/** An open row context menu: where it sits and which row it acts on. */
interface RowMenuState {
  x: number
  y: number
  provider: string
  model: ModelCatalogModel
  family: string | undefined
}

interface LocalRuntimeProfile {
  contextWindow: number
  kvCache: KvCache
  family?: string
  displayName?: string
  primary?: boolean
  selectableKv?: boolean
  speculative?: string
}


/** Base model names currently holding VRAM, from the local portal. */
function useResidentModels(): Array<{ base: string; vram: number }> {
  const [resident, setResident] = useState<Array<{ base: string; vram: number }>>(() => [])
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        // Non-/api path on purpose: the portal gateway forwards /api/* to the
        // Harness when the referer is the Harness. The same path is also tried on
        // :1337 because the Harness is sometimes opened directly on :3080, which
        // is a different origin from the portal.
        const candidates = [
          '/portal-model-residency',
          `${location.protocol}//${location.hostname}:1337/portal-model-residency`,
        ]
        let body: { models?: Array<{ name?: string; display_name?: string }> } | null = null
        for (const url of candidates) {
          try {
            const response = await fetch(url, { headers: { accept: 'application/json' } })
            if (!response.ok) continue
            body = await response.json() as { models?: Array<{ name?: string; display_name?: string }> }
            break
          } catch {
            continue
          }
        }
        if (body === null) return
        if (!alive) return
        const seen = new Map<string, number>()
        for (const entry of body.models ?? []) {
          const vram = Number((entry as { vram_mib?: number }).vram_mib ?? 0)
          for (const raw of [entry.name, entry.display_name]) {
            if (!raw) continue
            const base = (String(raw).split(' \u00b7 ')[0] ?? '').trim().toLowerCase()
            if (base) seen.set(base, Math.max(seen.get(base) ?? 0, vram))
          }
        }
        setResident([...seen.entries()]
          .map(([base, vram]) => ({ base, vram }))
          .sort((left, right) => right.vram - left.vram))
      } catch {
        /* the portal is optional: no badge rather than a broken picker */
      }
    }
    void load()
    const timer = setInterval(load, 10000)
    return () => { alive = false; clearInterval(timer) }
  }, [])
  return resident
}

/** Whether a picker row corresponds to a model that is resident right now. */
function isResidentRow(resident: Array<{ base: string }>, _provider: string, id: string): boolean {
  if (resident.length === 0) return false
  const plain = id.toLowerCase().replace(/-ctx-\d+-compact-\d+$/, '').replace(/-\d+k$/, '')
  for (const { base } of resident) {
    if (plain === base || plain.startsWith(base) || base.startsWith(plain)) return true
    if (base.includes(plain) || plain.includes(base)) return true
  }
  return false
}

export const LOCAL_RUNTIME_PROFILES: Readonly<Record<string, LocalRuntimeProfile>> = {
  'venice/deepseek-v4-1-flash-uncensored': { contextWindow: 1_000_000, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)', primary: true },
  'venice/deepseek-v4-1-flash-uncensored-ctx-262144-compact-25': { contextWindow: 262144, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-262144-compact-35': { contextWindow: 262144, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-262144-compact-50': { contextWindow: 262144, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-262144-compact-65': { contextWindow: 262144, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-524288-compact-25': { contextWindow: 524288, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-524288-compact-35': { contextWindow: 524288, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-524288-compact-50': { contextWindow: 524288, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-524288-compact-65': { contextWindow: 524288, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-786432-compact-25': { contextWindow: 786432, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-786432-compact-35': { contextWindow: 786432, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-786432-compact-50': { contextWindow: 786432, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-786432-compact-65': { contextWindow: 786432, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-1000000-compact-25': { contextWindow: 1000000, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-1000000-compact-35': { contextWindow: 1000000, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-1000000-compact-50': { contextWindow: 1000000, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/deepseek-v4-1-flash-uncensored-ctx-1000000-compact-65': { contextWindow: 1000000, kvCache: 'engine', family: 'venice-dsv4', displayName: 'DeepSeek V4.1 Flash Uncensored (Venice)' },
  'venice/qwen-3-8-27b': { contextWindow: 262144, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)', primary: true },
  'venice/qwen-3-8-27b-ctx-65536-compact-25': { contextWindow: 65536, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-65536-compact-35': { contextWindow: 65536, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-65536-compact-50': { contextWindow: 65536, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-65536-compact-65': { contextWindow: 65536, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-131072-compact-25': { contextWindow: 131072, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-131072-compact-35': { contextWindow: 131072, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-131072-compact-50': { contextWindow: 131072, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-131072-compact-65': { contextWindow: 131072, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-196608-compact-25': { contextWindow: 196608, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-196608-compact-35': { contextWindow: 196608, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-196608-compact-50': { contextWindow: 196608, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-196608-compact-65': { contextWindow: 196608, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-262144-compact-25': { contextWindow: 262144, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-262144-compact-35': { contextWindow: 262144, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-262144-compact-50': { contextWindow: 262144, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/qwen-3-8-27b-ctx-262144-compact-65': { contextWindow: 262144, kvCache: 'engine', family: 'venice-qwen38', displayName: 'Qwen 3.8 27B (Venice)' },
  'venice/gemma-4-uncensored': { contextWindow: 256000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)', primary: true },
  'venice/gemma-4-uncensored-ctx-64000-compact-25': { contextWindow: 64000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-64000-compact-35': { contextWindow: 64000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-64000-compact-50': { contextWindow: 64000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-64000-compact-65': { contextWindow: 64000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-128000-compact-25': { contextWindow: 128000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-128000-compact-35': { contextWindow: 128000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-128000-compact-50': { contextWindow: 128000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-128000-compact-65': { contextWindow: 128000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-192000-compact-25': { contextWindow: 192000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-192000-compact-35': { contextWindow: 192000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-192000-compact-50': { contextWindow: 192000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-192000-compact-65': { contextWindow: 192000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-256000-compact-25': { contextWindow: 256000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-256000-compact-35': { contextWindow: 256000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-256000-compact-50': { contextWindow: 256000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/gemma-4-uncensored-ctx-256000-compact-65': { contextWindow: 256000, kvCache: 'engine', family: 'venice-gemma4', displayName: 'Gemma 4 Uncensored (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic': { contextWindow: 200000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)', primary: true },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-50000-compact-25': { contextWindow: 50000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-50000-compact-35': { contextWindow: 50000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-50000-compact-50': { contextWindow: 50000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-50000-compact-65': { contextWindow: 50000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-100000-compact-25': { contextWindow: 100000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-100000-compact-35': { contextWindow: 100000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-100000-compact-50': { contextWindow: 100000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-100000-compact-65': { contextWindow: 100000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-150000-compact-25': { contextWindow: 150000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-150000-compact-35': { contextWindow: 150000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-150000-compact-50': { contextWindow: 150000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-150000-compact-65': { contextWindow: 150000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-200000-compact-25': { contextWindow: 200000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-200000-compact-35': { contextWindow: 200000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-200000-compact-50': { contextWindow: 200000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/olafangensan-glm-4.7-flash-heretic-ctx-200000-compact-65': { contextWindow: 200000, kvCache: 'engine', family: 'venice-glm47', displayName: 'GLM 4.7 Flash Heretic (Venice)' },
  'venice/venice-uncensored-role-play': { contextWindow: 128000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored', primary: true },
  'venice/venice-uncensored-role-play-ctx-32000-compact-25': { contextWindow: 32000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-32000-compact-35': { contextWindow: 32000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-32000-compact-50': { contextWindow: 32000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-32000-compact-65': { contextWindow: 32000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-64000-compact-25': { contextWindow: 64000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-64000-compact-35': { contextWindow: 64000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-64000-compact-50': { contextWindow: 64000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-64000-compact-65': { contextWindow: 64000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-96000-compact-25': { contextWindow: 96000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-96000-compact-35': { contextWindow: 96000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-96000-compact-50': { contextWindow: 96000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-96000-compact-65': { contextWindow: 96000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-128000-compact-25': { contextWindow: 128000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-128000-compact-35': { contextWindow: 128000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-128000-compact-50': { contextWindow: 128000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'venice/venice-uncensored-role-play-ctx-128000-compact-65': { contextWindow: 128000, kvCache: 'engine', family: 'venice-roleplay', displayName: 'Venice Role Play Uncensored' },
  'qwen3-4b-gpu/qwen3-4b-instruct-2507': { contextWindow: 16384, kvCache: 'engine', displayName: 'Qwen3 4B Instruct 2507 · Q4_K_M · 2.5 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/huihui-qwen3-4b-abl-q4km': { contextWindow: 16384, kvCache: 'engine', displayName: 'Qwen3 4B Instruct 2507 Abliterated · Q4_K_M · 2.5 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/huihui-qwen35-4b-abl-q4km': { contextWindow: 16384, kvCache: 'engine', displayName: 'Qwen3.5 4B Abliterated · Q4_K_M · 2.7 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/huihui-qwen35-4b-abl-q3km': { contextWindow: 16384, kvCache: 'engine', displayName: 'Qwen3.5 4B Abliterated · Q3_K_M · 2.3 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/qwen35-4b-gsq-q2kxl': { contextWindow: 16384, kvCache: 'engine', displayName: 'Qwen3.5 4B GSQ · Q2_K_XL · 1.9 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/spark-x2.6-4b-unc-gsq-rco': { contextWindow: 16384, kvCache: 'engine', displayName: 'Spark X2.6 4B Uncensored · IQ3_M · 2.3 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/qwen25-coder-15b': { contextWindow: 16384, kvCache: 'engine', displayName: 'Qwen2.5 Coder 1.5B · Q4_K_M · 1.1 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/lfm3-1.7b-instruct': { contextWindow: 16384, kvCache: 'engine', displayName: 'LFM3 1.7B · Q4_K_M · 1.1 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/minicpm5-1b-agentic-tool': { contextWindow: 16384, kvCache: 'engine', displayName: 'MiniCPM5 1B Agentic Tooluse · Q4_K_M · 0.7 GB', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/lfm2.5-1.2b-instruct': { contextWindow: 16384, kvCache: 'engine', displayName: 'LFM2.5 1.2B · Q4_K_M · 0.7 GB', family: 'gpu-shelf', primary: true },
  'cpu-local/lfm2.5-1.2b-instruct': { contextWindow: 32768, kvCache: 'engine', displayName: 'LFM2.5 1.2B (CPU)' },
  'cpu-local/lfm3-1.7b-instruct': { contextWindow: 32768, kvCache: 'engine', displayName: 'LFM3 1.7B (CPU)' },
  'cpu-local/minicpm5-1b-agentic-tool': { contextWindow: 32768, kvCache: 'engine', displayName: 'MiniCPM5 1B Agentic (CPU)' },
  'cpu-local/qwen25-coder-15b': { contextWindow: 32768, kvCache: 'engine', displayName: 'Qwen2.5 Coder 1.5B (CPU)' },
  'cpu-local/qwen3-4b-instruct-2507': { contextWindow: 65536, kvCache: 'engine', displayName: 'Qwen3 4B Instruct 2507 (CPU)' },
  'cpu-local/huihui-qwen3-4b-abl-q4km': { contextWindow: 65536, kvCache: 'engine', displayName: 'Qwen3 4B Abliterated (CPU)' },
  'cpu-local/qwen35-4b-gsq-q2kxl': { contextWindow: 65536, kvCache: 'engine', displayName: 'Qwen3.5 4B GSQ Q2 (CPU)' },
  'cpu-local/huihui-qwen35-4b-abl-q3km': { contextWindow: 65536, kvCache: 'engine', displayName: 'Qwen3.5 4B Abl Q3 (CPU)' },
  'cpu-local/huihui-qwen35-4b-abl-q4km': { contextWindow: 65536, kvCache: 'engine', displayName: 'Qwen3.5 4B Abl Q4 (CPU)' },
  'cpu-local/spark-x2.6-4b-unc-gsq-rco': { contextWindow: 65536, kvCache: 'engine', displayName: 'Spark X2.6 4B Unc (CPU)' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-32k': { contextWindow: 32768, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3', primary: true },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-32k-ctx-32768-compact-25': { contextWindow: 32768, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-32k-ctx-32768-compact-35': { contextWindow: 32768, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-32k-ctx-32768-compact-50': { contextWindow: 32768, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-32k-ctx-32768-compact-65': { contextWindow: 32768, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-64k': { contextWindow: 65536, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-64k-ctx-65536-compact-25': { contextWindow: 65536, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-64k-ctx-65536-compact-35': { contextWindow: 65536, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-64k-ctx-65536-compact-50': { contextWindow: 65536, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-64k-ctx-65536-compact-65': { contextWindow: 65536, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-96k': { contextWindow: 98304, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-96k-ctx-98304-compact-25': { contextWindow: 98304, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-96k-ctx-98304-compact-35': { contextWindow: 98304, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-96k-ctx-98304-compact-50': { contextWindow: 98304, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-96k-ctx-98304-compact-65': { contextWindow: 98304, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-128k': { contextWindow: 131072, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-128k-ctx-131072-compact-25': { contextWindow: 131072, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-128k-ctx-131072-compact-35': { contextWindow: 131072, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-128k-ctx-131072-compact-50': { contextWindow: 131072, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-128k-ctx-131072-compact-65': { contextWindow: 131072, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-192k': { contextWindow: 196608, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-192k-ctx-196608-compact-25': { contextWindow: 196608, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-192k-ctx-196608-compact-35': { contextWindow: 196608, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-192k-ctx-196608-compact-50': { contextWindow: 196608, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-192k-ctx-196608-compact-65': { contextWindow: 196608, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-256k': { contextWindow: 262144, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-256k-ctx-262144-compact-25': { contextWindow: 262144, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-256k-ctx-262144-compact-35': { contextWindow: 262144, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-256k-ctx-262144-compact-50': { contextWindow: 262144, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'cybertiel-mtp/cybertiel-35b-a3b-mtp-256k-ctx-262144-compact-65': { contextWindow: 262144, kvCache: 'engine', family: 'cybertiel-mtp', displayName: 'CyberTiel Coder 35B-A3B MTP', speculative: 'MTP3' },
  'inkling-local/inkling-2-mini-uncensored-vision-32k': { contextWindow: 32_768, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored', primary: true },
  'inkling-local/inkling-2-mini-uncensored-vision-32k-ctx-32768-compact-25': { contextWindow: 32_768, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-32k-ctx-32768-compact-35': { contextWindow: 32_768, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-32k-ctx-32768-compact-50': { contextWindow: 32_768, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-32k-ctx-32768-compact-65': { contextWindow: 32_768, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-64k': { contextWindow: 65_536, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-64k-ctx-65536-compact-25': { contextWindow: 65_536, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-64k-ctx-65536-compact-35': { contextWindow: 65_536, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-64k-ctx-65536-compact-50': { contextWindow: 65_536, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-64k-ctx-65536-compact-65': { contextWindow: 65_536, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-128k': { contextWindow: 131_072, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-128k-ctx-131072-compact-25': { contextWindow: 131_072, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-128k-ctx-131072-compact-35': { contextWindow: 131_072, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-128k-ctx-131072-compact-50': { contextWindow: 131_072, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-128k-ctx-131072-compact-65': { contextWindow: 131_072, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-192k': { contextWindow: 196_608, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-192k-ctx-196608-compact-25': { contextWindow: 196_608, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-192k-ctx-196608-compact-35': { contextWindow: 196_608, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-192k-ctx-196608-compact-50': { contextWindow: 196_608, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-192k-ctx-196608-compact-65': { contextWindow: 196_608, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-240k': { contextWindow: 245_760, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-240k-ctx-245760-compact-25': { contextWindow: 245_760, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-240k-ctx-245760-compact-35': { contextWindow: 245_760, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-240k-ctx-245760-compact-50': { contextWindow: 245_760, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'inkling-local/inkling-2-mini-uncensored-vision-240k-ctx-245760-compact-65': { contextWindow: 245_760, kvCache: 'engine', family: 'inkling2-mini', displayName: 'Inkling 2 Mini Uncensored' },
  'ollama-local/cyber-27b-16k-f16': { contextWindow: 16_384, kvCache: 'f16', family: 'cyber', displayName: 'Qwen 3.8 Cyber', selectableKv: true, speculative: 'MTP2' },
  'ollama-local/cyber-27b': { contextWindow: 65_536, kvCache: 'q8_0', family: 'cyber', displayName: 'Qwen 3.8 Cyber', primary: true, selectableKv: true, speculative: 'MTP2' },
  'ollama-local/cyber-27b-64k-f16': { contextWindow: 65_536, kvCache: 'f16', family: 'cyber', displayName: 'Qwen 3.8 Cyber', selectableKv: true, speculative: 'MTP2' },
  'ollama-local/cyber-27b-128k-q8': { contextWindow: 131_072, kvCache: 'q8_0', family: 'cyber', displayName: 'Qwen 3.8 Cyber', selectableKv: true, speculative: 'MTP2' },
  'ollama-local/cyber-27b-256k-q4': { contextWindow: 262_144, kvCache: 'q4_0', family: 'cyber', displayName: 'Qwen 3.8 Cyber', selectableKv: true, speculative: 'MTP2' },
  'ollama-local/sous-chef-27b:q4_k_m-8k': { contextWindow: 8_192, kvCache: 'f16', family: 'sous-chef', displayName: 'Sous-Chef 27B Q4_K_M' },
  'ollama-local/sous-chef-27b:q4_k_m-16k': { contextWindow: 16_384, kvCache: 'f16', family: 'sous-chef', displayName: 'Sous-Chef 27B Q4_K_M' },
  'ollama-local/sous-chef-27b:q4_k_m-hermes': { contextWindow: 65_536, kvCache: 'f16', family: 'sous-chef', displayName: 'Sous-Chef 27B Q4_K_M', primary: true },
  'ollama-local/sous-chef-27b:q4_k_m-256k': { contextWindow: 262_144, kvCache: 'f16', family: 'sous-chef', displayName: 'Sous-Chef 27B Q4_K_M' },
  'ollama-local/swift-qwen3.8-27b:q3ks-8k': { contextWindow: 8_192, kvCache: 'f16', family: 'swift-text', displayName: 'Swift Qwen 3.8 27B Q3_K_S' },
  'ollama-local/swift-qwen3.8-27b:q3ks-16k': { contextWindow: 16_384, kvCache: 'f16', family: 'swift-text', displayName: 'Swift Qwen 3.8 27B Q3_K_S' },
  'ollama-local/swift-qwen3.8-27b:q3ks-32k': { contextWindow: 32_768, kvCache: 'f16', family: 'swift-text', displayName: 'Swift Qwen 3.8 27B Q3_K_S' },
  'ollama-local/swift-qwen3.8-27b:q3ks-hermes': { contextWindow: 65_536, kvCache: 'f16', family: 'swift-text', displayName: 'Swift Qwen 3.8 27B Q3_K_S', primary: true },
  'ollama-local/hf.co/ukisai/Swift-1.5-Qwen3.8-27B-GGUF:q5_k_m': { contextWindow: 65_536, kvCache: 'q8_0', family: 'swift-q5', displayName: 'Swift Qwen 3.8 27B Q5_K_M', primary: true },
  'ollama-local/swift-qwen3.8-27b:q5k-8k': { contextWindow: 8_192, kvCache: 'q8_0', family: 'swift-q5', displayName: 'Swift Qwen 3.8 27B Q5_K_M' },
  'ollama-local/swift-qwen3.8-27b:q5k-16k': { contextWindow: 16_384, kvCache: 'q8_0', family: 'swift-q5', displayName: 'Swift Qwen 3.8 27B Q5_K_M' },
  'ollama-local/swift-qwen3.8-27b:q5k-32k': { contextWindow: 32_768, kvCache: 'q8_0', family: 'swift-q5', displayName: 'Swift Qwen 3.8 27B Q5_K_M' },
  'ollama-local/swift-qwen3.8-27b:q5k-64k': { contextWindow: 65_536, kvCache: 'q8_0', family: 'swift-q5', displayName: 'Swift Qwen 3.8 27B Q5_K_M' },
  'ollama-local/swift-qwen3.8-27b:q5k-128k-q4': { contextWindow: 131_072, kvCache: 'q4_0', family: 'swift-q5', displayName: 'Swift Qwen 3.8 27B Q5_K_M' },
  'ollama-local/swift-qwen3.8-27b:q5k-256k-q4': { contextWindow: 262_144, kvCache: 'q4_0', family: 'swift-q5', displayName: 'Swift Qwen 3.8 27B Q5_K_M' },
  // Strata Swift: the window is a load parameter of the worker, so each alias
  // is one slider stop and selecting it reloads the engine at that size.
  // Strata DeepSeek V4.1 (local, NVMe): the context window is a server load
  // parameter, so each alias is one slider stop and selecting it reloads the
  // engine at that size. 64K is the honest ceiling on one 32 GB card.
  'strata-dsv41-local/dsv41-strata-local-16k': { contextWindow: 16_384, kvCache: 'engine', family: 'dsv41-local', displayName: 'DeepSeek V4.1 Flash 1017 Uncensored (Strata IQ2_XXS)' },
  'strata-dsv41-local/dsv41-strata-local': { contextWindow: 32_768, kvCache: 'engine', family: 'dsv41-local', displayName: 'DeepSeek V4.1 Flash 1017 Uncensored (Strata IQ2_XXS)', primary: true },
  'strata-dsv41-local/dsv41-strata-local-64k': { contextWindow: 65_536, kvCache: 'engine', family: 'dsv41-local', displayName: 'DeepSeek V4.1 Flash 1017 Uncensored (Strata IQ2_XXS)' },
  'flash-next-swift15-rco/swift-1.5-flash-next-gsq-rco': { contextWindow: 16_384, kvCache: 'int8', family: 'swift15-rco', displayName: 'Swift 1.5 Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_S', primary: true },
  'flash-next-swift15-rco/swift-1.5-flash-next-gsq-rco-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'swift15-rco', displayName: 'Swift 1.5 Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_S' },
  'flash-next-swift15-rco/swift-1.5-flash-next-gsq-rco-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'swift15-rco', displayName: 'Swift 1.5 Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_S' },
  'flash-next-swift15-rco/swift-1.5-flash-next-gsq-rco-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'swift15-rco', displayName: 'Swift 1.5 Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_S' },
  'flash-next-swift15-rco/swift-1.5-flash-next-gsq-rco-192k': { contextWindow: 196_608, kvCache: 'int8', family: 'swift15-rco', displayName: 'Swift 1.5 Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_S' },
  'flash-next-swift15-rco/swift-1.5-flash-next-gsq-rco-256k': { contextWindow: 262_144, kvCache: 'int8', family: 'swift15-rco', displayName: 'Swift 1.5 Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_S' },
  'flash-next-gsq-rco/qwen3.8-flash-next-gsq-rco': { contextWindow: 16_384, kvCache: 'int8', family: 'gsq-rco', displayName: 'Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_XXS', primary: true },
  'flash-next-gsq-rco/qwen3.8-flash-next-gsq-rco-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'gsq-rco', displayName: 'Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_XXS' },
  'flash-next-gsq-rco/qwen3.8-flash-next-gsq-rco-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'gsq-rco', displayName: 'Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_XXS' },
  'flash-next-gsq-rco/qwen3.8-flash-next-gsq-rco-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'gsq-rco', displayName: 'Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_XXS' },
  'flash-next-gsq-rco/qwen3.8-flash-next-gsq-rco-192k': { contextWindow: 196_608, kvCache: 'int8', family: 'gsq-rco', displayName: 'Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_XXS' },
  'flash-next-gsq-rco/qwen3.8-flash-next-gsq-rco-256k': { contextWindow: 262_144, kvCache: 'int8', family: 'gsq-rco', displayName: 'Qwen 3.8 Flash Next GSQ-RCO abliterated IQ3_XXS' },
  'flash-next-coder/qwen3.8-flash-next-coder-iq1_m': { contextWindow: 16_384, kvCache: 'int8', family: 'strata-coder-gateway', displayName: 'Qwen 3.8 Flash Next Coder IQ1_M', primary: true, speculative: 'MTP4' },
  'flash-next-coder/qwen3.8-flash-next-coder-iq1_m-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'strata-coder-gateway', displayName: 'Qwen 3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'flash-next-coder/qwen3.8-flash-next-coder-iq1_m-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'strata-coder-gateway', displayName: 'Qwen 3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'flash-next-coder/qwen3.8-flash-next-coder-iq1_m-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'strata-coder-gateway', displayName: 'Qwen 3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'flash-next-coder/qwen3.8-flash-next-coder-iq1_m-192k': { contextWindow: 196_608, kvCache: 'int8', family: 'strata-coder-gateway', displayName: 'Qwen 3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'flash-next-coder/qwen3.8-flash-next-coder-iq1_m-256k': { contextWindow: 262_144, kvCache: 'int8', family: 'strata-coder-gateway', displayName: 'Qwen 3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'flash-next-uncensored-strata/qwen3.8-flash-next-uncensored-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'uncensored-strata', displayName: 'Qwen 3.8 Flash Next Uncensored IQ3_XXS', primary: true },
  'flash-next-uncensored-strata/qwen3.8-flash-next-uncensored-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'uncensored-strata', displayName: 'Qwen 3.8 Flash Next Uncensored IQ3_XXS' },
  'flash-next-uncensored-strata/qwen3.8-flash-next-uncensored-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'uncensored-strata', displayName: 'Qwen 3.8 Flash Next Uncensored IQ3_XXS' },
  'flash-next-uncensored-strata/qwen3.8-flash-next-uncensored-192k': { contextWindow: 196_608, kvCache: 'int8', family: 'uncensored-strata', displayName: 'Qwen 3.8 Flash Next Uncensored IQ3_XXS' },
  'flash-next-uncensored-strata/qwen3.8-flash-next-uncensored-256k': { contextWindow: 262_144, kvCache: 'int8', family: 'uncensored-strata', displayName: 'Qwen 3.8 Flash Next Uncensored IQ3_XXS' },
  'swift27-strata/swift-27b-iq3_s-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'swift27-strata', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S', primary: true },
  'swift27-strata/swift-27b-iq3_s-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'swift27-strata', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S' },
  'swift27-strata/swift-27b-iq3_s-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'swift27-strata', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S' },
  'swift27-strata/swift-27b-iq3_s-256k': { contextWindow: 262_144, kvCache: 'int8', family: 'swift27-strata', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S' },
  'swift27-fast/swift-27b-fast-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'swift27-fast', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S FAST', primary: true },
  'swift27-fast/swift-27b-fast-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'swift27-fast', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S FAST' },
  'swift27-fast/swift-27b-fast-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'swift27-fast', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S FAST' },
  'swift27-fast/swift-27b-fast-256k': { contextWindow: 262_144, kvCache: 'int8', family: 'swift27-fast', displayName: 'Swift 1.5 Qwen 3.8 27B IQ3_S FAST' },
  'ollama-local/qwen3.8-27b-tfcf735-here-unce:q4km-8k': { contextWindow: 8_192, kvCache: 'q8_0', family: 'tfcf735', displayName: 'Qwen 3.8 27B TFCF735 Heretic NEO-CODER MAX' },
  'ollama-local/qwen3.8-27b-tfcf735-here-unce:q4km-16k': { contextWindow: 16_384, kvCache: 'q8_0', family: 'tfcf735', displayName: 'Qwen 3.8 27B TFCF735 Heretic NEO-CODER MAX' },
  'ollama-local/qwen3.8-27b-tfcf735-here-unce:q4km-32k': { contextWindow: 32_768, kvCache: 'q8_0', family: 'tfcf735', displayName: 'Qwen 3.8 27B TFCF735 Heretic NEO-CODER MAX', primary: true },
  'ollama-local/qwen3.8-27b-tfcf735-here-unce:q4km-64k': { contextWindow: 65_536, kvCache: 'q8_0', family: 'tfcf735', displayName: 'Qwen 3.8 27B TFCF735 Heretic NEO-CODER MAX' },
  'ollama-local/qwen3.8-27b-tfcf735-here-unce:q4km-128k': { contextWindow: 131_072, kvCache: 'q8_0', family: 'tfcf735', displayName: 'Qwen 3.8 27B TFCF735 Heretic NEO-CODER MAX' },
  'ollama-local/qwen3.8-27b-tfcf735-here-unce:q4km-256k': { contextWindow: 262_144, kvCache: 'q8_0', family: 'tfcf735', displayName: 'Qwen 3.8 27B TFCF735 Heretic NEO-CODER MAX' },
  'ollama-local/swift-1.5-iq3_s-abliterated': { contextWindow: 32_768, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)', primary: true },
  'ollama-local/swift-1.5-iq3_s-abliterated-ctx-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)' },
  'ollama-local/swift-1.5-iq3_s-abliterated-ctx-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)' },
  'ollama-local/swift-1.5-iq3_s-abliterated-ctx-90k': { contextWindow: 92_160, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)' },
  'ollama-local/swift-1.5-iq3_s-abliterated-ctx-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)' },
  'ollama-local/swift-1.5-iq3_s-abliterated-ctx-150k': { contextWindow: 153_600, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)' },
  'ollama-local/swift-1.5-iq3_s-abliterated-ctx-200k': { contextWindow: 204_800, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)' },
  'ollama-local/swift-1.5-iq3_s-abliterated-ctx-262k': { contextWindow: 262_144, kvCache: 'int8', family: 'swift15-strata', displayName: 'Swift 1.5 Qwen3.8 Flash Next IQ3_S GSQ-RCO abliterated (Strata)' },
  'ollama-local/qwen3.8-27b-uncensored:iq3_s-8k': { contextWindow: 8_192, kvCache: 'f16', family: 'qwen38-iq3', displayName: 'Qwen 3.8 27B Uncensored IQ3_S' },
  'ollama-local/qwen3.8-27b-uncensored:iq3_s': { contextWindow: 262_144, kvCache: 'f16', family: 'qwen38-iq3', displayName: 'Qwen 3.8 27B Uncensored IQ3_S', primary: true },
  'ollama-local/qwen3.6-35b-a3b-uncensored:q4_k_m': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen36-uncensored', displayName: 'Qwen 3.6 35B-A3B Uncensored', primary: true },
  'ollama-local/qwen3.6-35b-a3b-uncensored:q4_k_m-compact-60': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen36-uncensored', displayName: 'Qwen 3.6 35B-A3B Uncensored' },
  'ollama-local/qwen3.6-35b-a3b-uncensored:q4_k_m-compact-65': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen36-uncensored', displayName: 'Qwen 3.6 35B-A3B Uncensored' },
  'ollama-local/qwen3.6-35b-a3b-uncensored:q4_k_m-compact-70': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen36-uncensored', displayName: 'Qwen 3.6 35B-A3B Uncensored' },
  'ollama-local/nanbeige4.3-33b-cybersec-abliterated:q4_k_m-16k': { contextWindow: 16_384, kvCache: 'f16', family: 'nanbeige43', displayName: 'Nanbeige 4.3 33B Cybersec Abliterated Q4_K_M' },
  'ollama-local/nanbeige4.3-33b-cybersec-abliterated:q4_k_m': { contextWindow: 24_576, kvCache: 'f16', family: 'nanbeige43', displayName: 'Nanbeige 4.3 33B Cybersec Abliterated Q4_K_M', primary: true },
  'ollama-local/nanbeige4.3-33b-cybersec-abliterated:q4_k_m-32k': { contextWindow: 32_768, kvCache: 'f16', family: 'nanbeige43', displayName: 'Nanbeige 4.3 33B Cybersec Abliterated Q4_K_M' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100', primary: true },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-32768': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-32768-compact-25': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-32768-compact-35': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-32768-compact-50': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-32768-compact-65': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-49152': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-49152-compact-25': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-49152-compact-35': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-49152-compact-50': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-49152-compact-65': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-65536': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-65536-compact-25': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-65536-compact-35': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-65536-compact-50': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-gpu/qwen35-4b-3dcoder-gpu:ctx-65536-compact-65': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — V100' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU', primary: true },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:cpu': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU (beside Maya)' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-32768': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU (beside Maya)', primary: true },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-32768-compact-25': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-32768-compact-35': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-32768-compact-50': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-32768-compact-65': { contextWindow: 32_768, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-49152': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-49152-compact-25': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-49152-compact-35': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-49152-compact-50': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-49152-compact-65': { contextWindow: 49_152, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-65536': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-65536-compact-25': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-65536-compact-35': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-65536-compact-50': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'qwen35-3dcoder-local/qwen35-4b-3dcoder:ctx-65536-compact-65': { contextWindow: 65_536, kvCache: 'f16', family: 'qwen35-3dcoder-cpu', displayName: 'Qwen 3.5 4B 3D-Coder Q6_K — CPU' },
  'ollama-local/qwen3.8-flash-next-coder-iq1_m': { contextWindow: 131_072, kvCache: 'int8', family: 'strata-coder', displayName: 'Qwen3.8 Flash Next Coder IQ1_M', primary: true, speculative: 'MTP4' },
  'ollama-local/qwen3.8-flash-next-coder-iq1_m-compact-25': { contextWindow: 131_072, kvCache: 'int8', family: 'strata-coder', displayName: 'Qwen3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'ollama-local/qwen3.8-flash-next-coder-iq1_m-compact-35': { contextWindow: 131_072, kvCache: 'int8', family: 'strata-coder', displayName: 'Qwen3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'ollama-local/qwen3.8-flash-next-coder-iq1_m-compact-50': { contextWindow: 131_072, kvCache: 'int8', family: 'strata-coder', displayName: 'Qwen3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'ollama-local/qwen3.8-flash-next-coder-iq1_m-compact-65': { contextWindow: 131_072, kvCache: 'int8', family: 'strata-coder', displayName: 'Qwen3.8 Flash Next Coder IQ1_M', speculative: 'MTP4' },
  'qwen-vision-local/qwen3.5-35b-a3b-uncensored-vision': { contextWindow: 16_084, kvCache: 'q8_0' },
  'qwen-vision-local/qwen3.6-35b-a3b-uncensored-vision': { contextWindow: 16_084, kvCache: 'q8_0' },
  'qwen-vision-local/qwen3.8-27b-uncensored-vision-64k': { contextWindow: 65_536, kvCache: 'q4_0', family: 'qwen38-q5-vision', displayName: 'Qwen 3.8 27B Uncensored Q5_K_P — Vision' },
  'qwen-vision-local/qwen3.8-27b-uncensored-vision': { contextWindow: 262_144, kvCache: 'q4_0', family: 'qwen38-q5-vision', displayName: 'Qwen 3.8 27B Uncensored Q5_K_P — Vision', primary: true },
  'qwen-vision-local/qwen3.8-27b-q4-k-m-vision-64k': { contextWindow: 65_536, kvCache: 'q4_0', family: 'qwen38-q4km-vision', displayName: 'Qwen 3.8 27B Q4_K_M — Vision' },
  'qwen-vision-local/qwen3.8-27b-q4-k-m-vision': { contextWindow: 262_144, kvCache: 'q4_0', family: 'qwen38-q4km-vision', displayName: 'Qwen 3.8 27B Q4_K_M — Vision', primary: true },
  'qwen-vision-local/qwen3.8-27b-q4-k-s-vision-64k': { contextWindow: 65_536, kvCache: 'q4_0', family: 'qwen38-q4ks-vision', displayName: 'Qwen 3.8 27B Q4_K_S — Vision' },
  'qwen-vision-local/qwen3.8-27b-q4-k-s-vision': { contextWindow: 524_288, kvCache: 'q4_0', family: 'qwen38-q4ks-vision', displayName: 'Qwen 3.8 27B Q4_K_S — Vision', primary: true },
  'qwen-vision-local/swift-qwen3.8-27b-q3-k-s-vision-8k': { contextWindow: 8_192, kvCache: 'q4_0', family: 'swift-vision', displayName: 'Swift Qwen 3.8 27B Q3_K_S — Vision', speculative: 'MTP2' },
  'qwen-vision-local/swift-qwen3.8-27b-q3-k-s-vision-16k': { contextWindow: 16_384, kvCache: 'q4_0', family: 'swift-vision', displayName: 'Swift Qwen 3.8 27B Q3_K_S — Vision', speculative: 'MTP2' },
  'qwen-vision-local/swift-qwen3.8-27b-q3-k-s-vision-32k': { contextWindow: 32_768, kvCache: 'q4_0', family: 'swift-vision', displayName: 'Swift Qwen 3.8 27B Q3_K_S — Vision', speculative: 'MTP2' },
  'qwen-vision-local/swift-qwen3.8-27b-q3-k-s-vision-64k': { contextWindow: 65_536, kvCache: 'q4_0', family: 'swift-vision', displayName: 'Swift Qwen 3.8 27B Q3_K_S — Vision', speculative: 'MTP2' },
  'qwen-vision-local/swift-qwen3.8-27b-q3-k-s-vision-256k': { contextWindow: 262_144, kvCache: 'q4_0', family: 'swift-vision', displayName: 'Swift Qwen 3.8 27B Q3_K_S — Vision', primary: true, speculative: 'MTP2' },
  'qwen-vision-local/qwen3.8-27b-iq3-s-vision-8k': { contextWindow: 8_192, kvCache: 'q4_0', family: 'qwen38-iq3-vision', displayName: 'Qwen 3.8 27B IQ3_S — Vision', speculative: 'MTP2' },
  'qwen-vision-local/qwen3.8-27b-iq3-s-vision-64k': { contextWindow: 65_536, kvCache: 'q4_0', family: 'qwen38-iq3-vision', displayName: 'Qwen 3.8 27B IQ3_S — Vision', primary: true, speculative: 'MTP2' },
  'ninfer-v100/qwen3.8-27b-nvfp4-16k': { contextWindow: 16_384, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4-32k': { contextWindow: 32_768, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4-64k': { contextWindow: 65_536, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4-128k': { contextWindow: 131_072, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4': { contextWindow: 262_144, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', primary: true, speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4-215k-compact-25': { contextWindow: 262_144, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4-215k-compact-35': { contextWindow: 262_144, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4-215k-compact-50': { contextWindow: 262_144, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'ninfer-v100/qwen3.8-27b-nvfp4-215k-compact-65': { contextWindow: 262_144, kvCache: 'int8', family: 'ninfer-nvfp4', displayName: 'Huihui Qwen 3.8 27B Abliterated NVFP4 — NInfer V100', speculative: 'MTP5' },
  'qwen3-4b-gpu/qwen3-4b-abl-gpu-8k': { contextWindow: 8_192, kvCache: 'engine', displayName: 'Qwen3.5 4B Abliterated (GPU)', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/qwen3-4b-abl-gpu-16k': { contextWindow: 16_384, kvCache: 'engine', displayName: 'Qwen3.5 4B Abliterated (GPU)', family: 'gpu-shelf', primary: true },
  'qwen3-4b-gpu/qwen3-4b-abl-gpu-32k': { contextWindow: 32_768, kvCache: 'engine', displayName: 'Qwen3.5 4B Abliterated (GPU)', primary: true, family: 'gpu-shelf' },
  'onecat-v100-think/qwen36-awq-v100-mtp3': { contextWindow: 32_768, kvCache: 'f16', speculative: 'MTP3' },
  'onecat-v100-fast/qwen36-awq-v100-mtp3': { contextWindow: 32_768, kvCache: 'f16', speculative: 'MTP3' },
  'humming-v100-gsq/qwen3.8-27b-3bit-gsq-v100': { contextWindow: 16_384, kvCache: 'f16' },
  'flash-next-local/qwen3.8-flash-next-uncensored-q4-k-m': { contextWindow: 16_384, kvCache: 'f16' },
}

function runtimeProfile(provider: string, model: { id: string; contextWindow?: number }): LocalRuntimeProfile {
  const explicit = LOCAL_RUNTIME_PROFILES[`${provider}/${model.id}`]
  if (explicit !== undefined) return explicit
  // Variant ids are settings, not models: inherit the base row's identity and
  // take context/compaction from the id. Parsing here is what lets a model
  // that nobody registered in the table still collapse and expose sliders.
  const variant = parseVariant(model.id)
  if (variant !== null) {
    const base = LOCAL_RUNTIME_PROFILES[`${provider}/${variant.base}`]
    return {
      ...(base ?? {}),
      contextWindow: variant.context ?? base?.contextWindow ?? model.contextWindow ?? 0,
      kvCache: base?.kvCache ?? (provider === 'ollama-local' ? 'f16' : 'engine'),
      ...(base?.family === undefined ? { family: `variant:${provider}:${variant.base}` } : {}),
    }
  }
  return {
    contextWindow: model.contextWindow ?? 0,
    kvCache: provider === 'ollama-local' ? 'f16' : 'engine',
  }
}

/** Table ids per provider, cached: the table is module-static. */
const TABLE_IDS = new Map<string, string[]>()
function tableIds(provider: string): string[] {
  const cached = TABLE_IDS.get(provider)
  if (cached !== undefined) return cached
  const prefix = `${provider}/`
  const ids = Object.keys(LOCAL_RUNTIME_PROFILES)
    .filter(key => key.startsWith(prefix))
    .map(key => key.slice(prefix.length))
  TABLE_IDS.set(provider, ids)
  return ids
}

/**
 * Row identity for one provider's catalog: the declared weight family when
 * there is one, otherwise the base id resolved against that provider's own
 * ids, so a bare `-16k` only counts as a variant when its base is really
 * listed beside it.
 * @param provider - provider group id.
 * @param models - the provider's models.
 * @returns identity by model id.
 */
function identityMap(provider: string, models: readonly ModelCatalogModel[]): Map<string, string> {
  const known = new Set(models.map(model => model.id))
  return new Map(models.map((model) => {
    const family = LOCAL_RUNTIME_PROFILES[`${provider}/${model.id}`]?.family
    return [model.id, family ?? variantBase(model.id, known)]
  }))
}

/** Trailing deployment context in a label: `(32K)`, `· 64K context`, `(Ollama · 8K)`. */
const LABEL_CONTEXT = /\s*[\u00b7(]\s*\d+\s*k\b[^)]*\)?\s*$/i

/**
 * Fold rows that read as the same model once the deployment context is taken
 * off the label. The catalog lists one row per context window and per
 * deployment, and two rows can even carry the same name; the picker shows one
 * row per model and offers the windows as the context slider.
 * @param models - rows of one provider, in catalog order.
 * @param labelOf - rendered label of a row.
 * @returns the first row of each label.
 */
function dedupeByLabel<T extends { id: string }>(models: readonly T[], labelOf: (model: T) => string): T[] {
  const seen = new Set<string>()
  const kept: T[] = []
  for (const model of models) {
    const key = labelOf(model).replace(LABEL_CONTEXT, '').replace(/\s+/g, ' ').trim().toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(model)
  }
  return kept
}

function displayModelName(provider: string, model: ModelCatalogModel): string {
  return describeModel(provider, model.id, runtimeProfile(provider, model).displayName, model.name)
}

/** Synthetic group id of the starred section; no provider carries this id. */
const FAVORITES_GROUP = '__favorites__'

/** Locale key naming how firmly a card's provenance was established. */
const VERIFICATION_KEY: Readonly<Record<CardVerification, ModelKey>> = {
  sha256: 'card.verifiedSha256',
  size: 'card.verifiedSize',
  declared: 'card.verifiedDeclared',
  derived: 'card.verifiedDerived',
  upstream: 'card.verifiedUpstream',
}

function sameDisplayedModel(
  identities: Map<string, string>,
  provider: string,
  model: string,
  current: ModelSelection | null,
): boolean {
  if (current === null || current.provider !== provider) return false
  return identities.get(current.model) === identities.get(model)
}

function tokenLabel(tokens: number | undefined): string {
  if (tokens === undefined) return '—'
  if (tokens === 215_040) return '215K'
  if (tokens >= 1024 && tokens % 1024 === 0) return `${String(tokens / 1024)}K`
  return new Intl.NumberFormat().format(tokens)
}

function kvLabel(cache: KvCache): string {
  if (cache === 'f16') return 'F16'
  if (cache === 'q8_0') return 'Q8'
  if (cache === 'q4_0') return 'Q4'
  if (cache === 'int8') return 'INT8'
  return 'Engine'
}

const OUTPUT_TOKEN_STEPS = [512, 1_024, 2_048, 4_096, 8_192, 16_384, 32_768, 65_536, 131_072, 262_144]
/** Ladder used when the catalog snapshot does not spell the shipped steps out. */
const GENERIC_COMPACTION_STEPS = [25, 35, 50, 65] as const

function outputTokenChoices(maxTokens: number | undefined): number[] {
  if (maxTokens === undefined) return []
  const choices = OUTPUT_TOKEN_STEPS.filter(value => value <= maxTokens)
  if (!choices.includes(maxTokens)) choices.push(maxTokens)
  return choices
}

/** Unplaced portal card: hidden but laid out at a fixed origin so offsetWidth/offsetHeight are real (Menu primitive's measure pass). */
const MEASURE_STYLE: CSSProperties = { visibility: 'hidden', left: 0, top: 0 }

/**
 * Render the composer model seat.
 * @param props - owner share (locked) + injected face (shared directory
 * store/verbs) + the standard locale seat.
 * @returns the trigger and, while open, the model, effort, and runtime settings menu.
 */
export function ModelSelect(
  { locked, available, directory, load, compact, select, t }:
  ModelSelectInjected & { locked: boolean } & PropsLocale<'model'>,
) {
  const state = useSyncExternalStore(
    fn => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  const [open, setOpen] = useState(false)
  const [pane, setPane] = useState<Pane>('root')
  const [query, setQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState<number | null>(null)
  const [selectionFocus, setSelectionFocus] = useState(false)
  const [compacting, setCompacting] = useState(false)
  // The in-menu error strip serves catalog loads (its Retry re-runs the
  // load); a rejected SELECTION announces through the transient toast
  // instead, so the strip renders only while the latest failure-capable
  // action was a load.
  const lastActionRef = useRef<'load' | 'select'>('load')
  const [toast, setToast] = useState<{ seq: number; text: string } | null>(null)
  const toastSeq = useRef(0)
  const favoriteKeys = useFavoriteKeys()
  const favorites = useMemo(() => new Set(favoriteKeys), [favoriteKeys])
  /** Open row context menu: pointer position plus the row it belongs to. */
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null)
  const rowMenuRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const groupsRef = useRef<HTMLDivElement | null>(null)
  const [menuPos, setMenuPos] = useState<CSSProperties | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()

  const residentModels = useResidentModels()
  const catalogGroups = useMemo(() => orderModelProviders(state.groups), [state.groups])
  // Row identity per provider, computed once per catalog snapshot: collapsing
  // and highlighting both read it, and the bare `-16k` spelling needs the
  // provider's own id set to be recognised as a variant at all.
  const identities = useMemo(() => {
    const map = new Map<string, string>()
    for (const group of catalogGroups) {
      for (const [modelId, identity] of identityMap(group.id, group.models)) map.set(modelId, identity)
    }
    return map
  }, [catalogGroups])
  const catalogChoices = useMemo(() => catalogGroups.flatMap(group =>
    group.models.map(model => ({
      group,
      model,
      selection: {
        provider: group.id,
        model: model.id,
        ...model.reasoning?.defaultEffort === undefined
          ? {}
          : { reasoningEffort: model.reasoning.defaultEffort },
      } satisfies ModelSelection,
    }))), [catalogGroups])
  // Context/KV/compaction profiles are implementation choices, not separate
  // model identities. One row per base id, with the parts offered as sliders
  // below: collapsing by parsed base is what keeps an unregistered model from
  // leaking every one of its variants into the list.
  const groups = useMemo(() => catalogGroups.map(group => ({
    ...group,
    // A declared family is the stronger identity: some families bake their
    // context into the name (`-128k`), so parsing alone would split them.
    models: dedupeByLabel(
      collapse(group.models, model => identities.get(model.id) ?? model.id),
      model => displayModelName(group.id, model),
    ),
  })), [catalogGroups])
  const choices = useMemo(() => groups.flatMap(group =>
    group.models.map(model => ({
      group,
      model,
      selection: {
        provider: group.id,
        model: model.id,
        ...model.reasoning?.defaultEffort === undefined
          ? {}
          : { reasoningEffort: model.reasoning.defaultEffort },
      } satisfies ModelSelection,
    }))), [groups])
  const showSearch = choices.length > 4
  // Starred models float into their own leading section and leave their
  // provider group, so a favorite sits one glance away and unstarring returns
  // it to where the catalog put it.
  const sectionedGroups = useMemo(() => {
    const keyOf = (provider: string, model: ModelCatalogModel): string =>
      favoriteKey(provider, model.id, runtimeProfile(provider, model).family)
    const starred = choices.filter(choice => favorites.has(keyOf(choice.group.id, choice.model)))
    const starredKeys = new Set(starred.map(choice => keyOf(choice.group.id, choice.model)))
    const providers = groups.map(group => ({
      id: group.id,
      name: group.name,
      rows: group.models
        .filter(model => !starredKeys.has(keyOf(group.id, model)))
        .map(model => ({ provider: group.id, model })),
    }))
    const sections = starred.length === 0
      ? []
      : [{ id: FAVORITES_GROUP, name: '', rows: starred.map(choice => ({
        provider: choice.group.id, model: choice.model,
      })) }]
    return [...sections, ...providers].filter(group => group.rows.length > 0)
  }, [choices, favorites, groups])
  const filteredGroups = useMemo(() => {
    const needle = showSearch ? query.trim() : ''
    return sectionedGroups.map((group) => {
      const ranked = rankByName(group.rows.map(row => row.model), needle)
      const order = new Map(ranked.map((model, at) => [model, at]))
      return {
        ...group,
        rows: group.rows
          .filter(row => order.has(row.model))
          .sort((left, right) => (order.get(left.model) ?? 0) - (order.get(right.model) ?? 0)),
      }
    }).filter(group => group.rows.length > 0)
  }, [sectionedGroups, query, showSearch])
  const visibleModels = useMemo(() => filteredGroups.flatMap(group => group.rows.map(row => ({
    provider: row.provider, model: row.model.id,
  }))), [filteredGroups])
  const currentVisibleIndex = visibleModels.findIndex(model =>
    sameDisplayedModel(identities, model.provider, model.model, state.current))
  const activeModelIndex = Math.min(highlightedIndex ?? Math.max(0, currentVisibleIndex), visibleModels.length - 1)
  // Opening the picker should land on what is actually loaded, not on the
  // session's configured model: those differ whenever a route was switched
  // outside the picker, and the resident one is what the next token uses.
  const openLandedRef = useRef(false)
  useEffect(() => {
    if (!open) { openLandedRef.current = false; return }
    if (openLandedRef.current) return
    openLandedRef.current = true
    if (residentModels.length === 0) return
    const target = visibleModels.findIndex(model => isResidentRow(residentModels, model.provider, model.model))
    if (target >= 0) setHighlightedIndex(target)
  }, [open, residentModels, visibleModels])
  // The selected row is matched by identity, not by id: a slider may have
  // synthesised a variant id the catalog no longer lists, and the base row is
  // still the right carrier for its effort and output metadata.
  const selectedIndex = state.current === null ? -1 : (() => {
    const provider = state.current?.provider
    const exact = catalogChoices.findIndex(choice =>
      choice.selection.provider === provider && choice.selection.model === state.current?.model)
    if (exact >= 0) return exact
    const selected = state.current?.model ?? ''
    const identity = identities.get(selected) ?? selected
    return catalogChoices.findIndex(choice => choice.selection.provider === provider
      && (identities.get(choice.selection.model) ?? choice.selection.model) === identity)
  })()
  const currentChoice = catalogChoices[selectedIndex]
  // Resolve the runtime from the *selected* id so the settings show the
  // deployed context rather than the base row's default.
  const currentRuntime = state.current === null
    ? undefined
    : runtimeProfile(state.current.provider, {
      id: state.current.model,
      // Carry the catalog's window as the fallback for a synthesised id the
      // table does not describe.
      ...currentChoice?.model.contextWindow === undefined
        ? {}
        : { contextWindow: currentChoice.model.contextWindow },
    })
  // The slider options come from the runtime table, not the catalog: the table
  // still describes every deployed context and compaction step, while the
  // catalog lists one row per model.
  const runtimeProfiles = useMemo(() => {
    if (state.current === null || currentRuntime === undefined) return []
    const { provider, model } = state.current
    const identity = identities.get(model) ?? model
    const known = new Set(tableIds(provider))
    return tableIds(provider)
      .filter(id => (LOCAL_RUNTIME_PROFILES[`${provider}/${id}`]?.family ?? variantBase(id, known)) === identity)
      .map(id => ({ id }))
  }, [currentRuntime, identities, state.current])
  const contextChoices = [...new Set(runtimeProfiles.map(model => runtimeProfile(state.current?.provider ?? '', model).contextWindow)
    .filter(value => value > 0))].sort((a, b) => a - b)
  // The 3D-Coder routes are registered without catalog efforts; Qwen's chat
  // template still takes the same enable_thinking switch as its siblings, so
  // offer Off/High rather than an empty Effort pane.
  const reasoning = currentChoice?.model.reasoning ?? (currentRuntime?.family?.startsWith('qwen35-3dcoder') === true
    ? { efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }] }
    : undefined)
  const effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort
  const effortLabel = reasoning === undefined
    ? state.retainedEffort
    : effectiveEffort === undefined
      ? t('effort.providerDefault')
      : reasoning.efforts.find(level => level.id === effectiveEffort)?.name ?? effectiveEffort
  const effortChoices = useMemo<readonly EffortChoice[]>(() => reasoning === undefined
    ? []
    : [
      ...reasoning.defaultEffort === undefined
        ? [{ key: 'provider-default', effort: undefined, label: t('effort.providerDefault') }]
        : [],
      ...reasoning.efforts.map((effort: ModelReasoningEffort) => ({
        key: `effort:${effort.id}`,
        effort: effort.id,
        label: effort.name,
      })),
    ], [reasoning, t])
  const kvChoices = currentRuntime?.selectableKv !== true ? [] : [...new Set(runtimeProfiles
    .filter(model => runtimeProfile(state.current?.provider ?? '', model).contextWindow === currentRuntime.contextWindow)
    .map(model => runtimeProfile(state.current?.provider ?? '', model).kvCache))]
  const contextWindow = currentRuntime?.contextWindow ?? currentChoice?.model.contextWindow
  // Offer the ordinary ladder whenever the deployment ships a subset of it, so
  // a thin snapshot (two live steps) still slides across the familiar range and
  // snaps to whatever exists. A family with its own scale (Qwen 3.6's 60/65/70)
  // keeps that scale instead.
  const compactionSteps: readonly number[] = useMemo(() => {
    const shipped = [...new Set(runtimeProfiles
      .map(model => parseVariant(model.id)?.percent)
      .filter((value): value is number => value !== undefined))]
      .sort((left, right) => left - right)
    if (shipped.length < 2) return GENERIC_COMPACTION_STEPS
    return shipped.every(step => GENERIC_COMPACTION_STEPS.includes(step as 25 | 35 | 50 | 65))
      ? GENERIC_COMPACTION_STEPS
      : shipped
  }, [runtimeProfiles])
  // The local Maya worker (Qwen4-35B) is re-contexted by restarting its unit: its engine takes --max-context
  // at load, so the window is a deployment choice, not a per-request one. The host half of the ripple-ctx
  // plugin owns that (GET/POST /dsh-ctx/state|set); this slider is its face in the settings pane.
  const [mayaContext, setMayaContext] = useState<number | null>(null)
  const [mayaBusy, setMayaBusy] = useState(false)
  const [mayaNote, setMayaNote] = useState<string | null>(null)
  const mayaSelected = state.current?.provider === 'maya-qwen4-local'
    || state.current?.provider === 'maya-dsv41-local'
    || state.current?.provider === 'maya-coder-local'
  useEffect(() => {
    if (!mayaSelected) return
    let live = true
    const read = async (): Promise<void> => {
      try {
        const response = await fetch('/dsh-ctx/state', { cache: 'no-store' })
        const body = await response.json() as { models?: Array<{ name: string; context?: number; maya?: boolean }> }
        const wanted = state.current?.model ?? ''
        const entry = (body.models ?? []).find(model => model.maya === true && model.name === wanted)
          ?? (body.models ?? []).find(model => model.maya === true)
        if (live) setMayaContext(entry?.context ?? null)
      } catch { /* the host route is absent: no slider */ }
    }
    void read()
    const timer = setInterval(() => { void read() }, 20_000)
    return () => { live = false; clearInterval(timer) }
  }, [mayaSelected])
  const chooseMayaContext = useCallback((tokens: number): void => {
    keepOpenRef.current = true
    setMayaBusy(true)
    setMayaNote(null)
    void fetch('/dsh-ctx/set', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: state.current?.model ?? 'qwen4-35b-a3b-heretic', tokens }),
    })
      .then(async (response) => {
        const body = await response.json() as { error?: string }
        if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`)
        setMayaContext(tokens)
        setMayaNote(`reloading at ${tokenLabel(tokens)} — the engine restarts, ~90 s`)
      })
      .catch((error: unknown) => setMayaNote(error instanceof Error ? error.message : String(error)))
      .finally(() => { setMayaBusy(false) })
  }, [])
  // 20,480 is the MTP ceiling: at or below it the drafter runs (47.6 tok/s), above it the engine
  // skips it and decodes one token per step. It is first in the ladder for that reason.
  const mayaContextSteps = [20_480, 32_768, 65_536, 131_072, 262_144, 524_288, 1_048_576]
  const hasMayaContextControl = mayaSelected && mayaContext !== null

  const hasCompactionControl = compactionSteps.length > 1
  const compactionPercent = parseVariant(state.current?.model ?? '')?.percent
    ?? compactionSteps[Math.floor(compactionSteps.length / 2)] ?? 50
  const maxOutput = state.current?.maxTokens ?? currentChoice?.model.maxTokens
  const maxOutputChoices = outputTokenChoices(currentChoice?.model.maxTokens)
  const settingsSummary = currentRuntime === undefined
    ? tokenLabel(contextWindow)
    : `${tokenLabel(contextWindow)} · ${kvLabel(currentRuntime.kvCache)} KV`
  const { pending } = state
  const busy = pending !== null || compacting

  const reload = (): void => {
    lastActionRef.current = 'load'
    load()
  }

  const forceCompact = (): void => {
    if (compact === undefined) return
    setCompacting(true)
    close(true)
    void compact().then((message) => {
      toastSeq.current += 1
      setToast({ seq: toastSeq.current, text: message })
    }).catch((error: unknown) => {
      toastSeq.current += 1
      setToast({
        seq: toastSeq.current,
        text: t('compact.error', { message: error instanceof Error ? error.message : String(error) }),
      })
    }).finally(() => { setCompacting(false) })
  }

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: MouseEvent): void => {
      // The portaled card is outside the trigger subtree; check both.
      if (rootRef.current?.contains(event.target as Node) === true) return
      if (menuRef.current?.contains(event.target as Node) === true) return
      if (rowMenuRef.current?.contains(event.target as Node) === true) return
      setOpen(false)
    }
    document.addEventListener('mousedown', closeOutside)
    return () => { document.removeEventListener('mousedown', closeOutside) }
  }, [open])

  useLayoutEffect(() => {
    if (!showSearch) {
      setQuery('')
      setHighlightedIndex(null)
    }
  }, [showSearch])

  // Row refs are positional and only fire on mount, so a state-only re-render
  // leaves them pointing at whatever the last mount wrote, and a pane switch
  // leaves holes from the detach writes. Rebuild the list from the DOM every
  // commit, after the refs, so anything walking or targeting those positions
  // sees the rows that are actually mounted. The render body deliberately does
  // not clear the array: a render whose commit has not flushed yet would
  // otherwise leave it empty for a handler that runs in between.
  useLayoutEffect(() => {
    itemRefs.current = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"], [role="menuitemradio"]') ?? [],
    )
  })

  // Pane switches unmount the focused row; restore focus inside the menu so
  // keyboard navigation remains available.
  const paneFocus = useRef<'drill' | Exclude<Pane, 'root'> | null>(null)
  const previousShowSearch = useRef(showSearch)
  useEffect(() => {
    const changedSearchMode = previousShowSearch.current !== showSearch
    previousShowSearch.current = showSearch
    const intent = paneFocus.current ?? (changedSearchMode && pane === 'model' ? 'drill' : null)
    paneFocus.current = null
    if (!open || intent === null) return
    if (intent === 'drill') {
      if (pane === 'model' && showSearch) {
        searchRef.current?.focus()
        return
      }
      // The checked row is the value in use; a pane without one opens on its
      // first row.
      const checked = menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]:not([disabled])')
      const target = checked ?? itemRefs.current.find(item => item !== null && !item.disabled)
      // Rows a selection in flight disabled cannot take the keyboard; the
      // trigger does, so the card's keys still reach the menu.
      ;(target ?? triggerRef.current)?.focus()
      return
    }
    const cellIndex = intent === 'model' ? 0 : intent === 'effort' ? 1 : reasoning === undefined ? 1 : 2
    const cell = itemRefs.current[cellIndex]
    ;(cell !== null && cell !== undefined && !cell.disabled ? cell : triggerRef.current)?.focus()
  }, [open, pane, reasoning, showSearch])

  useEffect(() => {
    const viewport = groupsRef.current
    if (viewport === null) return
    return observeStickyMenuGroups(viewport)
  }, [available, open, pane, filteredGroups])

  useLayoutEffect(() => {
    if (open && pane === 'model' && activeModelIndex >= 0) {
      itemRefs.current[activeModelIndex]?.scrollIntoView({ block: 'nearest' })
    }
  }, [open, pane, activeModelIndex, visibleModels])

  // Portaled placement (the Menu primitive's portal rules: fixed from the
  // anchor rect, measured before paint, clamped inside the viewport): above
  // the trigger, right edges aligned. Depends on pane and directory state
  // because pane switches and async catalog loads resize the card.
  /* jscpd:ignore-start -- deliberate mirror of ui-primitives useAnchoredPosition:
     that hook only places from the anchor's LEFT edge, while this card aligns
     right edges (x = rect.right - width), so the measure-and-clamp plumbing repeats. */
  useLayoutEffect(() => {
    if (!open) { setMenuPos(null); return }
    const place = (): void => {
      /* v8 ignore next 2 -- the trigger ref is attached whenever the menu is open. */
      const rect = triggerRef.current?.getBoundingClientRect()
      if (rect === undefined) return
      const MARGIN = 12
      const lw = menuRef.current?.offsetWidth ?? 0
      const lh = menuRef.current?.offsetHeight ?? 0
      let x = rect.right - lw
      let y = rect.top - 8 - lh
      if (lw > 0) x = Math.min(Math.max(x, MARGIN), window.innerWidth - lw - MARGIN)
      if (lh > 0) y = Math.min(Math.max(y, MARGIN), window.innerHeight - lh - MARGIN)
      // Scrolling the list fires this on every frame; an unchanged position must
      // not re-render, or the scroll and the placement chase each other.
      setMenuPos(current => current?.left === x && current.top === y ? current : { left: x, top: y })
    }
    // First run measures the hidden pre-render (same commit as `open`), so
    // the card lands placed before anything paints.
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, pane, state, query])
  /* jscpd:ignore-end */

  if (!available) return null

  const show = (): void => {
    setSelectionFocus(false)
    triggerRef.current?.focus()
    setQuery('')
    setHighlightedIndex(null)
    if (state.current === null) paneFocus.current = 'drill'
    setPane(state.current === null ? 'model' : 'root')
    setOpen(true)
    reload()
  }

  const changeQuery = (next: string): void => {
    setQuery(next)
    setHighlightedIndex(0)
  }

  // Sliders inside the settings pane change the selection, and a selection normally dismisses the
  // card. The latch lets the slider's own change through without closing: it is cleared by the next
  // close request, so anything the user does afterwards still dismisses normally.
  const keepOpenRef = useRef(false)
  const close = (restoreFocus = false): void => {
    if (keepOpenRef.current) { keepOpenRef.current = false; return }
    setOpen(false)
    setPane('root')
    if (restoreFocus) queueMicrotask(() => { triggerRef.current?.focus() })
  }

  const closeAfterSelection = (): void => {
    setSelectionFocus(true)
    close(true)
  }

  const drill = (next: Pane): void => {
    setQuery('')
    setHighlightedIndex(null)
    paneFocus.current = 'drill'
    setPane(next)
  }

  /** Leave a drilled pane for the root one, handing the keyboard back to its cell. */
  const back = (from: Exclude<Pane, 'root'>): void => {
    paneFocus.current = from
    setPane('root')
  }

  const moveFocus = (offset: number): void => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"], [role="menuitemradio"]') ?? [],
    )
    if (items.length === 0) return
    const active = items.findIndex(item => item === document.activeElement)
    // Focus outside the rows (the trigger, which keeps it while the menu
    // opens) enters at the end the step comes from: the first row forward,
    // the last row backward.
    const next = active === -1
      ? (offset > 0 ? 0 : items.length - 1)
      : (active + offset + items.length) % items.length
    items[next]?.focus()
  }

  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      // Escape backs out of a drilled pane first, then closes.
      if (pane !== 'root' && state.current !== null) back(pane)
      else close(true)
      return
    }
    if (!open) return
    if (pane === 'model' && showSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      if (!busy && visibleModels.length > 0) {
        const direction = event.key === 'ArrowDown' ? 1 : -1
        setHighlightedIndex((activeModelIndex + direction + visibleModels.length) % visibleModels.length)
        searchRef.current?.focus()
      }
      return
    }
    if (pane === 'model' && showSearch && event.target instanceof HTMLInputElement
      && (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey))) {
      if (event.key === 'Tab' && visibleModels.length === 0) return
      event.preventDefault()
      const highlighted = visibleModels[activeModelIndex]
      if (!busy && highlighted !== undefined) choose(highlighted)
      return
    }
    // Tab settles like Enter and Shift+Tab leaves like Escape, so the menu's
    // keys mean what they mean in the composer. Both are consumed: the card
    // keeps the browser's focus traversal out while it is open.
    if (event.key === 'Tab') {
      if (event.shiftKey) {
        event.preventDefault()
        if (pane !== 'root' && state.current !== null) back(pane)
        else close(true)
        return
      }
      // Settling activates the row the keyboard is on; with focus still on the
      // trigger, Tab enters the menu at the value in use instead. Any other
      // control inside the card (a retry button) keeps the browser's traversal,
      // so the keystroke stays unconsumed there.
      const focused = document.activeElement
      const rows = itemRefs.current.filter((item): item is HTMLButtonElement => item !== null)
      if (focused instanceof HTMLButtonElement && rows.includes(focused)) {
        event.preventDefault()
        focused.click()
        return
      }
      if (focused !== triggerRef.current) return
      event.preventDefault()
      if (pane === 'model' && showSearch) {
        setHighlightedIndex(null)
        searchRef.current?.focus()
        return
      }
      const checked = menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]:not([disabled])')
      ;(checked ?? rows.find(item => !item.disabled))?.focus()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(event.key === 'ArrowDown' ? 1 : -1)
    }
  }

  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && (
      rootRef.current?.contains(event.relatedTarget) === true
      || menuRef.current?.contains(event.relatedTarget) === true
      || rowMenuRef.current?.contains(event.relatedTarget) === true
    )) return
    close()
  }

  const settleSelection = (result: Awaited<ReturnType<ModelSelectInjected['select']>>): void => {
    if (result === undefined) return
    if (result.ok) {
      if (rootRef.current !== null) closeAfterSelection()
      return
    }
    const { error } = result
    toastSeq.current += 1
    setToast({
      seq: toastSeq.current,
      text: error.code === 'session/writer-held'
        ? t('error.sessionInUse')
        : t('error.action', { message: `${error.code}: ${error.message}` }),
    })
  }

  const submit = (selection: ModelSelection): void => {
    lastActionRef.current = 'select'
    // Disabled option rows cannot retain focus while a selection is pending.
    setSelectionFocus(true)
    triggerRef.current?.focus()
    void select(selection).then(settleSelection)
  }

  const choose = (selection: ModelSelection): void => {
    if (state.current?.provider === selection.provider && state.current.model === selection.model) {
      closeAfterSelection()
      return
    }
    submit(selection)
  }

  /**
   * Open the row's right-click menu at the pointer.
   * @param event - the originating contextmenu event.
   * @param provider - provider group id of the row.
   * @param model - the row's catalog model.
   */
  const openRowMenu = (
    event: ReactMouseEvent<HTMLElement>,
    provider: string,
    model: ModelCatalogModel,
  ): void => {
    event.preventDefault()
    event.stopPropagation()
    setRowMenu({
      x: event.clientX,
      y: event.clientY,
      provider,
      model,
      family: runtimeProfile(provider, model).family,
    })
  }

  /**
   * Right-click anywhere on the seat that is not a specific row: suppress the
   * native menu and offer the current model's own actions instead.
   * @param event - the originating contextmenu event.
   */
  const openCurrentMenu = (event: ReactMouseEvent<HTMLElement>): void => {
    // The search box keeps the browser's edit menu (cut/copy/paste).
    if (event.target instanceof HTMLInputElement) return
    event.preventDefault()
    event.stopPropagation()
    if (currentChoice === undefined) return
    setRowMenu({
      x: event.clientX,
      y: event.clientY,
      provider: currentChoice.group.id,
      model: currentChoice.model,
      family: runtimeProfile(currentChoice.group.id, currentChoice.model).family,
    })
  }

  const chooseEffort = (effort: string | undefined): void => {    if (state.current === null) return
    if (effectiveEffort === effort) {
      closeAfterSelection()
      return
    }
    const selection: ModelSelection = {
      provider: state.current.provider,
      model: state.current.model,
      ...effort === undefined ? {} : { reasoningEffort: effort },
      ...state.current.maxTokens === undefined ? {} : { maxTokens: state.current.maxTokens },
    }
    submit(selection)
  }

  /**
   * Submit one runtime row. Metadata comes from the selected base row, because
   * a slider may target a combination the catalog no longer lists.
   * @param profile - the row to move to.
   */
  const chooseRuntimeProfile = (profile: { id: string }): void => {
    if (state.current === null) return
    const meta = currentChoice?.model
    const keepsEffort = effectiveEffort !== undefined
      && meta?.reasoning?.efforts.some(level => level.id === effectiveEffort) === true
    submit({
      provider: state.current.provider,
      model: profile.id,
      ...keepsEffort ? { reasoningEffort: effectiveEffort } : {},
      ...state.current.maxTokens === undefined
        ? {}
        : { maxTokens: Math.min(state.current.maxTokens, meta?.maxTokens ?? state.current.maxTokens) },
    })
  }

  const chooseMaxOutput = (maxTokens: number): void => {
    if (state.current === null || maxOutput === maxTokens) return
    submit({
      provider: state.current.provider,
      model: state.current.model,
      ...effectiveEffort === undefined ? {} : { reasoningEffort: effectiveEffort },
      maxTokens,
    })
  }

  /**
   * Move to the catalog row nearest the wanted context and compaction. Rows
   * are chosen, never synthesised, so a slider cannot point at an id the host
   * does not advertise.
   * @param wanted - desired context and/or compaction percent.
   */
  const chooseVariant = (wanted: { context?: number | undefined; percent?: number | undefined }): void => {
    if (state.current === null) return
    keepOpenRef.current = true
    const provider = state.current.provider
    const identity = identities.get(state.current.model) ?? state.current.model
    const nearestId = nearest(runtimeProfiles.map(model => ({
      id: model.id,
      context: runtimeProfile(provider, model).contextWindow,
      percent: parseVariant(model.id)?.percent,
    })), { base: identity, context: wanted.context, percent: wanted.percent })
    // The table may not spell every combination out; the host parses the
    // suffix itself, so the id is built when nothing matches.
    const context = wanted.context ?? currentRuntime?.contextWindow
    const percent = wanted.percent ?? parseVariant(state.current.model)?.percent
    const synthesised = context === undefined
      ? undefined
      : `${identity}-ctx-${String(context)}` + (percent === undefined ? '' : `-compact-${String(percent)}`)
    const chosen = nearestId ?? synthesised
    if (chosen === undefined) return
    const matching = runtimeProfiles.find(model => model.id === chosen)
    if (matching !== undefined) chooseRuntimeProfile(matching)
    else submit({
      provider,
      model: chosen,
      ...effectiveEffort === undefined ? {} : { reasoningEffort: effectiveEffort },
      ...state.current.maxTokens === undefined ? {} : { maxTokens: state.current.maxTokens },
    })
  }

  const chooseContext = (context: number): void => {
    if (currentRuntime === undefined) return
    chooseVariant({ context, percent: hasCompactionControl ? compactionPercent : undefined })
  }

  const chooseCompactionPercent = (percent: number): void => {
    if (state.current === null || !hasCompactionControl) return
    chooseVariant({ context: contextWindow, percent })
  }

  const chooseKvCache = (kvCache: KvCache): void => {
    if (currentRuntime === undefined) return
    const matching = runtimeProfiles.find((model) => {
      const runtime = runtimeProfile(state.current?.provider ?? '', model)
      return runtime?.contextWindow === currentRuntime.contextWindow && runtime.kvCache === kvCache
    })
    if (matching !== undefined) chooseRuntimeProfile(matching)
  }

  /**
   * Build the context menu rows for one model: the favorite toggle, then the
   * card action (disabled, with the reason, when no repository was verified).
   * @param menu - the open menu's row identity.
   * @returns the action rows in display order.
   */
  const contextActions = (menu: RowMenuState): ModelContextAction[] => {
    const key = favoriteKey(menu.provider, menu.model.id, menu.family)
    const starred = favorites.has(key)
    const card = modelCard(menu.provider, menu.model.id, menu.family)
    return [
      {
        id: 'favorite',
        label: starred ? t('card.unfavorite') : t('card.favorite'),
        icon: <StarIcon filled={starred} />,
        onSelect: () => { toggleFavorite(key) },
      },
      card === undefined
        ? {
          id: 'card',
          // Hosted rows have no artifact to point at; say why instead of just grey.
          label: menu.provider === 'venice' ? t('card.hosted') : t('card.unmapped'),
          disabled: true,
          onSelect: () => {},
        }
        : {
          id: 'card',
          label: `${t('card.view')} · ${t(VERIFICATION_KEY[card.verification])}`,
          onSelect: () => { window.open(modelCardUrl(card.repo), '_blank', 'noopener,noreferrer') },
        },
    ]
  }

  const waiting = state.current === null && state.status === 'loading'
  const modelLabel = waiting
    ? t('trigger.loading')
    : (currentChoice === undefined ? undefined : displayModelName(currentChoice.group.id, currentChoice.model))
      ?? (state.current === null ? t('trigger.fallback') : `${state.current.provider}/${state.current.model}`)
  const triggerLabel = effortLabel === undefined ? modelLabel : `${modelLabel} · ${effortLabel}`
  const triggerAria = waiting
    ? t('trigger.loading')
    : state.current === null
      ? t('trigger.selectAria')
      : effortLabel === undefined
        ? t('trigger.aria', { model: modelLabel })
        : t('trigger.ariaEffort', { model: modelLabel, effort: effortLabel })
  const currentFavorite = state.current === null
    ? false
    : favorites.has(favoriteKey(state.current.provider, state.current.model, currentRuntime?.family))
  let itemIndex = 0
  let modelIndex = 0
  const itemRef = () => {
    const at = itemIndex++
    return (node: HTMLButtonElement | null) => { itemRefs.current[at] = node }
  }

  return (
    <div
      ref={rootRef}
      className={css.root}
      onKeyDown={onRootKeyDown}
      onBlur={onBlur}
      onContextMenu={openCurrentMenu}
      onMouseDown={(event) => {
        // WebKit blurs a focused row before click unless the button's mousedown keeps focus.
        if (event.target instanceof Element && event.target.closest('button') !== null) event.preventDefault()
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={css.trigger}
        aria-label={triggerAria}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        title={triggerLabel}
        aria-busy={busy}
        data-selection-focus={selectionFocus ? '' : undefined}
        onBlur={() => { setSelectionFocus(false) }}
        onContextMenu={openCurrentMenu}
        disabled={locked}
        onClick={() => {
          if (open) {
            close(true)
          } else {
            show()
          }
        }}
      >
        <IconDataOutlineRegular className={css.triggerIcon} size={16} />
        {currentFavorite && (
          <span className={css.triggerStar} title={t('row.starred')}><StarIcon filled /></span>
        )}
        <span className={css.triggerLabel}>{modelLabel}</span>
        {effortLabel !== undefined && <span className={css.triggerEffort}>{effortLabel}</span>}
        {busy
          ? <StateDot state="ongoing" />
          : <IconChevronDownOutlineRegular className={clsx(css.chevron, open && css.chevronOpen)} />}
      </button>

      {/* Portaled to body (Menu primitive's portal mode) so the sidebar and
          column overflow clips cannot crop the card; synthetic events still
          bubble through this React subtree, keeping onKeyDown/onBlur live. */}
      {open && createPortal(
        <MenuSurface
          ref={menuRef}
          id={`${id}-menu`}
          className={css.menu}
          style={menuPos ?? MEASURE_STYLE}
          role={pane === 'model' ? 'group' : 'menu'}
          aria-label={t('menu.aria')}
          aria-busy={state.status === 'loading' || busy}
        >
          {pane === 'root' && (
            <>
              <button ref={itemRef()} type="button" role="menuitem" className={css.cell} onClick={() => { drill('model') }}>
                <span className={css.cellLabel}>{t('menu.model')}</span>
                <span className={css.cellValue}>{modelLabel}</span>
                <IconChevronRightOutlineRegular className={css.cellChevron} />
              </button>
              {reasoning !== undefined && (
                <button ref={itemRef()} type="button" role="menuitem" className={css.cell} onClick={() => { drill('effort') }}>
                  <span className={css.cellLabel}>{t('menu.effort')}</span>
                  <span className={css.cellValue}>{effortLabel}</span>
                  <IconChevronRightOutlineRegular className={css.cellChevron} />
                </button>
              )}
              <button ref={itemRef()} type="button" role="menuitem" className={css.cell} onClick={() => { drill('settings') }}>
                <span className={css.cellLabel}>{t('menu.settings')}</span>
                <span className={css.cellValue}>{settingsSummary}</span>
                <IconChevronRightOutlineRegular className={css.cellChevron} />
              </button>
              {compact !== undefined && (
                <button ref={itemRef()} type="button" role="menuitem" className={css.cell} disabled={busy} onClick={forceCompact}>
                  <span className={css.cellLabel}>{t('compact.action')}</span>
                  <span className={css.cellValue}>{t('compact.detail')}</span>
                </button>
              )}
            </>
          )}

          {pane === 'model' && (
            <>
              {showSearch && <div className={css.searchRow}>
                <Input
                  ref={searchRef}
                  className={clsx(css.search, query !== '' && css.searchWithQuery)}
                  type="text"
                  role="searchbox"
                  aria-label={t('search.placeholder')}
                  aria-controls={`${id}-models`}
                  aria-activedescendant={activeModelIndex < 0 ? undefined : `${id}-model-${activeModelIndex}`}
                  placeholder={t('search.placeholder')}
                  value={query}
                  readOnly={busy}
                  onChange={(event) => { changeQuery(event.target.value) }}
                />
                {query !== '' && (
                  <button
                    type="button"
                    className={css.searchClear}
                    aria-label={t('search.clear')}
                    disabled={busy}
                    onClick={() => {
                      changeQuery('')
                      searchRef.current?.focus()
                    }}
                  >
                    <IconCloseFillRegular />
                  </button>
                )}
              </div>}
              {state.status === 'loading' && (
                <div className={css.status}>{t('status.loading')}</div>
              )}
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('retry')}</button>
                </div>
              )}
              {state.failures.map(failure => (
                <div className={css.warning} key={failure.id}>
                  <span>{t('warning.groupLoad', { name: failure.id === 'deepseek-account' ? t('provider.account') : failure.name, message: failure.message })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('retry')}</button>
                </div>
              ))}
              <div
                ref={groupsRef}
                id={`${id}-models`}
                className={clsx(css.groups, 'scrollable')}
                role="menu"
                aria-label={t('menu.model')}
                hidden={filteredGroups.length === 0}
              >
                {filteredGroups.map((group) => {
                  return (
                    <MenuGroup
                      key={group.id}
                      label={group.id === FAVORITES_GROUP
                        ? t('group.favorites')
                        : group.id === 'deepseek-account' ? t('provider.account') : group.name}
                    >
                      {group.rows.map(({ provider, model }) => {
                        const index = modelIndex++
                        const selected = sameDisplayedModel(identities, provider, model.id, state.current)
                        const rowKey = favoriteKey(provider, model.id, runtimeProfile(provider, model).family)
                        const starred = favorites.has(rowKey)
                        return (
                          <button
                            ref={itemRef()}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            id={`${id}-model-${index}`}
                            tabIndex={showSearch ? -1 : 0}
                            onFocus={() => { setHighlightedIndex(index) }}
                            data-highlighted={index === activeModelIndex ? '' : undefined}
                            className={clsx(
                              css.option, css.modelOption, selected && css.selected, index === activeModelIndex && css.optionActive,
                            )}
                            onMouseMove={busy || index === activeModelIndex ? undefined : () => {
                              if (showSearch) setHighlightedIndex(index)
                              else itemRefs.current[index]?.focus()
                            }}
                            key={`${provider}/${model.id}`}
                            title={displayModelName(provider, model)}
                            data-starred={starred ? '' : undefined}
                            disabled={busy}
                            onContextMenu={(event) => { openRowMenu(event, provider, model) }}
                            onClick={() => { choose({ provider, model: model.id }) }}
                          >
                            {starred && (
                              <span className={css.modelStar} title={t('row.starred')}><StarIcon filled /></span>
                            )}
                            <span className={css.optionCopy}>
                              <span className={css.modelName}>{displayModelName(provider, model)}</span>
                              {isResidentRow(residentModels, provider, model.id) && (
                                <span
                                  style={{
                                    marginLeft: 8, padding: '1px 6px', borderRadius: 999, fontSize: 10,
                                    fontWeight: 700, letterSpacing: '0.06em', color: '#062016',
                                    background: '#6de3ae', whiteSpace: 'nowrap',
                                  }}
                                  title="This model is currently loaded in VRAM"
                                >
                                  IN VRAM
                                </span>
                              )}
                            </span>
                            <span className={css.check}>
                              {pending !== null && sameDisplayedModel(identities, provider, model.id, pending)
                                ? <StateDot state="ongoing" />
                                : selected ? <IconCheckOutlineRegular /> : null}
                            </span>
                          </button>
                        )
                      })}
                    </MenuGroup>
                  )
                })}
              </div>
              {state.status === 'ready' && filteredGroups.length === 0 && (
                <div className={css.empty} role="status">{t(choices.length === 0 ? 'empty.models' : 'search.empty')}</div>
              )}
            </>
          )}

          {pane === 'effort' && (
            <>
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('action.reload')}</button>
                </div>
              )}
              {effortChoices.length === 0
                ? <div className={css.empty}>{t('empty.efforts')}</div>
                : effortChoices.map(level => (
                  <button
                    ref={itemRef()}
                    type="button"
                    role="menuitemradio"
                    aria-checked={effectiveEffort === level.effort}
                    className={clsx(css.option, effectiveEffort === level.effort && css.selected)}
                    key={level.key}
                    disabled={busy}
                    onClick={() => { chooseEffort(level.effort) }}
                  >
                    <span className={css.optionCopy}>
                      <span className={css.modelName}>{level.label}</span>
                    </span>
                    <span className={css.check}>
                      {pending !== null && pending.provider === state.current?.provider
                        && pending.model === state.current.model && pending.reasoningEffort === level.effort
                        ? <StateDot state="ongoing" />
                        : effectiveEffort === level.effort ? <IconCheckOutlineRegular /> : null}
                    </span>
                  </button>
                ))}
            </>
          )}

          {pane === 'settings' && (
            <div className={css.settingsPane}>
              <div className={css.settingGroup}>
                <div className={css.settingTitle}>{t('settings.context')}</div>
                <div className={css.settingChoices}>
                  {contextChoices.length > 1
                    ? <>
                      <input
                        aria-label="Context size"
                        className={css.contextSlider}
                        type="range"
                        min={0}
                        max={contextChoices.length - 1}
                        step={1}
                        value={Math.max(0, contextChoices.findIndex(context => context === contextWindow))}
                        disabled={busy}
                        onChange={(event) => {
                          const nextContext = contextChoices.at(Number(event.currentTarget.value))
                          if (nextContext !== undefined) chooseContext(nextContext)
                        }}
                      />
                      <div className={css.contextSliderLabels}>
                        {contextChoices.map(context => <span key={context}>{tokenLabel(context)}</span>)}
                      </div>
                    </>
                    : <span className={css.settingValue}>{contextWindow === undefined
                      ? t('settings.runtimeDefault')
                      : `${tokenLabel(contextWindow)} · ${t('settings.fixedProfile')}`}</span>}
                </div>
              </div>

              {hasMayaContextControl && (
                <div className={css.settingGroup}>
                  <div className={css.settingTitle}>Context window</div>
                  <div className={css.settingChoices}>
                    <input
                      aria-label="Context window"
                      className={css.contextSlider}
                      type="range"
                      min={0}
                      max={mayaContextSteps.length - 1}
                      step={1}
                      value={Math.max(0, mayaContextSteps.indexOf(mayaContext))}
                      disabled={mayaBusy}
                      onChange={(event) => {
                        const step = mayaContextSteps[Number(event.currentTarget.value)]
                        if (step !== undefined && step !== mayaContext) chooseMayaContext(step)
                      }}
                    />
                    <div className={css.contextSliderLabels}>
                      {mayaContextSteps.map(step => <span key={step}>{tokenLabel(step)}</span>)}
                    </div>
                    <span className={css.settingValue}>
                      {mayaBusy ? 'restarting the engine…' : mayaNote ?? `resident at ${tokenLabel(mayaContext)}`}
                    </span>
                  </div>
                </div>
              )}

              {hasCompactionControl && (
                <div className={css.settingGroup}>
                  <div className={css.settingTitle}>Context compaction</div>
                  <div className={css.settingChoices}>
                    <input
                      aria-label="Context compaction threshold"
                      className={css.contextSlider}
                      type="range"
                      min={0}
                      max={compactionSteps.length - 1}
                      step={1}
                      value={Math.max(0, compactionSteps.indexOf(compactionPercent))}
                      disabled={busy}
                      onChange={(event) => {
                        const step = compactionSteps[Number(event.currentTarget.value)]
                        if (step !== undefined) chooseCompactionPercent(step)
                      }}
                    />
                    <div className={css.contextSliderLabels}>
                      {compactionSteps.map(percent => <span key={percent}>{percent}%</span>)}
                    </div>
                    <span className={css.settingValue}>
                      {t('settings.compactionGeneric', {
                        percent: String(compactionPercent),
                        context: tokenLabel(contextWindow),
                      })}
                    </span>
                  </div>
                </div>
              )}

              <div className={css.settingGroup}>
                <div className={css.settingTitle}>{t('settings.kvCache')}</div>
                <div className={css.settingChoices}>
                  {kvChoices.length === 0
                    ? <span className={css.settingValue}>{currentRuntime === undefined
                      ? t('settings.runtimeDefault')
                      : `${kvLabel(currentRuntime.kvCache)} · ${t('settings.fixedByEngine')}`}</span>
                    : kvChoices.map(cache => (
                      <button
                        ref={itemRef()}
                        type="button"
                        role="menuitemradio"
                        aria-checked={currentRuntime?.kvCache === cache}
                        className={clsx(css.settingChip, currentRuntime?.kvCache === cache && css.settingChipSelected)}
                        key={cache}
                        disabled={busy}
                        onClick={() => { chooseKvCache(cache) }}
                      >
                        {kvLabel(cache)}
                      </button>
                    ))}
                </div>
              </div>

              <div className={css.settingGroup}>
                <div className={css.settingTitle}>{t('settings.maxOutput')}</div>
                <div className={css.settingChoices}>
                  {maxOutputChoices.length === 0
                    ? <span className={css.settingValue}>{t('settings.runtimeDefault')}</span>
                    : maxOutputChoices.map(tokens => (
                      <button
                        ref={itemRef()}
                        type="button"
                        role="menuitemradio"
                        aria-checked={maxOutput === tokens}
                        className={clsx(css.settingChip, maxOutput === tokens && css.settingChipSelected)}
                        key={tokens}
                        disabled={busy}
                        onClick={() => { chooseMaxOutput(tokens) }}
                      >
                        {tokenLabel(tokens)}
                      </button>
                    ))}
                </div>
              </div>
              {currentRuntime?.speculative !== undefined && (
                <div className={css.settingDetail}>
                  <span>{t('settings.speculative')}</span>
                  <span>{currentRuntime.speculative}</span>
                </div>
              )}
              <div className={css.settingsNote}>{t('settings.nextRequest')}</div>
              <RestartRow t={t} />
            </div>
          )}
        </MenuSurface>,
        document.body,
      )}
      {rowMenu !== null && (
        <ModelContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          heading={displayModelName(rowMenu.provider, rowMenu.model)}
          actions={contextActions(rowMenu)}
          onClose={() => { setRowMenu(null) }}
          cardRef={rowMenuRef}
        />
      )}
      {toast !== null && (
        <Toast
          key={toast.seq}
          text={toast.text}
          icon={<IconWarningOutlineRegular />}
          anchor={rootRef.current?.closest<HTMLElement>('[data-composer-card]') ?? null}
          onDone={() => { setToast(null) }}
        />
      )}
    </div>
  )
}
