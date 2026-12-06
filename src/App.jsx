import { useRef, useState, useCallback, useEffect } from 'react'
import { useScene } from './hooks/useScene'
import { useCamera } from './hooks/useCamera'
import { HUD } from './components/HUD'
import { Panel } from './components/Panel'
import { Console } from './components/Console'
import { LockOverlay, Crosshair, ControlsHint, FlyBar } from './components/LockOverlay'
import { NODE_MAP } from './data/graph'

const HINT_MS = 8000
const COMPACT_QUERY = '(max-width: 720px)'
const CAMERA_FOV_TAN = Math.tan((70 * Math.PI) / 360)

// mirrors the side panel's width in Panel.module.css: clamp(400px, 32vw, 500px), never wider than the screen
const panelWidth = () => Math.min(window.innerWidth, Math.max(400, Math.min(500, window.innerWidth * 0.32)))

// How far to turn the camera so the focused node sits in the part of the canvas the panel leaves free.
function viewBiasFor(panelOpen) {
  if (!panelOpen) return [0, 0]
  const h = window.innerHeight
  if (window.matchMedia(COMPACT_QUERY).matches) {
    // bottom sheet: push the node into the upper part of the screen
    return [0, -Math.atan(0.55 * CAMERA_FOV_TAN)]
  }
  // side panel: shift the node left by half the panel width
  return [-Math.atan((panelWidth() * CAMERA_FOV_TAN) / h), 0]
}

export default function App() {
  const canvasRef = useRef(null)

  const [entered,     setEntered]     = useState(false)
  const [currentNode, setCurrentNode] = useState('core')
  const [openPanel,   setOpenPanel]   = useState('core')
  const [panelOpen,   setPanelOpen]   = useState(false)
  const [hoveredNode, setHoveredNode] = useState(null)
  const [flying,      setFlying]      = useState(false)
  const [hintVisible, setHintVisible] = useState(false)
  const [webglFailed, setWebglFailed] = useState(false)
  const hintShown = useRef(false)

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

  const { setLookEnabled, setIdle, setKey, nudgeLook, setViewBias, getPosition, flyToNode, pick } = useScene({
    canvasRef,
    onArrive,
    onHover: setHoveredNode,
    onFlyChange: setFlying,
    onInitError,
  })

  const handleExit = useCallback(() => setEntered(false), [])

  // Esc closes an open panel first (leaving the cursor free); with nothing open it leaves the 3D space
  const handleEscape = useCallback(() => {
    if (panelOpen) setPanelOpen(false)
    else setEntered(false)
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

  // Jumping to a section (top nav, panel buttons, console) opens its panel straight away,
  // and works from the splash screen too.
  const handleNav = useCallback((id) => {
    if (!NODE_MAP[id]) return
    if (!webglFailed) setEntered(true)
    setOpenPanel(id)
    setPanelOpen(true)
    flyToNode(id)
  }, [flyToNode, webglFailed])

  // Closing a panel hands control back to the mouse.
  const closePanel = useCallback(() => {
    setPanelOpen(false)
    if (entered) capture()
  }, [entered, capture])

  // show the controls hint the first time the visitor gets free look after entering
  useEffect(() => {
    if (!entered) hintShown.current = false
  }, [entered])

  useEffect(() => {
    if (!lookMode || hintShown.current) return
    hintShown.current = true
    setHintVisible(true)
    const id = setTimeout(() => setHintVisible(false), HINT_MS)
    return () => {
      clearTimeout(id)
      setHintVisible(false)
    }
  }, [lookMode])

  useEffect(() => {
    const apply = () => setViewBias(...viewBiasFor(panelOpen))
    apply()
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [panelOpen, setViewBias])

  const showOverlay = !entered && !webglFailed
  const crosshairLabel =
    captureSupported && !captured ? 'click to look around' :
    hoveredNode ? `${NODE_MAP[hoveredNode]?.label} · click to open` : null

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-label="3D node graph of portfolio sections. Use the navigation bar above to open a section."
        style={{ position: 'fixed', inset: 0, display: 'block', touchAction: 'none' }}
        onClick={onCanvasClick}
      />

      {/* CRT scanlines and vignette sit under the UI, so they shade the scene but never the text */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 10, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at 50% 50%,transparent 55%,rgba(0,0,0,.72) 100%)',
      }} />
      <div style={{
        position: 'fixed', inset: 0, zIndex: 11, pointerEvents: 'none',
        background: 'repeating-linear-gradient(to bottom,transparent 0,transparent 2px,rgba(0,0,0,.08) 3px,transparent 4px)',
      }} />

      {showOverlay && <LockOverlay onEnter={handleEnter} onBrowse={() => handleNav('core')} />}

      {lookMode && <Crosshair label={crosshairLabel} />}

      <FlyBar visible={flying} />

      <HUD currentNode={currentNode} getPosition={getPosition} onNav={handleNav} />

      {lookMode && hintVisible && <ControlsHint />}

      {panelOpen && (
        <Panel
          nodeId={openPanel}
          onClose={closePanel}
          onNav={handleNav}
          notice={webglFailed ? 'WebGL is unavailable in this browser, so the 3D view is off. Everything else works.' : null}
        />
      )}

      <Console onGoto={handleNav} />
    </>
  )
}
