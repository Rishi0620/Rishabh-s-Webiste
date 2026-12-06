import { PROJECTS, EXPERIENCE, CONTACT, SKILLS } from './content'

// ── Beacons on each world ─────────────────────────────────────────────────────
// Land on a world and these stand around the landing site; walk up to one to read it.
// view: how StationCard renders it. link: what [E] opens while you stand at it.

const shortRole = (title) => title.split(' · ')[1] || title

export const STATIONS = {
  about: [
    { id: 'identity',   title: 'Identity',   view: 'bio' },
    { id: 'now',        title: 'Right Now',  view: 'now' },
    { id: 'profile',    title: 'Profile',    view: 'profile' },
    { id: 'coursework', title: 'Coursework', view: 'coursework' },
  ],
  projects: PROJECTS.map(p => ({
    id: p.id,
    title: p.name,
    view: 'project',
    item: p,
    link: p.links.live || p.links.repo || null,
    linkLabel: p.links.live ? 'live site' : 'source',
  })),
  experience: EXPERIENCE.map(e => ({
    id: e.code,
    title: shortRole(e.title),
    view: 'experience',
    item: e,
  })),
  skills: [
    { id: 'languages',  title: 'Languages',     view: 'skills', group: 'languages' },
    { id: 'frameworks', title: 'Frameworks',    view: 'skills', group: 'frameworks' },
    { id: 'toolchain',  title: 'Toolchain',     view: 'toolchain' },
    { id: 'radar',      title: 'Focus Areas',   view: 'radar', axes: SKILLS.radar.axes },
  ],
  contact: [
    { id: 'email',        title: 'Email',        view: 'channel', channel: 'email',    link: `mailto:${CONTACT.email}`,        linkLabel: 'email' },
    { id: 'github',       title: 'GitHub',       view: 'channel', channel: 'github',   link: `https://${CONTACT.github}`,      linkLabel: 'GitHub' },
    { id: 'linkedin',     title: 'LinkedIn',     view: 'channel', channel: 'linkedin', link: `https://${CONTACT.linkedin}`,    linkLabel: 'LinkedIn' },
    { id: 'phone',        title: 'Phone',        view: 'channel', channel: 'phone',    link: `tel:+1${CONTACT.phone.replace(/\D/g, '')}`, linkLabel: 'phone' },
    { id: 'availability', title: 'Availability', view: 'availability' },
  ],
  archive: [
    { id: 'research',   title: 'Research',      view: 'archive', group: 'research' },
    { id: 'hackathons', title: 'Hackathons',    view: 'archive', group: 'hackathons' },
    { id: 'builds',     title: 'Earlier Builds', view: 'archive', group: 'builds' },
    { id: 'honors',     title: 'Honors',        view: 'honors' },
  ],
}
