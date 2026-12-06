// ── Portfolio sections ────────────────────────────────────────────────────────
// Each section is a body in the star system (see system.js): the core is the star, the rest are
// worlds you can fly to and land on. This order is the order of the top nav, the panel's
// previous / next buttons and the console's `ls`.
// color: the section's accent in the UI

export const NODES = [
  { id: 'core',       label: 'CORE.SYS',   color: '#7CFFB2' },
  { id: 'about',      label: 'ABOUT.ME',   color: '#B89CFF' },
  { id: 'projects',   label: 'PROJECTS',   color: '#7CFFB2' },
  { id: 'experience', label: 'EXPERIENCE', color: '#B89CFF' },
  { id: 'skills',     label: 'SKILLS',     color: '#FFC76A' },
  { id: 'contact',    label: 'CONTACT',    color: '#7CFFB2' },
  { id: 'archive',    label: 'ARCHIVE',    color: '#B89CFF' },
]

export const NODE_MAP = Object.fromEntries(NODES.map(n => [n.id, n]))

export const NEON_COLORS = Object.fromEntries(NODES.map(n => [n.id, n.color]))
