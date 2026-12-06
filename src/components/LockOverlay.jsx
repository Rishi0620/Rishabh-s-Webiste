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
          UserOS 1.0 · system ready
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

        <div className={`${styles.keys} ${styles.mouseOnly}`}>
          <span><kbd>W A S D</kbd> move</span>
          <span><kbd>Mouse</kbd> look</span>
          <span><kbd>Click</kbd> node to open</span>
          <span><kbd>ESC</kbd> release cursor</span>
        </div>
        <div className={`${styles.keys} ${styles.touchOnly}`}>
          <span><kbd>Drag</kbd> look</span>
          <span><kbd>Tap</kbd> node to open</span>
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

export function ControlsHint() {
  return (
    <div className={styles.hint}>
      <span className={styles.mouseOnly}><kbd className={styles.kbd}>W A S D</kbd> move</span>
      <span className={styles.mouseOnly}><kbd className={styles.kbd}>Mouse</kbd> look</span>
      <span className={styles.mouseOnly}><kbd className={styles.kbd}>Click</kbd> fly / open node</span>
      <span className={styles.mouseOnly}><kbd className={styles.kbd}>ESC</kbd> release cursor</span>
      <span className={styles.mouseOnly}><kbd className={styles.kbd}>/</kbd> console</span>
      <span className={styles.touchOnly}><kbd className={styles.kbd}>Drag</kbd> look</span>
      <span className={styles.touchOnly}><kbd className={styles.kbd}>Tap</kbd> fly / open node</span>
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
