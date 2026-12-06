import { useRef, useState, useCallback, useEffect } from 'react'
import { useScene } from './hooks/useScene'
import { useCamera } from './hooks/useCamera'
import { HUD } from './components/HUD'
import { Panel } from './components/Panel'
import { Console } from './components/Console'
import { LockOverlay, Crosshair, ControlsHint, FlyBar } from './components/LockOverlay'
import { SurfaceHUD } from './components/SurfaceHUD'
import { StationCard } from './components/StationCard'
import { Markers, LensFlare, Fade, Joystick } from './components/Overlays'
import { NODE_MAP, NEON_COLORS } from './data/graph'
import { BODY_MAP, STAR } from './data/system'
import { STATIONS } from './data/stations'

const HINT_MS = 9000
const COMPACT_QUERY = '(max-width: 720px)'
const CAMERA_FOV_TAN = Math.tan((62 * Math.PI) / 360)

// mirrors the side panel's width in Panel.module.css: clamp(400px, 32vw, 500px), never wider than the screen
const panelWidth = () => Math.min(window.innerWidth, Math.max(400, Math.min(500, window.innerWidth * 0.32)))

// How far to turn the camera so the focused body sits in the part of the canvas the panel leaves free.
function viewBiasFor(panelOpen) {
  if (!panelOpen) return [0, 0]
  const h = window.innerHeight
  if (window.matchMedia(COMPACT_QUERY).matches) {
    // bottom sheet: push the body into the upper part of the screen
    return [0, -Math.atan(0.42 * CAMERA_FOV_TAN)]
  }
  // side panel: shift the body left by half the panel width
  return [-Math.atan((panelWidth() * CAMERA_FOV_TAN) / h), 0]
}

const isTyping = (e) => {
  const el = e.target
  return el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

function openLink(href) {
  if (href.startsWith('https://')) window.open(href, '_blank', 'noopener,noreferrer')
  else window.location.href = href
}

const nameOf = (id) => (id === STAR.id ? STAR.name : BODY_MAP[id]?.name ?? id)

export default function App() {
  const canvasRef = useRef(null)
  const fadeRef = useRef(null)
  const markersRef = useRef(null)
  const flareRef = useRef(null)
  const cardRef = useRef(null)

  const [entered,     setEntered]     = useState(false)
  const [currentNode, setCurrentNode] = useState('core')
  const [openPanel,   setOpenPanel]   = useState('core')
  const [panelOpen,   setPanelOpen]   = useState(false)
  const [hoveredNode, setHoveredNode] = useState(null)
  const [flying,      setFlying]      = useState(false)
  const [hintVisible, setHintVisible] = useState(false)
  const [webglFailed, setWebglFailed] = useState(false)
  // 'space' | 'descent' | 'surface' | 'ascent'
  const [mode,        setMode]        = useState('space')
  const [planet,      setPlanet]      = useState(null)
  const [station,     setStation]     = useState(-1)
  const [caption,     setCaption]     = useState(null)
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches)
  const hintShown = useRef({ space: false, surface: false })
  const modeRef = useRef(mode)
  modeRef.current = mode

  const onSurface = mode === 'surface'
  // Free look: inside the 3D space with nothing open. A panel takes the cursor back and holds the view still.
  const lookMode = entered && !panelOpen && !webglFailed

  const onArrive = useCallback((id) => {
    setCurrentNode(id)
    setOpenPanel(id)
    setPanelOpen(true)
  }, [])

  // without WebGL there is no scene to explore, so the panels are the whole site
  const onInitError = useCallback(() => {
    setWebglFailed(true)
    setPanelOpen(true)
  }, [])

  const onModeChange = useCallback((next, id) => {
    setMode(next)
    if (next === 'descent') {
      setPlanet(id)
      setCurrentNode(id)
      setCaption({ kicker: 'Atmospheric entry', title: nameOf(id) })
    } else if (next === 'ascent') {
      setCaption({ kicker: `Leaving ${nameOf(id)}`, title: 'To orbit' })
    } else if (next === 'surface') {
      setCaption(null)
    } else {
      setCaption(null)
      setPlanet(null)
      setStation(-1)
    }
  }, [])

  const engine = useScene({
    canvasRef,
    fadeRef,
    markersRef,
    flareRef,
    onArrive,
    onHover: setHoveredNode,
    onFlyChange: setFlying,
    onInitError,
    onModeChange,
    onStationChange: setStation,
  })
  const { setLookEnabled, setIdle, setKey, setAxis, nudgeLook, setViewBias, getPosition, getTelemetry, flyToNode, pick, land, takeoff, travelTo } = engine

  // the browser freed the cursor (Esc): in space that leaves the 3D view; on a world you stay put
  const handleExit = useCallback(() => {
    if (modeRef.current === 'space') setEntered(false)
  }, [])

  // Esc closes an open panel first (leaving the cursor free); with nothing open it leaves the 3D space
  const handleEscape = useCallback(() => {
    if (panelOpen) setPanelOpen(false)
    else if (modeRef.current === 'space') setEntered(false)
  }, [panelOpen])

  const { onCanvasClick, capture, captured, captureSupported } = useCamera({
    canvasRef,
    entered,
    lookMode,
    onExit: handleExit,
    onEscape: handleEscape,
    setKey,
    nudgeLook,
    pick,
  })

  useEffect(() => {
    setLookEnabled(lookMode)
  }, [lookMode, setLookEnabled])

  useEffect(() => {
    setIdle(!entered)
  }, [entered, setIdle])

  // Entering drops the visitor straight into free look, so the intro panel steps aside.
  const handleEnter = useCallback(() => {
    if (webglFailed) return
    setEntered(true)
    setPanelOpen(false)
    capture()
  }, [capture, webglFailed])

  // Jumping to a section (top nav, panel buttons, console, markers) opens its panel straight away,
  // and works from the splash screen too. From a world's surface, it takes off first.
  const handleNav = useCallback((id) => {
    if (!NODE_MAP[id]) return
    const m = modeRef.current
    if (m === 'surface') {
      takeoff(id)
      return
    }
    if (m !== 'space') return
    if (!webglFailed) setEntered(true)
    setOpenPanel(id)
    setPanelOpen(true)
    flyToNode(id)
  }, [flyToNode, takeoff, webglFailed])

  const handleLand = useCallback((id) => {
    if (webglFailed || !BODY_MAP[id] || modeRef.current !== 'space') return
    setPanelOpen(false)
    setEntered(true)
    capture()
    land(id)
  }, [capture, land, webglFailed])

  const handleTakeoff = useCallback(() => takeoff(null), [takeoff])

  // Closing a panel hands control back to the mouse.
  const closePanel = useCallback(() => {
    setPanelOpen(false)
    if (entered) capture()
  }, [entered, capture])

  // on a world: T returns to orbit, E opens the link at the beacon you're standing at
  const stations = planet ? STATIONS[planet] ?? [] : []
  const activeStation = onSurface && station >= 0 ? stations[station] : null
  const activeRef = useRef(activeStation)
  activeRef.current = activeStation
  useEffect(() => {
    const onKey = (e) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || modeRef.current !== 'surface') return
      const k = e.key.toLowerCase()
      if (k === 't') takeoff(null)
      if (k === 'e' && activeRef.current?.link) openLink(activeRef.current.link)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [takeoff])

  // the wheel scrolls the beacon card, even while the cursor is captured
  useEffect(() => {
    const canvas = canvasRef.current
    const onWheel = (e) => {
      if (!cardRef.current) return
      cardRef.current.scrollTop += e.deltaY
    }
    canvas?.addEventListener('wheel', onWheel, { passive: true })
    return () => canvas?.removeEventListener('wheel', onWheel)
  }, [])

  // show the controls hint the first time the visitor gets free look in space, and again on a world
  useEffect(() => {
    if (!entered) hintShown.current.space = false
  }, [entered])

  const hintKind = onSurface ? 'surface' : mode === 'space' ? 'space' : null
  useEffect(() => {
    if (!lookMode || !hintKind || hintShown.current[hintKind]) return
    hintShown.current[hintKind] = true
    setHintVisible(true)
    const id = setTimeout(() => setHintVisible(false), HINT_MS)
    return () => {
      clearTimeout(id)
      setHintVisible(false)
    }
  }, [lookMode, hintKind])

  useEffect(() => {
    const apply = () => setViewBias(...viewBiasFor(panelOpen && mode === 'space'))
    apply()
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [panelOpen, mode, setViewBias])

  const showOverlay = !entered && !webglFailed
  const hoveredStation = typeof hoveredNode === 'string' && hoveredNode.startsWith('station:')
    ? stations[Number(hoveredNode.slice(8))]
    : null
  const crosshairLabel =
    captureSupported && !captured ? 'click to look around' :
    hoveredNode === 'pad:near' ? '▲ Return to orbit · click to launch' :
    hoveredNode === 'pad:far' ? 'Landing pad · click to walk back' :
    hoveredStation ? `${hoveredStation.title} · click to walk there` :
    hoveredNode && NODE_MAP[hoveredNode] ? `${nameOf(hoveredNode)} · click to fly there` : null

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-label="A star system you can explore: each world is a section of the portfolio. Use the navigation bar above to open a section."
        style={{ position: 'fixed', inset: 0, display: 'block', touchAction: 'none' }}
        onClick={onCanvasClick}
      />

      {/* vignette: shades the edges of the scene, never the UI */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 10, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at 50% 50%,transparent 58%,rgba(0,0,0,.55) 100%)',
      }} />

      <LensFlare ref={flareRef} />
      <Markers ref={markersRef} onSelect={handleNav} />

      {showOverlay && <LockOverlay onEnter={handleEnter} onBrowse={() => handleNav('core')} />}

      {lookMode && (mode === 'space' || onSurface) && <Crosshair label={crosshairLabel} />}

      <FlyBar visible={flying} />

      <HUD currentNode={planet || currentNode} getPosition={getPosition} onNav={handleNav} />

      {lookMode && hintVisible && hintKind && <ControlsHint mode={hintKind} />}

      {panelOpen && mode === 'space' && (
        <Panel
          nodeId={openPanel}
          onClose={closePanel}
          onNav={handleNav}
          onLand={webglFailed ? null : handleLand}
          notice={webglFailed ? 'WebGL is unavailable in this browser, so the 3D view is off. Everything else works.' : null}
        />
      )}

      {onSurface && planet && (
        <SurfaceHUD
          planetId={planet}
          accent={NEON_COLORS[planet]}
          getTelemetry={getTelemetry}
          onTravel={travelTo}
          onTakeoff={handleTakeoff}
          stationTitles={stations.map(s => s.title)}
        />
      )}

      {activeStation && (
        <StationCard
          ref={cardRef}
          planetId={planet}
          station={{ ...activeStation, index: station }}
          total={stations.length}
          accent={NEON_COLORS[planet]}
        />
      )}

      {onSurface && touch && <Joystick onMove={setAxis} />}

      <Fade ref={fadeRef} caption={caption} />

      <Console onGoto={handleNav} onLand={handleLand} onTakeoff={handleTakeoff} current={planet || currentNode} mode={mode} />
    </>
  )
}
