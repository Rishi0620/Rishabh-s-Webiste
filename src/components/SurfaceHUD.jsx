import { useEffect, useRef, useState } from 'react'
import styles from './SurfaceHUD.module.css'
import { BODY_MAP, TYPES } from '../data/system'

const PX_PER_DEG = 3.2
const CARDINALS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }
const wrap180 = (a) => ((a + 540) % 360) - 180
const metres = (units) => `${Math.round(units * 10)} m`

function timeOfDay(elev) {
  if (elev > 35) return 'Midday'
  if (elev > 8) return 'Afternoon'
  if (elev > 0) return 'Golden hour'
  if (elev > -8) return 'Dusk'
  return 'Night'
}

// A game-style compass strip: heading ticks plus a marker for every beacon, drawn every frame
// straight to the DOM.
function Compass({ getTelemetry, accent, onTravel }) {
  const tapeRef = useRef(null)
  const markersRef = useRef(null)
  const headingRef = useRef(null)

  useEffect(() => {
    let id
    const tick = () => {
      id = requestAnimationFrame(tick)
      const tm = getTelemetry()
      if (!tm?.stations || !tapeRef.current) return
      const width = tapeRef.current.parentElement.clientWidth
      tapeRef.current.style.transform = `translateX(${(-tm.heading * PX_PER_DEG).toFixed(1)}px)`
      headingRef.current.textContent = String(Math.round(tm.heading) % 360).padStart(3, '0')
      const half = width / 2 - 14
      const els = markersRef.current.children
      // beacons first, then the landing pad
      ;[...tm.stations, tm.pad].forEach((st, i) => {
        const el = els[i]
        if (!el) return
        const rel = wrap180(st.bearing - tm.heading)
        const x = Math.max(-half, Math.min(half, rel * PX_PER_DEG))
        el.style.transform = `translateX(${x.toFixed(1)}px)`
        el.classList.toggle(styles.edge, Math.abs(rel * PX_PER_DEG) > half)
        el.classList.toggle(styles.markerActive, tm.active === i)
        el.dataset.dist = metres(st.dist)
      })
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [getTelemetry])

  // ticks for two full turns so the tape never runs out while it slides
  const ticks = []
  for (let d = -360; d <= 720; d += 15) {
    const deg = ((d % 360) + 360) % 360
    ticks.push(
      <span key={d} className={CARDINALS[deg] ? styles.major : styles.minor} style={{ left: `${d * PX_PER_DEG}px` }}>
        {CARDINALS[deg] ?? ''}
      </span>
    )
  }

  const stations = getTelemetry()?.stations ?? []
  return (
    <div className={styles.compass} style={{ '--nc': accent }}>
      <div className={styles.compassWindow}>
        <div ref={tapeRef} className={styles.tape}>{ticks}</div>
        <div ref={markersRef} className={styles.markers}>
          {stations.map((st) => (
            <button key={st.index} className={styles.marker} onClick={() => onTravel(st.index)} title={`Go to ${st.title}`}>
              {st.index + 1}
            </button>
          ))}
          <button className={`${styles.marker} ${styles.padMarker}`} onClick={() => onTravel('pad')} title="Back to the landing pad">
            ▲
          </button>
        </div>
        <div className={styles.caret} />
      </div>
      <div className={styles.heading}><span ref={headingRef}>000</span>°</div>
    </div>
  )
}

export function SurfaceHUD({ planetId, accent, getTelemetry, onTravel, onTakeoff, stationTitles }) {
  const body = BODY_MAP[planetId]
  const type = TYPES[body.type]
  const [tm, setTm] = useState(() => getTelemetry())

  useEffect(() => {
    const id = setInterval(() => setTm(getTelemetry()), 200)
    return () => clearInterval(id)
  }, [getTelemetry])

  if (!tm?.stations) return null
  const g = (type.gravity / 1.6 / 9.81).toFixed(2)

  return (
    <>
      <Compass getTelemetry={getTelemetry} accent={accent} onTravel={onTravel} />

      <section className={styles.panel} style={{ '--nc': accent }} aria-label={`${body.name} surface`}>
        <div className={styles.kicker}><span className={styles.live} />On the surface</div>
        <h2 className={styles.planet}>{body.name}</h2>
        <div className={styles.type}>{type.label} · {g} g</div>
        <dl className={styles.grid}>
          <div><dt>Lat</dt><dd>{tm.lat.toFixed(2)}°</dd></div>
          <div><dt>Lon</dt><dd>{tm.lon.toFixed(2)}°</dd></div>
          <div><dt>Alt</dt><dd>{metres(tm.alt)}</dd></div>
          <div><dt>Sun</dt><dd>{timeOfDay(tm.sunElev)}</dd></div>
        </dl>

        <div className={styles.listHead}>Beacons</div>
        <ol className={styles.list}>
          {tm.stations.map((st) => (
            <li key={st.index}>
              <button
                className={`${styles.row} ${tm.active === st.index ? styles.rowActive : ''} ${tm.auto === st.index ? styles.rowAuto : ''}`}
                onClick={() => onTravel(st.index)}
              >
                <span className={styles.num}>{String(st.index + 1).padStart(2, '0')}</span>
                <span className={styles.name}>{stationTitles[st.index]}</span>
                <span className={styles.dist}>{tm.active === st.index ? 'here' : metres(st.dist)}</span>
              </button>
            </li>
          ))}
        </ol>
        <button
          className={`${styles.row} ${styles.padRow} ${tm.auto === 'pad' ? styles.rowAuto : ''}`}
          onClick={() => onTravel('pad')}
        >
          <span className={styles.num}>▲</span>
          <span className={styles.name}>Landing pad · orbit</span>
          <span className={styles.dist}>{tm.pad.dist < 6.5 ? 'here' : metres(tm.pad.dist)}</span>
        </button>
      </section>

      <button className={styles.takeoff} style={{ '--nc': accent }} onClick={onTakeoff}>
        <span aria-hidden="true">▲</span> Return to orbit <kbd>T</kbd>
      </button>
    </>
  )
}
