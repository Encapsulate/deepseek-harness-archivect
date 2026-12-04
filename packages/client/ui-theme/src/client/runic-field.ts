import type { Context } from '@deepseek-ai/cordis'

const GLYPHS = [...'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜ01∆◇◌╱╲']
const PHI = (1 + Math.sqrt(5)) / 2
const FRAME_INTERVAL = 50

type RunicSettings = { mode: 'theme' | 'custom' | 'random'; color: string; background: string; opacity: number; speed: number; ambient: boolean }

function readRunicSettings(): RunicSettings {
  const storage = typeof localStorage === 'undefined' ? null : localStorage
  // Use the portal's appearance keys so both surfaces share the same visual
  // language (the portal remains the owner of these preferences).
  const mode = storage?.getItem('portal-glyph-color-mode') || storage?.getItem('dsh-runic-color-mode') || 'random'
  const color = storage?.getItem('portal-glyph-color') || storage?.getItem('portal-primary-color') || storage?.getItem('dsh-runic-color') || '#63f2a4'
  const background = storage?.getItem('portal-background-color') || storage?.getItem('dsh-runic-background') || '#000000'
  const portalSpeed = storage?.getItem('portal-effect-speed') || storage?.getItem('dsh-runic-speed') || '80'
  const portalOpacity = storage?.getItem('portal-effect-opacity') || storage?.getItem('dsh-runic-opacity') || '100'
  const ambient = storage?.getItem('dsh-harness-ambient') !== 'false'
  return {
    mode: mode === 'custom' || mode === 'theme' || mode === 'random' ? mode : 'random',
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#63f2a4',
    background: /^#[0-9a-f]{6}$/i.test(background) ? background : '#07100e',
    opacity: Math.max(0, Math.min(100, Number(portalOpacity))),
    speed: Math.max(20, Math.min(200, Number(portalSpeed))),
    ambient,
  }
}

function hexRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}

function hueRgb(hue: number): [number, number, number] {
  const h = ((hue % 360) + 360) % 360 / 60
  const x = 1 - Math.abs(h % 2 - 1)
  const values = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x]
  return values.map(value => Math.round(value * 255)) as [number, number, number]
}

function themeRgb(): [number, number, number] {
  const portalPrimary = typeof localStorage === 'undefined' ? '' : localStorage.getItem('portal-primary-color')
  if (portalPrimary && /^#[0-9a-f]{6}$/i.test(portalPrimary)) return hexRgb(portalPrimary)
  const value = getComputedStyle(document.body).getPropertyValue('--dsw-alias-brand-primary').trim()
  const match = value.match(/rgb\(\s*([\d.]+)[, ]+\s*([\d.]+)[, ]+\s*([\d.]+)/i)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 255, 0]
}

function fract(value: number): number {
  return value - Math.floor(value)
}

/** Mount the owner-local, low-cost animated field behind the dark theme. */
export function installRunicField(ctx: Context): void {
  if (typeof document === 'undefined') return
  // jsdom intentionally provides no canvas renderer. Browser-level coverage
  // exercises this decoration; unit suites should not emit one warning per
  // theme plugin instance while testing unrelated behavior.
  if (navigator.userAgent.includes('jsdom')) return
  ctx.effect(() => {
    const canvas = document.createElement('canvas')
    const sidebarCanvas = document.createElement('canvas')
    canvas.className = 'dsh-runic-field'
    sidebarCanvas.className = 'dsh-sidebar-runic-field'
    canvas.setAttribute('aria-hidden', 'true')
    sidebarCanvas.setAttribute('aria-hidden', 'true')
    let drawing: CanvasRenderingContext2D | null = null
    let sidebarDrawing: CanvasRenderingContext2D | null = null
    try {
      drawing = canvas.getContext('2d', { alpha: true })
      sidebarDrawing = sidebarCanvas.getContext('2d', { alpha: true })
    } catch {
      return () => {}
    }
    if (drawing === null || sidebarDrawing === null) return () => {}

    let frame = 0
    let lastFrame = -Infinity
    let frameWidth = 1
    let frameHeight = 1
    let sidebarWidth = 1
    let sidebarHeight = 1

    const mount = (): void => {
      const centerColumn = document.querySelector<HTMLElement>('[data-center-column]')
      const sidebar = document.querySelector<HTMLElement>('[data-sidebar-column]')
      if (!canvas.isConnected && centerColumn !== null) centerColumn.prepend(canvas)
      if (!sidebarCanvas.isConnected && sidebar !== null) sidebar.prepend(sidebarCanvas)
    }
    const size = (
      target: HTMLCanvasElement,
      context: CanvasRenderingContext2D,
      width: number,
      height: number,
      ratio: number,
    ): void => {
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (target.width === pixelWidth && target.height === pixelHeight) return
      target.width = pixelWidth
      target.height = pixelHeight
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    const measure = (): void => {
      mount()
      const frameRect = canvas.parentElement?.getBoundingClientRect()
      const sidebarRect = sidebarCanvas.parentElement?.getBoundingClientRect()
      frameWidth = Math.max(1, Math.round(frameRect?.width ?? innerWidth))
      frameHeight = Math.max(1, Math.round(frameRect?.height ?? innerHeight))
      sidebarWidth = Math.max(1, Math.round(sidebarRect?.width ?? 1))
      sidebarHeight = Math.max(1, Math.round(sidebarRect?.height ?? 1))
      const ratio = Math.min(devicePixelRatio || 1, 1.25)
      size(canvas, drawing, frameWidth, frameHeight, ratio)
      size(sidebarCanvas, sidebarDrawing, sidebarWidth, sidebarHeight, ratio)
    }
    const draw = (now: number): void => {
      measure()
      // The decoration is intentionally theme-neutral.  The previous dark-only
      // gate made the field disappear on the Harness's light default theme,
      // even though the canvases were mounted and animating correctly.
      canvas.hidden = false
      sidebarCanvas.hidden = false

      const time = now / 1000
      const dark = document.body.hasAttribute('data-ds-dark-theme')
      const settings = readRunicSettings()
      if (!settings.ambient) {
        canvas.style.opacity = '0'
        sidebarCanvas.style.opacity = '0'
        drawing.clearRect(0, 0, frameWidth, frameHeight)
        sidebarDrawing.clearRect(0, 0, sidebarWidth, sidebarHeight)
        return
      }
      const glyphRgb = settings.mode === 'custom' ? hexRgb(settings.color) : settings.mode === 'random' ? hueRgb(time * 42 * settings.speed / 100) : themeRgb()
      const backgroundRgb = hexRgb(settings.background)
      canvas.style.opacity = String(settings.opacity / 100)
      sidebarCanvas.style.opacity = String(settings.opacity / 100 * 0.55)
      drawing.clearRect(0, 0, frameWidth, frameHeight)
      drawing.fillStyle = `rgba(${String(backgroundRgb[0])}, ${String(backgroundRgb[1])}, ${String(backgroundRgb[2])}, ${dark ? '0.055' : '0.028'})`
      drawing.fillRect(0, 0, frameWidth, frameHeight)
      drawing.textAlign = 'center'
      drawing.textBaseline = 'middle'
      for (let stream = 0; stream < 55; stream += 1) {
        const x = fract(stream * PHI) * frameWidth
        const velocity = (13 + fract(stream * PHI * PHI) * 24) * settings.speed / 100
        drawing.strokeStyle = `rgba(${String(glyphRgb[0])}, ${String(glyphRgb[1])}, ${String(glyphRgb[2])}, ${dark ? '0.18' : '0.16'})`
        drawing.lineWidth = 0.65
        drawing.beginPath()
        drawing.moveTo(x, 0)
        drawing.lineTo(x, frameHeight)
        drawing.stroke()
        for (let row = 0; row < 20; row += 1) {
          const y = fract(row / 20 + stream * 0.071 + time * velocity / frameHeight) * frameHeight
          const wave = Math.sin(time * 0.7 + row * PHI + stream) * 10
          const alpha = 0.36 + (row % 5) * 0.07
          drawing.font = `${String(14 + (row % 3) * 2)}px 'JetBrains Mono', monospace`
          drawing.fillStyle = `rgba(${String(glyphRgb[0])}, ${String(glyphRgb[1])}, ${String(glyphRgb[2])}, ${String(alpha)})`
          drawing.fillText(GLYPHS[(stream * 7 + row * 11) % GLYPHS.length] ?? '', x + wave, y)
        }
      }
      for (let point = 0; point < 72; point += 1) {
        const x = fract(point * PHI) * frameWidth
        const y = fract(point * PHI * PHI + time * 0.006) * frameHeight
        drawing.fillStyle = `rgba(${String(glyphRgb[0])}, ${String(glyphRgb[1])}, ${String(glyphRgb[2])}, ${dark ? '0.17' : '0.13'})`
        drawing.fillRect(x, y, 1.5, 1.5)
      }

      sidebarDrawing.clearRect(0, 0, sidebarWidth, sidebarHeight)
      sidebarDrawing.textAlign = 'center'
      sidebarDrawing.textBaseline = 'middle'
      for (let stream = 0; stream < 14; stream += 1) {
        const x = fract((stream + 0.37) * PHI) * sidebarWidth
        const velocity = (10 + fract(stream * PHI * PHI) * 17) * settings.speed / 100
        sidebarDrawing.strokeStyle = `rgba(${String(glyphRgb[0])}, ${String(glyphRgb[1])}, ${String(glyphRgb[2])}, ${dark ? '0.24' : '0.18'})`
        sidebarDrawing.lineWidth = 0.55
        sidebarDrawing.beginPath()
        sidebarDrawing.moveTo(x, 0)
        sidebarDrawing.lineTo(x, sidebarHeight)
        sidebarDrawing.stroke()
        for (let row = 0; row < 19; row += 1) {
          const y = fract(row / 19 + stream * 0.11 + time * velocity / sidebarHeight) * sidebarHeight
          sidebarDrawing.font = `${String(10 + (row % 3) * 2)}px 'JetBrains Mono', monospace`
          sidebarDrawing.fillStyle = `rgba(${String(glyphRgb[0])}, ${String(glyphRgb[1])}, ${String(glyphRgb[2])}, ${String(0.24 + (row % 4) * 0.05)})`
          sidebarDrawing.fillText(GLYPHS[(stream * 5 + row * 7) % GLYPHS.length] ?? '', x, y)
        }
      }
    }

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
    const tick = (now: number): void => {
      if (!document.hidden && now - lastFrame >= FRAME_INTERVAL) {
        lastFrame = now
        draw(reducedMotion.matches ? 0 : now)
      }
      frame = requestAnimationFrame(tick)
    }
    const onResize = (): void => { draw(reducedMotion.matches ? 0 : performance.now()) }
    addEventListener('resize', onResize)
    tick(performance.now())
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('resize', onResize)
      canvas.remove()
      sidebarCanvas.remove()
    }
  }, 'ui-theme: owner-local runic field')
}
