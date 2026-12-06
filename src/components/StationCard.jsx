import { forwardRef } from 'react'
import styles from './StationCard.module.css'
import { panelStyles as ps, SectionLabel, SkillBar, ProjectCard, TraceRow, RadarChart, ArchiveCard } from './Panel'
import { PROFILE, SKILLS, CONTACT, AVAILABILITY, ARCHIVE } from '../data/content'
import { BODY_MAP } from '../data/system'

const VIO_TAG = { color: 'var(--vio)', borderColor: 'rgba(184,156,255,.22)' }
// web links open in a new tab; mailto: and tel: hand off to the system
const linkProps = (href) => (href.startsWith('https://') ? { target: '_blank', rel: 'noopener noreferrer' } : {})
const ARCHIVE_TONE = { research: 'vio', hackathons: 'sig', builds: 'amb' }

function StationBody({ station }) {
  switch (station.view) {
    case 'bio':
      return (
        <>
          <p className={ps.bodyText}>{PROFILE.bio}</p>
          <blockquote className={ps.quote}>{PROFILE.philosophy}</blockquote>
        </>
      )
    case 'now':
      return (
        <ul className={ps.nowList}>
          {PROFILE.now.map(item => <li key={item}>{item}</li>)}
        </ul>
      )
    case 'profile':
      return [
        ['Handle', PROFILE.handle],
        ['Degree', PROFILE.degree],
        ['GPA', PROFILE.gpa],
        ['Graduation', PROFILE.graduation],
        ['Location', PROFILE.location],
        ['Status', PROFILE.status],
      ].map(([k, v]) => (
        <div key={k} className={ps.tableRow}>
          <span className={ps.tableKey}>{k}</span>
          <span className={ps.tableVal}>{v}</span>
        </div>
      ))
    case 'coursework':
      return (
        <div className={ps.tagCloud}>
          {PROFILE.coursework.map(c => <span key={c} className={ps.tag} style={VIO_TAG}>{c}</span>)}
        </div>
      )
    case 'project':
      return <ProjectCard p={station.item} />
    case 'experience':
      return <TraceRow entry={station.item} last />
    case 'skills':
      return SKILLS[station.group].map(s => <SkillBar key={s.label} {...s} />)
    case 'toolchain':
      return SKILLS.toolchain.map(({ group, items }) => (
        <div key={group} className={ps.toolRow}>
          <span className={ps.toolGroup}>{group}</span>
          <div className={ps.tagCloud}>
            {items.map(t => <span key={t} className={ps.tag} style={VIO_TAG}>{t}</span>)}
          </div>
        </div>
      ))
    case 'radar':
      return (
        <>
          <RadarChart axes={SKILLS.radar.axes} values={SKILLS.radar.values} />
          <p className={ps.consoleTip}>Where my time and attention go, across the six areas I work in most.</p>
        </>
      )
    case 'channel': {
      const value = CONTACT[station.channel]
      return (
        <a className={styles.channel} href={station.link} {...linkProps(station.link)}>
          <span className={styles.channelKey}>{station.channel}</span>
          <span className={styles.channelVal}>{value}</span>
          <span aria-hidden="true">{station.link.startsWith('https://') ? '↗' : '→'}</span>
        </a>
      )
    }
    case 'availability':
      return (
        <>
          <div className={ps.availBox}>
            <div className={ps.availStatus}>{AVAILABILITY.status}</div>
            <p className={ps.availText}>{AVAILABILITY.text}</p>
          </div>
          <p className={ps.consoleTip}>Based in {CONTACT.location}. The other beacons here open email, GitHub, LinkedIn and phone.</p>
        </>
      )
    case 'archive':
      return ARCHIVE[station.group].map(item => <ArchiveCard key={item.code} item={item} tone={ARCHIVE_TONE[station.group]} />)
    case 'honors':
      return ARCHIVE.honors.map(a => (
        <div key={a.code} className={ps.awardRow}>
          <div>
            <div className={ps.archiveCode}>{a.code}</div>
            <div className={ps.archiveTitle}>{a.title}</div>
          </div>
          <div className={ps.awardVenue}>{a.venue}</div>
        </div>
      ))
    default:
      return null
  }
}

// What a beacon says, shown while you stand at it. It scrolls with the mouse wheel even while
// the cursor is captured (App forwards the wheel here).
export const StationCard = forwardRef(function StationCard({ planetId, station, total, accent }, ref) {
  const body = BODY_MAP[planetId]
  return (
    <aside className={styles.card} style={{ '--nc': accent }} aria-live="polite" aria-label={station.title}>
      <div className={styles.head}>
        <div className={styles.kicker}>
          <span className={styles.dot} />
          Beacon {String(station.index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')} · {body?.name}
        </div>
        <h2 className={styles.title}>{station.title}</h2>
      </div>
      <div ref={ref} key={station.id} className={styles.body}>
        <SectionLabel>Transmission</SectionLabel>
        <StationBody station={station} />
      </div>
      <div className={styles.foot}>
        {station.link
          ? <a href={station.link} className={styles.action} {...linkProps(station.link)}><kbd>E</kbd> Open {station.linkLabel}</a>
          : <span className={styles.hint}>Walk on to the next beacon</span>}
        <span className={styles.hint}>Scroll to read</span>
      </div>
    </aside>
  )
})
