/**
 * Appearance preference row registered into the General section item slot
 * (figma 501:30012 'Frame 2117131228'): title + three preference cubes.
 * Registered by this package — the theme feature owns its own settings
 * surface. Selection follows the persisted preference, never the resolved
 * active theme.
 */
import clsx from 'clsx'
import { useEffect, useState } from 'react'
import {
  IconDarkOutlineMedium, IconFollowsystemOutlineMedium, IconLightOutlineMedium,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { ThemePreference } from '../theme-settings.ts'
import type { ThemeKey } from './locales.ts'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { createAppearanceRowStore } from './settings-store.ts'
import css from './AppearanceRow.module.css'

/** Injected business face: the preference write (t rides the standard locale seat). */
export interface AppearanceRowInjected {
  /** Switch the theme preference. */
  setTheme: (id: ThemePreference) => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type AppearanceRowComponentProps =
  PropsRuntime<'settings.general.item'> & PropsStore<ReturnType<typeof createAppearanceRowStore>>
  & PropsLocale<'settings.theme'> & AppearanceRowInjected

/** Cube order and icons (figma 501:30015-30017: Light, Dark, System). */
const CUBES: readonly { id: ThemePreference; labelKey: ThemeKey; Icon: typeof IconLightOutlineMedium }[] = [
  { id: 'light', labelKey: 'appearance.light', Icon: IconLightOutlineMedium },
  { id: 'dark', labelKey: 'appearance.dark', Icon: IconDarkOutlineMedium },
  { id: 'system', labelKey: 'appearance.system', Icon: IconFollowsystemOutlineMedium },
]

/**
 * Render the Appearance row.
 * @param props - composed slot props.
 * @returns the row element tree.
 */
export function AppearanceRow({ t, setTheme, useStore }: AppearanceRowComponentProps) {
  const preference = useStore(s => s.preference)
  const [glyphMode, setGlyphMode] = useState(() => localStorage.getItem('portal-glyph-color-mode') || 'theme')
  const [glyphColor, setGlyphColor] = useState(() => localStorage.getItem('portal-glyph-color') || '#63f2a4')
  const [background, setBackground] = useState(() => localStorage.getItem('portal-background-color') || '#060a09')
  const [opacity, setOpacity] = useState(() => Number(localStorage.getItem('portal-effect-opacity') || 55))
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem('portal-effect-speed') || 100))
  const [ambient, setAmbient] = useState(() => localStorage.getItem('dsh-harness-ambient') !== 'false')
  const update = (key: string, value: string) => { localStorage.setItem(key, value); window.dispatchEvent(new CustomEvent('dsh:runic-settings')) }
  useEffect(() => { window.dispatchEvent(new CustomEvent('dsh:runic-settings')) }, [])
  return (
    <div className={css.group}>
      <div className={css.title}>{t('appearance.title')}</div>
      <div className={css.runicControls}>
        <div className={css.runicTitle}>Runic field</div>
        <label><input aria-label="Harness ambient effects" type="checkbox" checked={ambient} onChange={event => { setAmbient(event.target.checked); update('dsh-harness-ambient', String(event.target.checked)) }} /> Harness ambient effects</label>
        <div className={css.runicGrid}>
          <label>Glyph mode<select aria-label="Glyph mode" value={glyphMode} onChange={event => { setGlyphMode(event.target.value); update('dsh-runic-color-mode', event.target.value) }}><option value="theme">Theme accent</option><option value="custom">Custom color</option><option value="random">Random color cycle</option></select></label>
          <label>Glyph color<input aria-label="Glyph color" type="color" value={glyphColor} onChange={event => { setGlyphColor(event.target.value); update('dsh-runic-color', event.target.value) }} /></label>
          <label>Background<input aria-label="Runic background" type="color" value={background} onChange={event => { setBackground(event.target.value); update('dsh-runic-background', event.target.value) }} /></label>
          <label>Overlay opacity <output>{opacity}%</output><input aria-label="Runic overlay opacity" type="range" min="0" max="100" step="1" value={opacity} onChange={event => { setOpacity(Number(event.target.value)); update('dsh-runic-opacity', event.target.value) }} /></label>
          <label>Color cycle speed <output>{(speed / 100).toFixed(1)}×</output><input aria-label="Runic color cycle speed" type="range" min="20" max="200" step="10" value={speed} onChange={event => { setSpeed(Number(event.target.value)); update('dsh-runic-speed', event.target.value) }} /></label>
        </div>
      </div>
      <div className={css.cubeRow}>
        {CUBES.map(({ id, labelKey, Icon }) => (
          <button
            key={id}
            type="button"
            className={clsx(css.themeCube, preference === id && css.selected)}
            aria-pressed={preference === id}
            onClick={() => { setTheme(id) }}
          >
            <Icon />
            {t(labelKey)}
          </button>
        ))}
      </div>
    </div>
  )
}
