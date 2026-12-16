/** Shared provider display order for the composer and command model pickers. */

/**
 * Rank a provider for display. The owner's own local families lead: the GPU
 * assistant shelf first, then the Strata / Swift / GSQ-RCO / Ollama routes, then
 * the CPU test shelf, then everything else in catalog order.
 */
function providerRank(id: string): number {
  if (id === 'deepseek-account') return 0
  if (id === 'deepseek-official') return 1
  if (id === 'qwen3-4b-gpu') return 2
  // Maya holds the resident GPU model, so it leads the local families; without its own tier it
  // fell through to the catch-all rank and sorted below Strata in every picker.
  if (id.startsWith('maya')) return 2
  if (id.startsWith('strata') || id.startsWith('flash-next') || id.startsWith('swift27')
    || id.startsWith('inkling') || id.startsWith('humming') || id === 'ollama-local') return 3
  if (id === 'cpu-local') return 4
  return 5
}

/**
 * Sort provider groups for display, preserving relative order inside a rank.
 * @param groups - Provider groups in catalog order.
 * @returns a sorted copy; model order within each group is unchanged.
 */
export function orderModelProviders<T extends { readonly id: string }>(groups: readonly T[]): T[] {
  return groups.toSorted((left, right) => providerRank(left.id) - providerRank(right.id))
}
