import type { Context } from '@deepseek-ai/cordis'

const GLYPHS = ['ᚠ', 'ᚢ', 'ᚦ', 'ᚨ', 'ᚱ', 'ᚲ', 'ᚷ', 'ᚹ', 'ᚺ', 'ᚾ', 'ᛁ', 'ᛃ', 'ᛇ', 'ᛈ', 'ᛉ', 'ᛋ', 'ᛏ', 'ᛒ', 'ᛖ', 'ᛗ', 'ᛚ', 'ᛜ', 'ᛞ', 'ᛟ', 'ᛝ']
const PHI = (1 + Math.sqrt(5)) / 2
const FRAME_INTERVAL = 50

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
      const appFrame = document.querySelector<HTMLElement>('[data-app-frame]')
      const sidebar = document.querySelector<HTMLElement>('[data-sidebar-column]')
      if (!canvas.isConnected && appFrame !== null) appFrame.prepend(canvas)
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
      const dark = document.body.hasAttribute('data-ds-dark-theme')
      canvas.hidden = !dark
      sidebarCanvas.hidden = !dark
      if (!dark) return

      const time = now / 1000
      drawing.clearRect(0, 0, frameWidth, frameHeight)
      drawing.textAlign = 'center'
      drawing.textBaseline = 'middle'
      for (let stream = 0; stream < 55; stream += 1) {
        const x = fract(stream * PHI) * frameWidth
        const velocity = 13 + fract(stream * PHI * PHI) * 24
        const hue = (148 + stream * 29 + time * 6) % 360
        drawing.strokeStyle = `hsla(${String(hue)}, 92%, 54%, 0.18)`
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
          drawing.fillStyle = `hsla(${String(hue)}, 96%, ${String(64 + (row % 4) * 6)}%, ${String(alpha)})`
          drawing.fillText(GLYPHS[(stream * 7 + row * 11) % GLYPHS.length] ?? '', x + wave, y)
        }
      }
      for (let point = 0; point < 72; point += 1) {
        const x = fract(point * PHI) * frameWidth
        const y = fract(point * PHI * PHI + time * 0.006) * frameHeight
        const hue = (180 + point * 17 + time * 9) % 360
        drawing.fillStyle = `hsla(${String(hue)}, 90%, 67%, 0.17)`
        drawing.fillRect(x, y, 1.5, 1.5)
      }

      sidebarDrawing.clearRect(0, 0, sidebarWidth, sidebarHeight)
      sidebarDrawing.textAlign = 'center'
      sidebarDrawing.textBaseline = 'middle'
      for (let stream = 0; stream < 14; stream += 1) {
        const x = fract((stream + 0.37) * PHI) * sidebarWidth
        const velocity = 10 + fract(stream * PHI * PHI) * 17
        const hue = (178 + stream * 37 + time * 8) % 360
        sidebarDrawing.strokeStyle = `hsla(${String(hue)}, 94%, 58%, 0.24)`
        sidebarDrawing.lineWidth = 0.55
        sidebarDrawing.beginPath()
        sidebarDrawing.moveTo(x, 0)
        sidebarDrawing.lineTo(x, sidebarHeight)
        sidebarDrawing.stroke()
        for (let row = 0; row < 19; row += 1) {
          const y = fract(row / 19 + stream * 0.11 + time * velocity / sidebarHeight) * sidebarHeight
          sidebarDrawing.font = `${String(10 + (row % 3) * 2)}px 'JetBrains Mono', monospace`
          sidebarDrawing.fillStyle = `hsla(${String(hue)}, 95%, 70%, ${String(0.36 + (row % 4) * 0.08)})`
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
