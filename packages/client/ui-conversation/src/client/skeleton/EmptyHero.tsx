// The composer remains in ConversationRoot so switching out of the blank-draft
// phase does not remount its textarea.

import { useEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import {
  IconChevronDownOutlineRegular, IconFolderCloseRegular, IconFolderOpenRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { workspaceTitleOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { ConversationContentProps } from '../contract/slots.ts'
import css from './HeroShell.module.css'

/** The owner's locale seat type, passed to hero chrome as a plain prop. */
type HeroTranslate = ConversationContentProps['t']

/**
 * Basename label for the workspace chip (the shared derivation);
 * separator-only paths echo the raw cwd.
 * @param cwd - workspace directory path (non-empty).
 * @returns chip label.
 */
export function workspaceLabel(cwd: string): string {
  const base = workspaceTitleOf(cwd)
  return base !== '' ? base : cwd
}

/**
 * The workspace chip (folder + label + chevron), always interactive: before
 * the first message the workspace stays switchable — picking another one
 * moves the New Session flow to that workspace's blank session. Without a
 * label the chip renders its placeholder state: closed folder + the
 * "Choose workspace" call to action.
 * @param props.label - chip label (see {@link workspaceLabel}); omitted → placeholder.
 * @param props.menuOpen - menu expansion echo.
 * @param props.onClick - menu toggle.
 * @returns the chip button element.
 */
export function WorkspaceChip({ buttonRef, label, menuOpen = false, onClick, t }: {
  buttonRef?: RefObject<HTMLButtonElement>
  label?: string | undefined
  menuOpen?: boolean
  onClick?: () => void
  t: HeroTranslate
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={css.workspace}
      aria-label={t('hero.chooseWorkspace')}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      onClick={onClick}
    >
      {label === undefined
        ? <IconFolderCloseRegular className={css.folder} size={16} />
        : <IconFolderOpenRegular className={css.folder} size={16} />}
      <span className={css.workspaceLabel}>{label ?? t('hero.chooseWorkspace')}</span>
      <IconChevronDownOutlineRegular className={css.chevron} size={12} />
    </button>
  )
}

/** Hero chrome props. The workspace row rides the InputBar accessory hole, not here. */
export interface HeroShellProps {
  /** The owner's locale seat, passed down as a plain prop. */
  t: HeroTranslate
  /** Authorized renderer for the hero brand-mark slot. */
  renderSlot: ConversationContentProps['renderSlot']
  /** Overlay content after the stack (modals). */
  children?: ReactNode
}

/** The infinity loop, shared by the visible track and the particle sampler. */
const INFINITY_D = 'M80 35C70.9 22 59.2 22 59.2 35C59.2 48 70.9 48 80 35C89.1 22 100.8 22 100.8 35C100.8 48 89.1 48 80 35Z'

/** Golden ratio, the spacing/decay base of the swarm. */
const PHI = (1 + Math.sqrt(5)) / 2

/** Particle count: dense enough to read as a stream, sparse enough to stay crisp. */
const PARTICLE_COUNT = 30

/**
 * The quarter-arc spiral through the lattice (radii 8, 5, 3, 2, 1, 1). Shared
 * by the halo, the traced stroke and every recursion layer.
 */
const SPIRAL_D = 'M17.54 51.69 L18.16 51.65 L18.77 51.53 L19.36 51.33 L19.92 51.05 L20.44 50.71 L20.91 50.30 L21.32 49.83 L21.67 49.31 L21.94 48.75 L22.15 48.16 L22.27 47.55 L22.31 46.92 L22.27 46.30 L22.15 45.69 L21.94 45.10 L21.67 44.54 L21.32 44.02 L20.91 43.55 L20.44 43.14 L19.92 42.79 L19.36 42.52 L18.77 42.32 L18.16 42.19 L17.54 42.15 L16.29 42.24 L15.07 42.48 L13.89 42.88 L12.77 43.43 L11.73 44.12 L10.79 44.95 L9.97 45.89 L9.28 46.92 L8.73 48.04 L8.33 49.22 L8.08 50.45 L8.00 51.69 L8.12 53.56 L8.49 55.40 L9.09 57.17 L9.92 58.85 L10.96 60.40 L12.19 61.81 L13.60 63.04 L15.15 64.08 L16.83 64.91 L18.60 65.51 L20.44 65.88 L22.31 66.00 L25.42 65.80 L28.48 65.19 L31.43 64.18 L34.23 62.81 L36.82 61.07 L39.17 59.02 L41.23 56.67 L42.96 54.08 L44.34 51.28 L45.34 48.33 L45.95 45.27 L46.15 42.15 L45.83 37.17 L44.85 32.28 L43.25 27.55 L41.04 23.08 L38.27 18.93 L34.98 15.18 L31.23 11.88 L27.08 9.11 L22.60 6.90 L17.87 5.30 L12.98 4.33 L8.00 4.00'

/** Seconds for one full descent: the layer's life, fade in and fade out. */
const RECURSION_CYCLE = 8.6

/** Layers in flight. Two, half a cycle apart, so one is always arriving. */
const LAYER_COUNT = 2

/**
 * Arms per layer, stepped by the golden angle (137.508°) so successive arms
 * never stack. The two layers open different rosettes.
 */
const ARM_SETS = [[0, 137.508], [0, 137.508, 275.016]] as const

/** Ink per arm: the first arm leads, the rest fall away geometrically. */
const ARM_INK = [1, 0.6, 0.44, 0.32] as const

/** Growth per descent, as a fraction of the figure. Rolled fresh each pass. */
const GROWTH_MIN = 0.026
const GROWTH_MAX = 0.084

/** Degrees turned per descent, rolled fresh each pass (never the same twice). */
const TURN_MIN = 300
const TURN_MAX = 624

/** Share of the cycle spent dissolving in or out. */
const FADE = 0.1

/** One layer's live state, integrated frame by frame — never re-seeded. */
interface Descent {
  el: SVGGElement
  lattice: SVGGElement
  /** Position in the current descent, 0 → 1. */
  t: number
  /** Accumulated rotation, degrees. Integrated so nothing ever snaps. */
  angle: number
  /** Spin direction, degrees per cycle. */
  dir: number
  /** Degrees this descent will turn. */
  turn: number
  /** How much this descent grows. */
  growth: number
  /** The traced strokes of this layer. */
  paths: SVGPathElement[]
}

/**
 * Owner-local hero mark: a golden-section spiral laid over the Fibonacci
 * squares that generate it (8/5/3/2/1/1 — consecutive φ terms), locked up
 * with an infinity glyph. The lattice and spiral run as two recursion layers
 * that zoom by √φ and dissolve, so the construction keeps falling into
 * itself. The infinity is a live particle stream — dots ride
 * the loop on golden-ratio spacing, π-stepped paces and φ-decayed swings, so
 * the trail keeps re-forming instead of marching in lockstep. Ink and glow
 * ride the matrix-rain hue sweep; the pointer tightens the pace and the
 * wobble. Decorative — hidden from the accessibility tree; reduced motion
 * lays the swarm out still.
 * @param props.hovering - driven by the hitbox parent's pointer state.
 * @returns the mark svg element.
 */
function HeroPhiMark({ hovering }: { hovering: boolean }) {
  const trackRef = useRef<SVGPathElement>(null)
  const swarmRef = useRef<SVGGElement>(null)
  /** Pointer state read from the animation loop without re-arming it. */
  const hoveringRef = useRef(hovering)
  hoveringRef.current = hovering
  /** Eased 0→1 hover boost, so the swarm accelerates instead of snapping. */
  const boostRef = useRef(0)
  /** Recursion layers, in document order. */
  const layerRefs = useRef<Array<SVGGElement | null>>([])
  /** Their counter-rotating lattice groups, same indexes. */
  const latticeRefs = useRef<Array<SVGGElement | null>>([])

  useEffect(() => {
    const track = trackRef.current
    const swarm = swarmRef.current
    if (track === null || swarm === null) return
    const total = track.getTotalLength()
    if (!(total > 0)) return

    const NS = 'http://www.w3.org/2000/svg'
    const swarmSeeds = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
      const dot = document.createElementNS(NS, 'circle')
      dot.setAttribute('fill', 'currentColor')
      dot.setAttribute('r', (0.34 + 0.86 / Math.pow(PHI, i % 6)).toFixed(2))
      swarm.appendChild(dot)
      return {
        dot,
        /** Golden-ratio stride: neighbours land far apart on the loop. */
        lane: (i / PHI) % 1,
        /** π-stepped pace, signed so a few dots drift backwards. */
        speed: 0.03 + 0.022 * Math.sin((i * Math.PI) / PHI),
        /** φ-decayed sideways swing. */
        swing: 0.45 + 0.85 / Math.pow(PHI, (i * 3) % 7),
        /** Per-dot breathing rate and phase. */
        freq: 0.45 + 0.4 * Math.sin(i / PHI),
        phase: i * Math.PI * 0.7071,
      }
    })

    const place = (seconds: number) => {
      const boost = boostRef.current
      for (const seed of swarmSeeds) {
        const raw = seed.lane + seconds * seed.speed * (1 + boost * 1.7)
        const u = ((raw % 1) + 1) % 1
        const at = u * total
        const here = track.getPointAtLength(at)
        const ahead = track.getPointAtLength(Math.min(total, at + 0.6))
        const behind = track.getPointAtLength(Math.max(0, at - 0.6))
        const dx = ahead.x - behind.x
        const dy = ahead.y - behind.y
        const norm = Math.hypot(dx, dy) || 1
        const wave = Math.sin(seconds * seed.freq * Math.PI * 2 + seed.phase)
        const offset = wave * seed.swing * (1 + boost * 1.5)
        seed.dot.setAttribute('cx', (here.x - (dy / norm) * offset).toFixed(2))
        seed.dot.setAttribute('cy', (here.y + (dx / norm) * offset).toFixed(2))
        seed.dot.setAttribute('opacity', (0.24 + 0.66 * (0.5 + 0.5 * wave)).toFixed(2))
      }
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      place(0)
      return () => { swarm.replaceChildren() }
    }

    const started = performance.now()
    let last = started
    let frame = 0
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      boostRef.current += ((hoveringRef.current ? 1 : 0) - boostRef.current) * Math.min(1, dt * 6)
      place((now - started) / 1000)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      swarm.replaceChildren()
    }
  }, [])


  useEffect(() => {
    const descents: Descent[] = []
    for (let i = 0; i < LAYER_COUNT; i += 1) {
      const el = layerRefs.current[i]
      const lattice = latticeRefs.current[i]
      if (!el || !lattice) return
      descents.push({
        el,
        lattice,
        t: i / LAYER_COUNT,
        angle: i * 180,
        dir: i % 2 === 0 ? 1 : -1,
        turn: (TURN_MIN + TURN_MAX) / 2,
        growth: (GROWTH_MIN + GROWTH_MAX) / 2,
        paths: [...el.querySelectorAll<SVGPathElement>('[data-spiral]')],
      })
    }

    /** Paint one layer at its current position. */
    const paint = (d: Descent) => {
      const scale = 1 + d.growth * d.t
      d.el.style.transform = `rotate(${d.angle.toFixed(2)}deg) scale(${scale.toFixed(4)})`
      // Triangular envelope: full through the middle, gone at both ends, so a
      // reset always happens while the layer is invisible.
      d.el.style.opacity = Math.max(0, Math.min(1, d.t, 1 - d.t) / FADE).toFixed(3)
      // Cancel the spin on the lattice: the squares stay upright and nested.
      d.lattice.style.transform = `rotate(${(-d.angle).toFixed(2)}deg)`
      // The spiral draws itself in over the first two thirds of the fade-in and
      // holds, so the arm arrives finished and then leaves with its layer.
      const trace = Math.min(1, d.t / 0.065)
      for (const path of d.paths) {
        path.style.strokeDashoffset = (1 - trace).toFixed(3)
        path.style.opacity = trace > 0 ? '1' : '0'
      }
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const d of descents) {
        d.t = 0.5
        paint(d)
      }
      return
    }

    let last = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const pace = 1 + boostRef.current * 0.5
      for (const d of descents) {
        d.t += (dt / RECURSION_CYCLE) * pace
        if (d.t >= 1) {
          d.t -= 1
          // A different descent each time: new turn, new growth, new spin.
          d.turn = TURN_MIN + Math.random() * (TURN_MAX - TURN_MIN)
          d.growth = GROWTH_MIN + Math.random() * (GROWTH_MAX - GROWTH_MIN)
          d.dir = Math.random() < 0.5 ? -1 : 1
        }
        d.angle += d.dir * d.turn * (dt / RECURSION_CYCLE) * pace
        paint(d)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(frame) }
  }, [])

  return (
    <svg
      className={css.mark}
      width={200}
      height={152}
      viewBox="4 0 100 76"
      fill="none"
      aria-hidden="true"
      data-hovering={hovering || undefined}
    >
      <defs>
        <radialGradient id="dsh-hero-eye">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.5" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Two descents, half a cycle apart, driven from one clock: each zooms
          about the spiral's eye while it turns a full revolution, and dissolves
          as its twin arrives. Nothing is re-seeded mid-flight, so the recursion
          flows instead of stepping. */}
      {ARM_SETS.map((arms, layer) => (
        <g
          key={layer}
          ref={(el) => { layerRefs.current[layer] = el }}
          className={css.recursion}
          data-layer={layer === 0 ? 'leader' : 'follower'}
        >
          {arms.map((angle, arm) => (
            <g key={angle} transform={`rotate(${angle} 17.542 51.693)`} opacity={ARM_INK[arm]}>
              {/* The bloom under the traced stroke. */}
              <path className={css.spiralHalo} d={SPIRAL_D} />
              <path className={css.spiral} data-spiral pathLength={1} d={SPIRAL_D} />
            </g>
          ))}
          {/* Drawn over the arms: the squares are the construction, so they
              stay readable instead of drowning in the bloom. */}
          {/* The Fibonacci squares the arms wind through: each is the next
              shorter term of the series, so the scaffold is the construction. */}
          <g ref={(el) => { latticeRefs.current[layer] = el }} className={css.latticeSpin}>
            <g className={css.lattice}>
              <rect x="17.54" y="46.92" width="4.77" height="4.77" />
              <rect x="17.54" y="42.15" width="4.77" height="4.77" />
              <rect x="8" y="42.15" width="9.54" height="9.54" />
              <rect x="8" y="51.69" width="14.31" height="14.31" />
              <rect x="22.31" y="42.15" width="23.85" height="23.85" />
              <rect x="8" y="4" width="38.15" height="38.15" />
            </g>
          </g>
        </g>
      ))}
      {/* The eye the arms wind out of. */}
      <circle className={css.eye} cx="17.542" cy="51.693" r="4.6" fill="url(#dsh-hero-eye)" />
      <g className={css.infinity}>
        {/* Faint track keeps the loop readable under the stream. */}
        <path ref={trackRef} className={css.infinityTrack} d={INFINITY_D} />
        <g ref={swarmRef} className={css.swarm} />
      </g>
    </svg>
  )
}

/**
 * Render the hero chrome (headline only; no composer, no workspace row).
 * @param props - see {@link HeroShellProps}.
 * @returns the centered hero element tree.
 */
export function HeroShell({ t, renderSlot, children }: HeroShellProps) {
  const [hovering, setHovering] = useState(false)
  return (
    <div className={css.root}>
      <div className={css.stack}>
        <div className={css.headline}>
          {/* Owner-local hero: the mark carries the whole lockup, the plaque
              rides its right shoulder. No headline text. */}
          <span
            className={css.fishHitbox}
            onMouseEnter={() => {
              if (window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
                setHovering(true)
              }
            }}
            onMouseLeave={() => { setHovering(false) }}
          >
            {renderSlot('conversation.hero.brand.mark', { size: 200, className: css.mark }, {
              fallback: <HeroPhiMark hovering={hovering} />,
            })}
          </span>
          <span className={css.titleGroup}>
            <span className={css.previewBadge}>{t('hero.preview')}</span>
          </span>
        </div>
        <div className={css.body}>
          {/* The composer remains mounted outside this component. */}
        </div>
      </div>
      {children}
    </div>
  )
}
