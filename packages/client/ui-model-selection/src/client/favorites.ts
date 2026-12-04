/**
 * Starred models for the composer model seat.
 *
 * Identity is the weight family when the runtime profile declares one, so a
 * star survives switching between that family's context profiles; a family-less
 * model falls back to its bare provider/model id. The list persists to
 * localStorage through the shared snapshot store, and the seed below stars the
 * owner's Swift 1.5 abliterated build on a fresh profile.
 */
import { useSyncExternalStore } from 'react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { baseId } from './variants.ts'

/** Persisted favorite identity list, newest first. */
interface FavoritesState {
  keys: string[]
  /** Whether the seed below was already offered; removal stays removed after that. */
  seeded?: boolean
}

/** localStorage entry name; the version suffix allows a later shape change. */
const STORAGE_NAME = 'dsh.model-favorites.v2'

/** Starred until the owner edits the list: the Swift 1.5 Qwen3.8 Flash Next IQ3_S abliterated family. */
const SEED: string[] = ['ollama-local/swift15-strata']

const store = createSnapshotStore<FavoritesState>({ keys: SEED }, { persist: { name: STORAGE_NAME } })

// Rehydration runs inside the store's constructor, so a profile that already
// starred something would lose the seed. Offer it once, additively.
if (store.getSnapshot().seeded !== true) {
  store.update((draft) => {
    for (const key of SEED) if (!draft.keys.includes(key)) draft.keys.unshift(key)
    draft.seeded = true
  })
}

/**
 * Resolve the favorite identity of one catalog row. The variant suffix is
 * stripped first, so starring a model survives moving its context or
 * compaction slider and the star follows the base row.
 * @param provider - provider group id.
 * @param model - model id within the provider.
 * @param family - weight family from the runtime profile, when declared.
 * @returns the stable favorite key.
 */
export function favoriteKey(provider: string, model: string, family?: string): string {
  return `${provider}/${family ?? baseId(model)}`
}

/**
 * @param key - favorite identity from {@link favoriteKey}.
 * @returns whether the model is starred.
 */
export function isFavorite(key: string): boolean {
  return store.getSnapshot().keys.includes(key)
}

/**
 * Star or unstar one model.
 * @param key - favorite identity from {@link favoriteKey}.
 */
export function toggleFavorite(key: string): void {
  store.update((draft) => {
    const at = draft.keys.indexOf(key)
    if (at >= 0) draft.keys.splice(at, 1)
    else draft.keys.unshift(key)
  })
}

/**
 * Replace the starred set wholesale (tests, and a future import/export path).
 * @param keys - favorite identities to keep.
 */
export function setFavorites(keys: readonly string[]): void {
  store.set({ keys: [...keys] })
}

/**
 * Subscribe a component to the starred keys. The array identity is stable
 * between changes, so callers can memoize anything derived from it.
 * @returns the current favorite keys.
 */
export function useFavoriteKeys(): readonly string[] {
  return useSyncExternalStore(fn => store.subscribe(fn), () => store.getSnapshot()).keys
}
