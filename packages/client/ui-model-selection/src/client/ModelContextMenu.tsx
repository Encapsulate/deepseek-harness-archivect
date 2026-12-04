/**
 * Right-click menu for one model row: star/unstar the model and open its
 * HuggingFace card. Positioned at the pointer, portaled so neither the
 * composer column nor the menu's own scroll container can crop it, and clamped
 * inside the viewport after measuring.
 */
import { useEffect, useLayoutEffect, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { MenuSurface, useDismissOnOutsidePointer } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './ModelContextMenu.module.css'

/** One actionable row. */
export interface ModelContextAction {
  id: string
  label: string
  icon?: ReactNode
  disabled?: boolean
  onSelect: () => void
}

/** Unplaced portal card: hidden but laid out so measurement is real. */
const MEASURE_STYLE: CSSProperties = { visibility: 'hidden', left: 0, top: 0 }

/**
 * Render the row context menu.
 * @param props.x - viewport x of the originating pointer event.
 * @param props.y - viewport y of the originating pointer event.
 * @param props.heading - the model's label, shown as a non-interactive caption.
 * @param props.actions - rows in display order.
 * @param props.onClose - dismissal callback (outside pointer, Escape, selection).
 * @param props.cardRef - the card element, owned by the caller so its own
 * outside-click and blur handling can treat the menu as inside.
 * @returns the portaled menu.
 */
export function ModelContextMenu(
  { x, y, heading, actions, onClose, cardRef }: {
    x: number
    y: number
    heading: string
    actions: readonly ModelContextAction[]
    onClose: () => void
    cardRef: RefObject<HTMLDivElement>
  },
) {
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const [open, setOpen] = useState(true)

  useDismissOnOutsidePointer(cardRef, open, (next) => {
    setOpen(next)
    if (!next) onClose()
  })

  useLayoutEffect(() => {
    const MARGIN = 8
    const el = cardRef.current
    const width = el?.offsetWidth ?? 0
    const height = el?.offsetHeight ?? 0
    let left = x
    let top = y
    if (width > 0) left = Math.min(Math.max(left, MARGIN), window.innerWidth - width - MARGIN)
    if (height > 0) top = Math.min(Math.max(top, MARGIN), window.innerHeight - height - MARGIN)
    setPos({ left, top })
    cardRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [x, y, cardRef])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const buttons = Array.from(cardRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
      if (buttons.length === 0) return
      event.preventDefault()
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const step = event.key === 'ArrowDown' ? 1 : -1
      buttons[(at + step + buttons.length) % buttons.length]?.focus()
    }
    const closeOnScroll = (): void => { onClose() }
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', closeOnScroll, true)
    window.addEventListener('resize', closeOnScroll)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', closeOnScroll, true)
      window.removeEventListener('resize', closeOnScroll)
    }
  }, [onClose, cardRef])

  return createPortal(
    <MenuSurface
      ref={cardRef}
      className={css.card}
      style={pos ?? MEASURE_STYLE}
      role="menu"
      aria-label={heading}
      // Right-clicking inside the card must not fall through to the browser's menu.
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div className={css.heading} role="presentation">{heading}</div>
      {actions.map(action => (
        <button
          key={action.id}
          type="button"
          role="menuitem"
          className={css.row}
          disabled={action.disabled === true}
          onClick={() => {
            action.onSelect()
            onClose()
          }}
        >
          {action.icon !== undefined && <span className={css.rowIcon}>{action.icon}</span>}
          <span className={css.rowLabel}>{action.label}</span>
        </button>
      ))}
    </MenuSurface>,
    document.body,
  )
}
