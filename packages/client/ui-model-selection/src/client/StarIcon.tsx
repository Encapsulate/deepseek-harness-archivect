/**
 * Star glyphs for the model list. The package ships its own pair rather than
 * borrowing an unrelated icon, because the filled and outline states must read
 * as the same shape at 12px.
 */

/**
 * Render a five-point star.
 * @param props.filled - paint the interior (a starred model) instead of stroking it.
 * @returns the star glyph.
 */
export function StarIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="12"
      height="12"
      aria-hidden="true"
      focusable="false"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={filled ? 0 : 1.3}
      strokeLinejoin="round"
    >
      <path d="M8 1.8l1.86 3.77 4.16.6-3.01 2.94.71 4.14L8 11.3l-3.72 1.95.71-4.14L1.98 6.17l4.16-.6z" />
    </svg>
  )
}
