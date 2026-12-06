import { forwardRef, useEffect, useRef } from 'react'
import styles from './Overlays.module.css'
import { BODY_MAP, STAR } from '../data/system'
import { NODES, NEON_COLORS } from '../data/graph'

// ── Target markers ────────────────────────────────────────────────────────────
// One bracket per body. The engine positions them every frame and toggles is-hover / is-current /
// is-near on them; clicking one flies there.
export const Markers = forwardRef(function Markers({ onSelect }, ref) {
  return (
    <div ref={ref} className={styles.markers} aria-hidden="true">
      {NODES.map(({ id }) => {
        const name = id === STAR.id ? STAR.name : BODY_MAP[id].name
        return (
          <div key={id} data-id={id} className={styles.marker} style={{ '--nc': NEON_COLORS[id] }} onClick={() => onSelect(id)}>
            <span className={styles.bracket} />
            <span className={styles.label}>
              <span className={styles.name}>{name}</span>
              <span className={styles.sub}>/{id} · <span data-dist="" /></span>
            </span>
          </div>
        )
      })}
    </div>
  )
})

// ── Lens flare ────────────────────────────────────────────────────────────────
// Ghosts strung along the line from the sun through the centre of the screen; k is how far along.
const GHOSTS = [
  { k: 0, cls: 'glare' },
  { k: 0, cls: 'streak' },
  { k: 0.35, cls: 'ring' },
  { k: 0.62, cls: 'hex' },
  { k: 0.8, cls: 'dot' },
  { k: 1.15, cls: 'hexBig' },
  { k: 1.45, cls: 'halo' },
  { k: 1.75, cls: 'dot' },
]

export const LensFlare = forwardRef(function LensFlare(_, ref) {
  return (
    <div ref={ref} className={styles.flare} aria-hidden="true">
      {GHOSTS.map((g, i) => <span key={i} data-k={g.k} className={styles[g.cls]} />)}
    </div>
  )
})

// ── Entry / exit fade ─────────────────────────────────────────────────────────
export const Fade = forwardRef(function Fade({ caption }, ref) {
  return (
    <div ref={ref} className={styles.fade} aria-hidden="true">
      {caption && (
        <div className={styles.caption}>
          <div className={styles.captionKicker}>{caption.kicker}</div>
          <div className={styles.captionTitle}>{caption.title}</div>
          <div className={styles.captionBar}><span /></div>
        </div>
      )}
    </div>
  )
})

// ── Touch joystick ────────────────────────────────────────────────────────────
export function Joystick({ onMove }) {
  const baseRef = useRef(null)
  const knobRef = useRef(null)

  useEffect(() => {
    const base = baseRef.current
    let id = null
    const radius = 46
    const set = (dx, dy) => {
      const len = Math.hypot(dx, dy)
      const k = len > radius ? radius / len : 1
      knobRef.current.style.transform = `translate(${dx * k}px, ${dy * k}px)`
      onMove((dx * k) / radius, (-dy * k) / radius)
    }
    const start = (e) => {
      const t = e.changedTouches[0]
      id = t.identifier
      e.preventDefault()
      move(e)
    }
    const move = (e) => {
      const t = [...e.changedTouches].find(x => x.identifier === id)
      if (!t) return
      e.preventDefault()
      const r = base.getBoundingClientRect()
      set(t.clientX - (r.left + r.width / 2), t.clientY - (r.top + r.height / 2))
    }
    const end = (e) => {
      if (![...e.changedTouches].some(x => x.identifier === id)) return
      id = null
      set(0, 0)
    }
    base.addEventListener('touchstart', start, { passive: false })
    base.addEventListener('touchmove', move, { passive: false })
    base.addEventListener('touchend', end)
    base.addEventListener('touchcancel', end)
    return () => {
      base.removeEventListener('touchstart', start)
      base.removeEventListener('touchmove', move)
      base.removeEventListener('touchend', end)
      base.removeEventListener('touchcancel', end)
      onMove(0, 0)
    }
  }, [onMove])

  return (
    <div ref={baseRef} className={styles.joystick} aria-label="Walk">
      <span ref={knobRef} className={styles.knob} />
    </div>
  )
}
