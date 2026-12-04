/**
 * Catalog ids carry their deployment variant in the id itself:
 * `<base>-ctx-<tokens>-compact-<percent>` or `<base>-compact-<percent>`.
 * Those are settings, not separate models, so the picker collapses them back
 * to one row per base and offers the parts as sliders.
 *
 * Parsing beats a hand-maintained table here: a model added to the catalog
 * without any table entry still collapses, which is the case that used to
 * leak seventeen identical rows per hosted model.
 */

/** The three parts of a variant id. */
export interface VariantParts {
  /** Id of the underlying model. */
  base: string
  /** Deployed context window in tokens, when the id pins one. */
  context?: number | undefined
  /** Compaction threshold in percent, when the id pins one. */
  percent?: number | undefined
}

/**
 * `<base>[-ctx-<tokens>[k]][-compact-<percent>]` anchored at the end. Either
 * part may stand alone; a trailing `-8k` on its own is a model name, not a
 * variant, so only the `-ctx-` form counts.
 */
const VARIANT = /^(.+?)(?:-ctx-(\d+)(k?))?(?:-compact-(\d+))?$/

/**
 * Split a catalog id into its variant parts.
 * @param id - catalog model id.
 * @returns the parts, or null when the id carries neither part.
 */
export function parseVariant(id: string): VariantParts | null {
  const match = VARIANT.exec(id)
  if (match === null) return null
  const [, base, context, thousands, percent] = match
  if (base === undefined || (context === undefined && percent === undefined)) return null
  return {
    base,
    ...context === undefined ? {} : { context: Number(context) * (thousands === 'k' ? 1024 : 1) },
    ...percent === undefined ? {} : { percent: Number(percent) },
  }
}

/**
 * Strip a variant suffix, leaving the base id.
 * @param id - catalog model id, variant or not.
 * @returns the base id.
 */
export function baseId(id: string): string {
  return parseVariant(id)?.base ?? id
}

/** A trailing bare size suffix, e.g. `-16k`; only a variant when a sibling exists. */
const BARE_SIZE = /^(.+?)-\d+k$/

/**
 * Base id of a row, resolving the bare `-<n>k` spelling against the siblings
 * actually present. Deployments name the same model `foo`, `foo-16k`, `foo-32k`
 * as often as they use the `-ctx-` form, and `foo-16k` is only a variant when
 * `foo` is really in the catalog next to it.
 * @param id - catalog model id.
 * @param known - ids of the same provider, when available.
 * @returns the base id.
 */
export function variantBase(id: string, known?: ReadonlySet<string>): string {
  const parsed = parseVariant(id)
  // Recurse: `foo-16k-ctx-16384-compact-25` parses to `foo-16k`, which is
  // itself a bare-size variant of `foo`.
  if (parsed !== null) return variantBase(parsed.base, known)
  if (known !== undefined) {
    const bare = BARE_SIZE.exec(id)
    if (bare?.[1] !== undefined && known.has(bare[1])) return bare[1]
  }
  return id
}

/**
 * Whether two ids address the same underlying model.
 * @param left - one catalog id.
 * @param right - the other catalog id.
 * @returns true when both reduce to the same base.
 */
export function sameModel(left: string, right: string): boolean {
  return baseId(left) === baseId(right)
}

/**
 * Choose the row that stands for a model: the bare base id when the catalog
 * has it, otherwise the smallest-context variant (the cheapest deployment).
 * @param base - base id.
 * @param variants - catalog ids belonging to that base, including the base.
 * @returns the representative id, or undefined for an empty list.
 */
export function representative(base: string, variants: readonly string[]): string | undefined {
  if (variants.includes(base)) return base
  return [...variants].sort((left, right) => {
    const a = parseVariant(left)
    const b = parseVariant(right)
    return (a?.context ?? 0) - (b?.context ?? 0) || (a?.percent ?? 0) - (b?.percent ?? 0)
  })[0]
}

/**
 * Group ids by base, in first-seen order.
 * @param ids - catalog ids.
 * @returns base to member ids.
 */
export function groupByBase(ids: readonly string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const id of ids) {
    const base = baseId(id)
    const bucket = groups.get(base)
    if (bucket === undefined) groups.set(base, [id])
    else bucket.push(id)
  }
  return groups
}

/**
 * Collapse a model list to one representative row per identity, keeping the
 * catalog's first-seen order. The bare base id wins when it exists, otherwise
 * the cheapest deployment stands in.
 * @param models - catalog models in catalog order.
 * @param keyOf - identity of a row; defaults to the parsed base id.
 * @returns the surviving models.
 */
export function collapse<T extends { id: string }>(
  models: readonly T[],
  keyOf: (model: T) => string = model => baseId(model.id),
): T[] {
  const order: string[] = []
  const byBase = new Map<string, T[]>()
  for (const model of models) {
    const base = keyOf(model)
    const bucket = byBase.get(base)
    if (bucket === undefined) {
      byBase.set(base, [model])
      order.push(base)
    } else {
      bucket.push(model)
    }
  }
  const kept: T[] = []
  for (const base of order) {
    const members = byBase.get(base) ?? []
    const preferred = representative(base, members.map(member => member.id))
    const chosen = members.find(member => member.id === preferred) ?? members[0]
    if (chosen !== undefined) kept.push(chosen)
  }
  return kept
}

/** One candidate row for {@link nearest}. */
export interface VariantPoint {
  /** Catalog id of the candidate. */
  id: string
  /** Context window the row deploys, when it declares one. */
  context?: number | undefined
  /** Compaction threshold the row deploys, when it declares one. */
  percent?: number | undefined
}

/**
 * Pick the closest available member of a variant family for the wanted parts.
 * Exact matches win; otherwise the nearest context and then the nearest
 * percent decide, so a slider never lands on a hole in the catalog.
 * @param points - candidate rows of the family.
 * @param wanted - desired parts.
 * @returns the chosen id, or undefined for an empty family.
 */
export function nearest(points: readonly VariantPoint[], wanted: VariantParts): string | undefined {
  if (points.length === 0) return undefined
  const wantedContext = wanted.context ?? 0
  const wantedPercent = wanted.percent ?? 0
  let best: { id: string; distance: number } | undefined
  for (const point of points) {
    if (point.context === wanted.context && point.percent === wanted.percent) return point.id
    const distance = Math.abs((point.context ?? 0) - wantedContext) * 1000
      + Math.abs((point.percent ?? 0) - wantedPercent)
    if (best === undefined || distance < best.distance) best = { id: point.id, distance }
  }
  return best?.id
}
