import styles from './LockOverlay.module.css'
import { PROFILE } from '../data/content'

const CHIP_COLORS = { sig: 'var(--sig)', vio: 'var(--vio)', amb: 'var(--amb)' }

export function LockOverlay({ onEnter, onBrowse }) {
  const act = (fn) => (e) => {
    e.stopPropagation()
    fn()
  }
  return (
    <div className={styles.overlay} onClick={onEnter}>
      <div className={styles.card}>
        <span className={`${styles.corner} ${styles.tl}`} />
        <span className={`${styles.corner} ${styles.tr}`} />
        <span className={`${styles.corner} ${styles.bl}`} />
        <span className={`${styles.corner} ${styles.br}`} />

        <div className={styles.kicker}>
          <span className={styles.kickerDot} />
          UserOS 2.0 · star system online
        </div>
        <h1 className={styles.title}>{PROFILE.name}</h1>
        <div className={styles.sub}>Software Engineer · Backend, Infra &amp; Applied AI</div>
        <p className={styles.tagline}>{PROFILE.tagline}</p>

        <ul className={styles.chips}>
          {PROFILE.highlights.map(({ text, color }) => (
            <li key={text} className={styles.chip} style={{ '--chip': CHIP_COLORS[color] }}>{text}</li>
          ))}
        </ul>

        <div className={styles.actions}>
          <button className={styles.btn} onClick={act(onEnter)} autoFocus>
            Enter system <span aria-hidden="true">→</span>
          </button>
          <button className={styles.btnGhost} onClick={act(onBrowse)}>
            Skip to portfolio
          </button>
        </div>

        <p className={styles.explain}>
          Every section of this portfolio is a world in one star system. Fly to a world to read it,
          or land and walk among its beacons.
        </p>
        <div className={`${styles.keys} ${styles.mouseOnly}`}>
          <span><kbd>W A S D</kbd> fly</span>
          <span><kbd>Mouse</kbd> look</span>
          <span><kbd>Click</kbd> a world</span>
          <span><kbd>ESC</kbd> release cursor</span>
        </div>
        <div className={`${styles.keys} ${styles.touchOnly}`}>
          <span><kbd>Drag</kbd> look</span>
          <span><kbd>Tap</kbd> a world</span>
          <span>or use the menu above</span>
        </div>
      </div>
    </div>
  )
}

export function Crosshair({ label }) {
  return (
    <>
      <div className={styles.xhair} />
      {label && <div className={styles.xhairLabel}>{label}</div>}
    </>
  )
}

const HINTS = {
  space: {
    mouse: [['W A S D', 'fly'], ['Shift', 'boost'], ['Mouse', 'look'], ['Click', 'fly to a world'], ['ESC', 'release cursor'], ['/', 'console']],
    touch: [['Drag', 'look'], ['Tap', 'fly to a world']],
  },
  surface: {
    mouse: [['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['Click', 'walk to a beacon'], ['E', 'open link'], ['Pad console', 'click to return to orbit']],
    touch: [['Stick', 'walk'], ['Drag', 'look'], ['Tap', 'a beacon or the pad console']],
  },
}

export function ControlsHint({ mode = 'space' }) {
  const set = HINTS[mode]
  return (
    <div className={styles.hint}>
      {set.mouse.map(([k, v]) => (
        <span key={k} className={styles.mouseOnly}><kbd className={styles.kbd}>{k}</kbd> {v}</span>
      ))}
      {set.touch.map(([k, v]) => (
        <span key={k} className={styles.touchOnly}><kbd className={styles.kbd}>{k}</kbd> {v}</span>
      ))}
    </div>
  )
}

export function FlyBar({ visible }) {
  return (
    <div className={`${styles.flyBar} ${visible ? styles.flyBarVisible : ''}`} aria-hidden={!visible}>
      <span className={styles.flyDot} />
      TRAVELING
    </div>
  )
}
